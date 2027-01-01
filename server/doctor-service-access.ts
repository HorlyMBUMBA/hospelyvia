import type { Express,RequestHandler } from "express";
import type { RowDataPacket } from "mysql2";
import pool from "./database.js";

// Only trusted SQL aliases from the application are passed to these builders.
export function extraServiceSql(clinic:string,specialty:string,doctor:string){return `EXISTS (
  SELECT 1 FROM clinic_doctor_services ds INNER JOIN users service_user ON service_user.id=ds.user_id AND service_user.clinic_id=ds.clinic_id
  INNER JOIN specialite authorized_service ON authorized_service.idSpec=ds.service_id
  WHERE ds.clinic_id=${clinic} AND service_user.doctor_id=${doctor} AND ds.service_id=${specialty}
    AND (authorized_service.clinic_id IS NULL OR authorized_service.clinic_id=${clinic})
)`;}
export function doctorAssignmentSql(assignedDoctor:string,clinic:string){return `(${assignedDoctor}=? OR EXISTS (
  SELECT 1 FROM medecin service_doctor INNER JOIN medecin requesting_doctor ON requesting_doctor.idmed=?
  WHERE service_doctor.idmed=${assignedDoctor} AND (service_doctor.idspec=requesting_doctor.idspec OR ${extraServiceSql(clinic,"service_doctor.idspec","requesting_doctor.idmed")})
))`;}
export function patientServiceSql(patient:string){return `(
  EXISTS(SELECT 1 FROM rendezvous service_rdv WHERE service_rdv.clinic_id=${patient}.clinic_id AND service_rdv.IdPat=${patient}.IdPat AND ${doctorAssignmentSql("service_rdv.idmed","service_rdv.clinic_id")}) OR
  EXISTS(SELECT 1 FROM consultation service_cons WHERE service_cons.clinic_id=${patient}.clinic_id AND service_cons.IdPat=${patient}.IdPat AND ${doctorAssignmentSql("service_cons.idmed","service_cons.clinic_id")}) OR
  EXISTS(SELECT 1 FROM hospitalisation service_stay WHERE service_stay.clinic_id=${patient}.clinic_id AND service_stay.IdPat=${patient}.IdPat AND ${doctorAssignmentSql("service_stay.idmed","service_stay.clinic_id")})
)`;}
export const patientServiceParams=(doctorId:number)=>Array(6).fill(doctorId) as number[];

