import { randomBytes } from "node:crypto";
import type { ResultSetHeader,RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import pool from "./database.js";
import { readMedicinePrices } from "./medicine-pricing.js";
import { examFeeExpression } from "./exam-referrals.js";

type Act={patientId:number;key:string;date:string;sourceType:string;sourceId:number;description:string;quantity:number;price:number|null;feeId:number|null;category:string;closedOn?:string|null};
const cents=(value:number)=>Math.round(value*100)/100;
const episode=(row:RowDataPacket)=>row.appointmentId?`appointment-${row.appointmentId}`:`day-${row.date}`;
async function collect(connection:PoolConnection,clinicId:number,startedOn:string):Promise<Act[]>{
  const [consultations]=await connection.execute<RowDataPacket[]>("SELECT IDCons AS id,IdPat AS patientId,IDRDV AS appointmentId,DATE_FORMAT(dateCons,'%Y-%m-%d') AS date FROM consultation WHERE clinic_id=?",[clinicId]);
  const consults=new Map(consultations.map(row=>[Number(row.id),row]));
  const [fees]=await connection.execute<RowDataPacket[]>("SELECT id,fee_code,unit_price FROM clinic_fee_catalog WHERE clinic_id=? AND active=1",[clinicId]);const feeMap=new Map(fees.map(row=>[String(row.fee_code),row]));
  const priced=(code:string,fallback?:string)=>feeMap.get(code)??(fallback?feeMap.get(fallback):undefined);
  const acts:Act[]=[];
  function add(row:RowDataPacket,type:string,id:number,key:string,date:string,description:string,category:string,fee?:RowDataPacket,quantity=1,price?:number|null,closedOn?:string|null){acts.push({patientId:Number(row.patientId),sourceType:type,sourceId:id,key,date,description:description.slice(0,255),category,quantity,feeId:fee?Number(fee.id):null,price:price!==undefined?price:fee?Number(fee.unit_price):null,closedOn});}
  for(const row of consultations)add(row,"consultation",Number(row.id),episode(row),String(row.date),"Consultation","consultation",priced("CONSULTATION"));
  const [vitals]=await connection.execute<RowDataPacket[]>("SELECT IdPrel AS id,IdPat AS patientId,IDCons AS consultationId,IDRDV AS appointmentId,DATE_FORMAT(DatePrel,'%Y-%m-%d') AS date FROM preleverecept WHERE clinic_id=?",[clinicId]);
  for(const row of vitals){const c=consults.get(Number(row.consultationId));add(row,"vitals",Number(row.id),episode(c??row),String(row.date),"Prélèvement des signes vitaux","nursing",priced("VITALS"));}
  const [exams]=await connection.execute<RowDataPacket[]>(`SELECT e.examenID AS id,c.IdPat AS patientId,c.IDCons AS consultationId,DATE_FORMAT(e.dateExamen,'%Y-%m-%d') AS date,COALESCE(NULLIF(e.designationExamen,''),el.LIBELLE,e.typeExamen) AS description,${examFeeExpression("id")} AS feeId,${examFeeExpression("unit_price")} AS price FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons LEFT JOIN examenlabo el ON el.id=e.idExamenLabo WHERE c.clinic_id=? AND e.execution_location='internal' AND e.statut='Réalisé'`,[clinicId]);
  for(const row of exams){const c=consults.get(Number(row.consultationId));if(c)add(row,"exam",Number(row.id),episode(c),String(row.date),String(row.description),"lab",row.feeId!==null?{id:row.feeId,unit_price:row.price} as RowDataPacket:undefined);}
  const [stays]=await connection.execute<RowDataPacket[]>("SELECT h.IdAdm AS id,h.IdPat AS patientId,h.IDCons AS consultationId,h.IdCh AS roomId,ch.NomCh AS roomName,DATE_FORMAT(h.DateAdm,'%Y-%m-%d') AS date,DATE_FORMAT(LEAST(COALESCE(h.DateSortie,CURRENT_DATE),CURRENT_DATE),'%Y-%m-%d') AS endDate,DATE_FORMAT(h.DateSortie,'%Y-%m-%d') AS closedOn FROM hospitalisation h INNER JOIN chambre ch ON ch.clinic_id=h.clinic_id AND ch.IdCh=h.IdCh WHERE h.clinic_id=? AND h.DateAdm<=CURRENT_DATE",[clinicId]);
  const stayMap=new Map(stays.map(row=>[Number(row.id),row]));
  const stayKey=(row:RowDataPacket)=>{const c=consults.get(Number(row.consultationId));return c?episode(c):`stay-${row.id}`;};
  const [transfers]=await connection.execute<RowDataPacket[]>("SELECT t.IdAdm,t.from_room_id,t.to_room_id,fr.NomCh AS fromName,tr.NomCh AS toName,DATE_FORMAT(t.transfer_date,'%Y-%m-%d') AS date FROM hospitalisation_transferts t INNER JOIN chambre fr ON fr.clinic_id=t.clinic_id AND fr.IdCh=t.from_room_id INNER JOIN chambre tr ON tr.clinic_id=t.clinic_id AND tr.IdCh=t.to_room_id WHERE t.clinic_id=? ORDER BY t.transfer_date,t.transfer_time,t.id",[clinicId]);
  for(const row of stays){
    const changes=transfers.filter(t=>Number(t.IdAdm)===Number(row.id));
    const date=new Date(`${String(row.date)<startedOn?startedOn:row.date}T00:00:00Z`),end=new Date(`${row.endDate}T00:00:00Z`);
    // One charge per calendar day, including the admission and discharge dates.
    for(;date<=end;date.setUTCDate(date.getUTCDate()+1)){
      const day=date.toISOString().slice(0,10),change=changes.filter(t=>String(t.date)<day).at(-1),first=changes[0];
      const room=change?change.to_room_id:first?first.from_room_id:row.roomId;const name=change?change.toName:first?first.fromName:row.roomName;
      add(row,"hospital_day",Number(row.id),stayKey(row),day,`Séjour · ${name}`,"stay",priced(`ROOM-${room}`,"HOSPITAL_DAY"),1,undefined,row.closedOn?String(row.closedOn):null);
    }
  }
  const [nursing]=await connection.execute<RowDataPacket[]>("SELECT t.IdTraite AS id,t.IdAdm AS stayId,DATE_FORMAT(t.DateTraite,'%Y-%m-%d') AS date,t.Traitement_Pat AS description FROM traitement t WHERE t.clinic_id=?",[clinicId]);
  for(const row of nursing){const h=stayMap.get(Number(row.stayId));if(h)add(h,"nursing",Number(row.id),stayKey(h),String(row.date),String(row.description),"nursing",priced("NURSING"));}
  const [hospitalVitals]=await connection.execute<RowDataPacket[]>("SELECT IdPrel AS id,IdAdm AS stayId,DATE_FORMAT(DatePrel,'%Y-%m-%d') AS date FROM pelevement WHERE clinic_id=?",[clinicId]);
  for(const row of hospitalVitals){const h=stayMap.get(Number(row.stayId));if(h)add(h,"hospital_vitals",Number(row.id),stayKey(h),String(row.date),"Surveillance des constantes en hospitalisation","nursing",priced("HOSPITAL_VITALS","VITALS"));}
  const [deliveries]=await connection.execute<RowDataPacket[]>(`SELECT ev.id,ev.quantity,ev.delivered_product_id AS productId,ev.delivered_product_name AS description,ev.billed_unit_price AS price,DATE_FORMAT(ev.created_at,'%Y-%m-%d') AS date,tc.IDCons AS consultationId,tc.IdAdm AS stayId,COALESCE(h.IdPat,c.IdPat) AS patientId FROM pharmacy_delivery_events ev INNER JOIN tcommande tc ON tc.num_cde=ev.order_number LEFT JOIN consultation c ON c.IDCons=tc.IDCons AND c.clinic_id=ev.clinic_id LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm AND h.clinic_id=ev.clinic_id WHERE ev.clinic_id=? AND COALESCE(h.clinic_id,c.clinic_id)=ev.clinic_id AND ev.event_type IN ('delivered','substituted')`,[clinicId]);
  for(const row of deliveries){
    const h=stayMap.get(Number(row.stayId)),c=consults.get(Number(row.consultationId));if(!h&&!c)continue;
    let price=row.price===null?null:Number(row.price);
    if(price===null&&row.productId!==null){
      const computed=(await readMedicinePrices(connection,Number(row.productId),String(row.date)))[0];
      if(computed?.unitPrice!==null&&computed?.unitPrice!==undefined){
        price=computed.unitPrice;
        await connection.execute("UPDATE pharmacy_delivery_events SET billed_unit_price=?,billed_purchase_price=?,billed_retail_margin=?,billed_exchange_rate=?,billed_rate_id=?,billed_price_method='formula' WHERE clinic_id=? AND id=? AND billed_unit_price IS NULL",[price,computed.purchasePrice,computed.retailMargin,computed.exchangeRate,computed.rateId,clinicId,Number(row.id)]);
      }
    }
    add(row,"pharmacy",Number(row.id),h?stayKey(h):episode(c!),String(row.date),String(row.description??"Médicament livré"),"medicines",undefined,Number(row.quantity),price);
  }
  return acts.sort((a,b)=>a.date.localeCompare(b.date)||a.patientId-b.patientId);
}

export async function syncAutomaticBilling(clinicId:number,actorId:number|null=null,existingConnection?:PoolConnection){
  const connection=existingConnection??await pool.getConnection();
  try{
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[clinicId]);
    await connection.execute("INSERT INTO clinic_billing_settings(clinic_id,baseline_json,started_on) VALUES (?,JSON_OBJECT(),CURRENT_DATE) ON DUPLICATE KEY UPDATE baseline_json=COALESCE(baseline_json,JSON_OBJECT()),started_on=COALESCE(started_on,CURRENT_DATE)",[clinicId]);
    const [settings]=await connection.execute<RowDataPacket[]>("SELECT currency,baseline_json,DATE_FORMAT(started_on,'%Y-%m-%d') AS startedOn FROM clinic_billing_settings WHERE clinic_id=?",[clinicId]);const currency=String(settings[0]?.currency??"CDF");
    const baseline=typeof settings[0].baseline_json==="string"?JSON.parse(settings[0].baseline_json):settings[0].baseline_json??{};
    const excludedExams=new Set<number>((baseline.examIds??[]).map(Number));
    const acts=(await collect(connection,clinicId,String(settings[0].startedOn))).filter(act=>act.sourceType==="hospital_day"?act.date>=String(settings[0].startedOn):act.sourceType==="exam"?!excludedExams.has(act.sourceId):act.sourceId>Number(baseline[act.sourceType]??0));
    const [existing]=await connection.execute<RowDataPacket[]>("SELECT id,invoice_id,source_type,source_id,DATE_FORMAT(source_date,'%Y-%m-%d') AS date,pricing_pending FROM clinic_invoice_items WHERE clinic_id=? AND source_type<>'manual'",[clinicId]);
    const sources=new Map(existing.map(row=>[`${row.source_type}:${row.source_id}:${row.date}`,row]));
    const [invoices]=await connection.execute<RowDataPacket[]>("SELECT id,patient_id,auto_episode_key,status FROM clinic_invoices WHERE clinic_id=? AND auto_episode_key IS NOT NULL FOR UPDATE",[clinicId]);
    const invoiceMap=new Map(invoices.map(row=>[`${row.patient_id}:${row.auto_episode_key}`,row]));
    // Reuse the invoice started by a prélèvement if it is linked to a consultation later.
    const byId=new Map(invoices.map(row=>[Number(row.id),row]));
    for(const act of acts){const old=sources.get(`${act.sourceType}:${act.sourceId}:${act.date}`);const previous=old?byId.get(Number(old.invoice_id)):undefined;const key=`${act.patientId}:${act.key}`;if(previous&&Number(previous.patient_id)===act.patientId&&!invoiceMap.has(key))invoiceMap.set(key,previous);}
    for(const act of acts){
      const old=sources.get(`${act.sourceType}:${act.sourceId}:${act.date}`);
      if(old){if(old.pricing_pending&&act.price!==null){await connection.execute("UPDATE clinic_invoice_items it INNER JOIN clinic_invoices i ON i.id=it.invoice_id AND i.clinic_id=it.clinic_id SET it.unit_price=?,it.line_total=?,it.fee_id=?,it.pricing_pending=0 WHERE it.id=? AND it.clinic_id=? AND i.status<>'cancelled'",[cents(act.price),cents(act.quantity*cents(act.price)),act.feeId,Number(old.id),clinicId]);}continue;}
      const mapKey=`${act.patientId}:${act.key}`;let invoice=invoiceMap.get(mapKey);
      if(invoice?.status==="cancelled")continue;
      if(!invoice){const number=`AUTO-${act.date.replaceAll("-","")}-${randomBytes(5).toString("hex").toUpperCase()}`;const[result]=await connection.execute<ResultSetHeader>("INSERT INTO clinic_invoices(clinic_id,patient_id,invoice_number,invoice_date,total_amount,created_by_user_id,auto_episode_key,currency) VALUES (?,?,?,?,0,?,?,?)",[clinicId,act.patientId,number,act.date,actorId,act.key,currency]);invoice={id:result.insertId,status:"unpaid",patient_id:act.patientId,auto_episode_key:act.key} as RowDataPacket;invoiceMap.set(mapKey,invoice);}
      const price=act.price===null?0:cents(act.price);
      await connection.execute("INSERT INTO clinic_invoice_items(clinic_id,invoice_id,description,quantity,unit_price,line_total,fee_id,source_type,source_id,source_date,pricing_pending,billing_category) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",[clinicId,invoice.id,act.description,act.quantity,price,cents(act.quantity*price),act.feeId,act.sourceType,act.sourceId,act.date,act.price===null?1:0,act.category]);
    }
    for(const invoice of new Map([...invoiceMap.values()].map(row=>[Number(row.id),row])).values()){
      const hasOpenStay=acts.some(act=>act.sourceType==="hospital_day"&&!act.closedOn&&Number(invoiceMap.get(`${act.patientId}:${act.key}`)?.id)===Number(invoice.id));
      const closed=hasOpenStay?null:acts.filter(act=>act.patientId===Number(invoice.patient_id)&&Number(invoiceMap.get(`${act.patientId}:${act.key}`)?.id)===Number(invoice.id)&&act.closedOn).map(act=>act.closedOn!).sort().at(-1)??null;
      const [totals]=await connection.execute<RowDataPacket[]>("SELECT COALESCE(SUM(line_total),0) AS total,COALESCE(SUM(pricing_pending),0) AS pending FROM clinic_invoice_items WHERE clinic_id=? AND invoice_id=?",[clinicId,invoice.id]);
      const [paid]=await connection.execute<RowDataPacket[]>("SELECT COALESCE(SUM(amount),0) AS paid FROM clinic_invoice_payments WHERE clinic_id=? AND invoice_id=?",[clinicId,invoice.id]);
      const total=Number(totals[0].total),received=Number(paid[0].paid);const status=Number(totals[0].pending)>0?(received>0?"partial":"unpaid"):total<=received?"paid":received>0?"partial":"unpaid";
      await connection.execute("UPDATE clinic_invoices SET total_amount=?,care_closed_on=?,status=? WHERE clinic_id=? AND id=? AND status<>'cancelled'",[total,closed,status,clinicId,invoice.id]);
    }
    await connection.commit();
  }catch(error){await connection.rollback();throw error;}finally{if(!existingConnection)connection.release();}
}

export async function syncBillingAfterCare(clinicId:number,actorId:number,connection?:PoolConnection){try{await syncAutomaticBilling(clinicId,actorId,connection);}catch(error){console.error("Facturation à resynchroniser au prochain accès",error instanceof Error?error.message:"Erreur de synchronisation");}}
