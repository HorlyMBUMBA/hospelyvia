import type { Express, RequestHandler } from "express";
import type { RowDataPacket } from "mysql2";
import pool from "./database.js";
import { removeUnusedCompanyEntityProfile } from "./company-billing.js";

type SettingKind="entities"|"rooms"|"specialties";
const configs={entities:{table:"entite",id:"code_entite",name:"nom_entite",max:160},rooms:{table:"chambre",id:"IdCh",name:"NomCh",max:100},specialties:{table:"specialite",id:"idSpec",name:"libelle_spec",max:50}};
function validKind(value:unknown):value is SettingKind{return value==="entities"||value==="rooms"||value==="specialties";}
export function registerClinicSettingsRoutes(app:Express,{auth,admin}:{auth:RequestHandler;admin:RequestHandler}) {
  app.get("/api/clinic/settings/:kind",auth,admin,async(req,res,next)=>{
    if(!validKind(req.params.kind)){res.sendStatus(404);return;}
    const kind=req.params.kind;const clinicId=Number(res.locals.auth.clinicId);
    try{
      let rows:RowDataPacket[];
      if(kind==="entities") [rows]=await pool.execute<RowDataPacket[]>(`SELECT e.code_entite AS id,e.nom_entite AS name,(SELECT COUNT(*) FROM patient p WHERE p.clinic_id=e.clinic_id AND p.code_entite=e.code_entite) AS usageCount FROM entite e WHERE e.clinic_id=? ORDER BY e.nom_entite`,[clinicId]);
      else if(kind==="rooms") [rows]=await pool.execute<RowDataPacket[]>(`SELECT c.IdCh AS id,c.NomCh AS name,c.CapaciteCh AS capacity,(SELECT COUNT(*) FROM hospitalisation h WHERE h.clinic_id=c.clinic_id AND h.IdCh=c.IdCh AND h.DateSortie IS NULL) AS occupied,(SELECT COUNT(*) FROM hospitalisation h WHERE h.clinic_id=c.clinic_id AND h.IdCh=c.IdCh)+(SELECT COUNT(*) FROM hospitalisation_transferts t WHERE t.clinic_id=c.clinic_id AND (t.from_room_id=c.IdCh OR t.to_room_id=c.IdCh)) AS usageCount FROM chambre c WHERE c.clinic_id=? ORDER BY c.NomCh`,[clinicId]);
      else [rows]=await pool.execute<RowDataPacket[]>(`SELECT s.idSpec AS id,s.libelle_spec AS name,s.kind,s.clinic_id IS NULL AS shared,(SELECT COUNT(DISTINCT m.idmed) FROM medecin m INNER JOIN users u ON u.doctor_id=m.idmed AND u.clinic_id=? WHERE (m.idspec=s.idSpec OR EXISTS(SELECT 1 FROM clinic_doctor_services ds WHERE ds.clinic_id=u.clinic_id AND ds.user_id=u.id AND ds.service_id=s.idSpec))) AS usageCount FROM specialite s WHERE s.clinic_id=? OR s.clinic_id IS NULL ORDER BY s.clinic_id IS NULL,s.libelle_spec`,[clinicId,clinicId]);
      res.json({items:rows.map(row=>({id:Number(row.id),name:String(row.name),usageCount:Number(row.usageCount),shared:Boolean(row.shared),isDefault:kind==="entities"&&row.name==="Privé",...(kind==="rooms"?{capacity:Number(row.capacity),occupied:Number(row.occupied)}:{}),...(kind==="specialties"?{kind:String(row.kind)}:{})}))});
    }catch(error){next(error);}
  });
  const save:RequestHandler=async(req,res,next)=>{
    if(!validKind(req.params.kind)){res.sendStatus(404);return;}
    const kind=req.params.kind,cfg=configs[kind],clinicId=Number(res.locals.auth.clinicId);
    const id=req.method==="POST"?null:Number(req.params.id);
    const name=typeof req.body?.name==="string"?req.body.name.trim():"";
    const capacity=req.body?.capacity;const serviceKind=req.body?.kind;
    if((id!==null&&(!Number.isSafeInteger(id)||id<1))||!name||name.length>cfg.max||(kind==="rooms"&&(typeof capacity!=="number"||!Number.isSafeInteger(capacity)||capacity<1||capacity>500))||(kind==="specialties"&&serviceKind!=="specialty"&&serviceKind!=="service")){res.status(400).json({error:{code:"invalid_input"}});return;}
    const connection=await pool.getConnection();
    try{
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[clinicId]);
      if(id!==null){
        const [existing]=await connection.query<RowDataPacket[]>("SELECT * FROM ?? WHERE ??=? AND clinic_id=? FOR UPDATE",[cfg.table,cfg.id,id,clinicId]);
        if(!existing.length){await connection.rollback();res.status(404).json({error:{code:"setting_not_found"}});return;}
        if(kind==="entities"&&existing[0].nom_entite==="Privé"){await connection.rollback();res.status(409).json({error:{code:"setting_protected"}});return;}
        if(kind==="rooms"){
          const [occupied]=await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM hospitalisation WHERE clinic_id=? AND IdCh=? AND DateSortie IS NULL",[clinicId,id]);
          if(capacity<Number(occupied[0].count)){await connection.rollback();res.status(409).json({error:{code:"room_capacity_below_occupancy"}});return;}
        }
      }
      const [duplicate]=await connection.query<RowDataPacket[]>("SELECT ?? FROM ?? WHERE clinic_id=? AND ??=? AND (? IS NULL OR ??<>?) LIMIT 1",[cfg.id,cfg.table,clinicId,cfg.name,name,id,cfg.id,id]);
      if(duplicate.length){await connection.rollback();res.status(409).json({error:{code:"setting_name_exists"}});return;}
      if(id===null){
        if(kind==="entities")await connection.execute("INSERT INTO entite(clinic_id,nom_entite) VALUES (?,?)",[clinicId,name]);
        else if(kind==="rooms")await connection.execute("INSERT INTO chambre(clinic_id,NomCh,CapaciteCh,EtatCh) VALUES (?,?,?,0)",[clinicId,name,capacity]);
        else await connection.execute("INSERT INTO specialite(clinic_id,libelle_spec,kind) VALUES (?,?,?)",[clinicId,name,serviceKind]);
      }else{
        if(kind==="entities")await connection.execute("UPDATE entite SET nom_entite=? WHERE clinic_id=? AND code_entite=?",[name,clinicId,id]);
        else if(kind==="rooms")await connection.execute("UPDATE chambre SET NomCh=?,CapaciteCh=? WHERE clinic_id=? AND IdCh=?",[name,capacity,clinicId,id]);
        else await connection.execute("UPDATE specialite SET libelle_spec=?,kind=? WHERE clinic_id=? AND idSpec=?",[name,serviceKind,clinicId,id]);
      }
      await connection.commit();res.status(id===null?201:200).json({saved:true});
    }catch(error){await connection.rollback();if(typeof error==="object"&&error!==null&&"code" in error&&error.code==="ER_DUP_ENTRY"){res.status(409).json({error:{code:"setting_name_exists"}});return;}next(error);}finally{connection.release();}
  };
  app.post("/api/clinic/settings/:kind",auth,admin,save);
  app.put("/api/clinic/settings/:kind/:id",auth,admin,save);
  app.delete("/api/clinic/settings/:kind/:id",auth,admin,async(req,res,next)=>{
    if(!validKind(req.params.kind)){res.sendStatus(404);return;}
    const kind=req.params.kind,cfg=configs[kind],clinicId=Number(res.locals.auth.clinicId),id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1){res.status(400).json({error:{code:"invalid_input"}});return;}
    const connection=await pool.getConnection();
    try{
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[clinicId]);
      const [rows]=await connection.query<RowDataPacket[]>("SELECT * FROM ?? WHERE ??=? AND clinic_id=? FOR UPDATE",[cfg.table,cfg.id,id,clinicId]);
      if(!rows.length){await connection.rollback();res.status(404).json({error:{code:"setting_not_found"}});return;}
      if(kind==="entities"&&rows[0].nom_entite==="Privé"){await connection.rollback();res.status(409).json({error:{code:"setting_protected"}});return;}
      if(kind==="entities"){
        if(!await removeUnusedCompanyEntityProfile(connection,clinicId,id)){await connection.rollback();res.status(409).json({error:{code:"setting_in_use"}});return;}
      }
      const query=kind==="entities"?"SELECT COUNT(*) AS count FROM patient WHERE clinic_id=? AND code_entite=?":kind==="rooms"?"SELECT (SELECT COUNT(*) FROM hospitalisation WHERE clinic_id=? AND IdCh=?)+(SELECT COUNT(*) FROM hospitalisation_transferts WHERE clinic_id=? AND (from_room_id=? OR to_room_id=?)) AS count":"SELECT (SELECT COUNT(*) FROM medecin WHERE idspec=?)+(SELECT COUNT(*) FROM clinic_doctor_services WHERE service_id=?) AS count";
      const args=kind==="entities"?[clinicId,id]:kind==="rooms"?[clinicId,id,clinicId,id,id]:[id,id];
      const [uses]=await connection.execute<RowDataPacket[]>(query,args);
      if(Number(uses[0].count)>0){await connection.rollback();res.status(409).json({error:{code:"setting_in_use"}});return;}
      await connection.query("DELETE FROM ?? WHERE ??=? AND clinic_id=?",[cfg.table,cfg.id,id,clinicId]);
      await connection.commit();res.status(204).end();
    }catch(error){await connection.rollback();if(typeof error==="object"&&error!==null&&"code" in error&&error.code==="ER_ROW_IS_REFERENCED_2"){res.status(409).json({error:{code:"setting_in_use"}});return;}next(error);}finally{connection.release();}
  });
}