export async function initializeDoctorServiceAccess(){
  const [existingPrimary]=await pool.query<RowDataPacket[]>("SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='clinic_user_primary_service'");
  await pool.query(`CREATE TABLE IF NOT EXISTS clinic_user_primary_service (user_id BIGINT UNSIGNED PRIMARY KEY,service_id BIGINT NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(service_id) REFERENCES specialite(idSpec) ON DELETE RESTRICT) ENGINE=InnoDB`);
  if(!existingPrimary.length)await pool.query(`INSERT IGNORE INTO clinic_user_primary_service(user_id,service_id) SELECT u.id,m.idspec FROM users u JOIN medecin m ON m.idmed=u.doctor_id JOIN specialite s ON s.idSpec=m.idspec WHERE u.role='clinic_user' AND (s.clinic_id=u.clinic_id OR s.clinic_id IS NULL)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS clinic_doctor_services (
    clinic_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,service_id BIGINT NOT NULL,
    assigned_by_user_id BIGINT UNSIGNED NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id,service_id),KEY doctor_services_clinic_user(clinic_id,user_id),
    CONSTRAINT doctor_services_user_fk FOREIGN KEY(clinic_id,user_id) REFERENCES users(clinic_id,id) ON DELETE CASCADE,
    CONSTRAINT doctor_services_service_fk FOREIGN KEY(service_id) REFERENCES specialite(idSpec) ON DELETE RESTRICT,
    CONSTRAINT doctor_services_actor_fk FOREIGN KEY(assigned_by_user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS clinic_doctor_service_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,clinic_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,
    actor_user_id BIGINT UNSIGNED NULL,previous_services JSON NOT NULL,assigned_services JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY doctor_services_audit(clinic_id,user_id),
    CONSTRAINT doctor_services_audit_clinic_fk FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE CASCADE,
    CONSTRAINT doctor_services_audit_actor_fk FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export function registerDoctorServiceRoutes(app:Express,m:{auth:RequestHandler;admin:RequestHandler;consult:RequestHandler;linked:RequestHandler}){
  app.get("/api/clinic/users/:id/services",m.auth,m.admin,async(req,res,next)=>{
    const clinicId=Number(res.locals.auth.clinicId),id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1){res.status(400).json({error:{code:"invalid_input"}});return;}
    try{
      const [users]=await pool.execute<RowDataPacket[]>("SELECT u.doctor_id,ps.service_id AS idspec FROM users u LEFT JOIN clinic_user_primary_service ps ON ps.user_id=u.id WHERE u.clinic_id=? AND u.id=? AND u.role='clinic_user'",[clinicId,id]);
      if(!users.length){res.sendStatus(404);return;}
      const [services]=await pool.execute<RowDataPacket[]>("SELECT idSpec AS id,libelle_spec AS name,kind FROM specialite WHERE clinic_id=? OR clinic_id IS NULL ORDER BY libelle_spec",[clinicId]);
      const [assigned]=await pool.execute<RowDataPacket[]>("SELECT service_id FROM clinic_doctor_services WHERE clinic_id=? AND user_id=? ORDER BY service_id",[clinicId,id]);
      res.json({doctorId:users[0].doctor_id===null?null:Number(users[0].doctor_id),primaryServiceId:users[0].idspec===null?null:Number(users[0].idspec),serviceIds:assigned.map(row=>Number(row.service_id)),services:services.map(row=>({id:Number(row.id),name:String(row.name),kind:String(row.kind)}))});
    }catch(error){next(error);}
  });
  app.put("/api/clinic/users/:id/services",m.auth,m.admin,async(req,res,next)=>{
    const clinicId=Number(res.locals.auth.clinicId),id=Number(req.params.id),raw:unknown=req.body?.serviceIds;
    if(!Number.isSafeInteger(id)||id<1||!Array.isArray(raw)||raw.length>100||raw.some(value=>!Number.isSafeInteger(value)||Number(value)<1)){res.status(400).json({error:{code:"invalid_services"}});return;}
    const ids=[...new Set(raw as number[])].sort((a,b)=>a-b);const connection=await pool.getConnection();
    try{
      await connection.beginTransaction();
      const [users]=await connection.execute<RowDataPacket[]>("SELECT doctor_id FROM users WHERE clinic_id=? AND id=? AND role='clinic_user' FOR UPDATE",[clinicId,id]);
      if(!users.length){await connection.rollback();res.sendStatus(404);return;}

      if(ids.length){const [available]=await connection.query<RowDataPacket[]>("SELECT idSpec FROM specialite WHERE idSpec IN (?) AND (clinic_id=? OR clinic_id IS NULL) FOR UPDATE",[ids,clinicId]);if(available.length!==ids.length){await connection.rollback();res.status(400).json({error:{code:"invalid_services"}});return;}}
      const [before]=await connection.execute<RowDataPacket[]>("SELECT service_id FROM clinic_doctor_services WHERE clinic_id=? AND user_id=? ORDER BY service_id",[clinicId,id]);const previous=before.map(row=>Number(row.service_id));
      if(JSON.stringify(previous)!==JSON.stringify(ids)){
        await connection.execute("DELETE FROM clinic_doctor_services WHERE clinic_id=? AND user_id=?",[clinicId,id]);
        for(const service of ids)await connection.execute("INSERT INTO clinic_doctor_services(clinic_id,user_id,service_id,assigned_by_user_id) VALUES (?,?,?,?)",[clinicId,id,service,Number(res.locals.auth.sub)]);
        await connection.execute("INSERT INTO clinic_doctor_service_events(clinic_id,user_id,actor_user_id,previous_services,assigned_services) VALUES (?,?,?,?,?)",[clinicId,id,Number(res.locals.auth.sub),JSON.stringify(previous),JSON.stringify(ids)]);
      }
      await connection.commit();res.json({saved:true,serviceIds:ids});
    }catch(error){await connection.rollback();next(error);}finally{connection.release();}
  });
  app.get("/api/consultations/services",m.auth,m.consult,m.linked,async(_req,res,next)=>{
    const clinicId=Number(res.locals.auth.clinicId),userId=Number(res.locals.auth.sub),doctorId=Number(res.locals.doctorId);
    try{const [rows]=await pool.execute<RowDataPacket[]>(`SELECT s.idSpec AS id,s.libelle_spec AS name,(s.idSpec=m.idspec) AS isPrimary FROM medecin m INNER JOIN specialite s ON (s.idSpec=m.idspec OR EXISTS(SELECT 1 FROM clinic_doctor_services ds WHERE ds.clinic_id=? AND ds.user_id=? AND ds.service_id=s.idSpec)) WHERE m.idmed=? AND (s.clinic_id=? OR s.clinic_id IS NULL) ORDER BY isPrimary DESC,s.libelle_spec`,[clinicId,userId,doctorId,clinicId]);res.json({services:rows.map(row=>({id:Number(row.id),name:String(row.name),isPrimary:Boolean(row.isPrimary)}))});}catch(error){next(error);}
  });
}
