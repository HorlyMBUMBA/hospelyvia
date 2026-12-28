import type {Express,RequestHandler} from 'express';
import type {RowDataPacket} from 'mysql2';
import pool from './database.js';
import {loadPatientCriticalResults} from './lab-reference-application.js';
import {confirmCriticalCare} from './lab-critical-care.js';
export function registerLabCriticalCareRoutes(app:Express,auth:RequestHandler,read:RequestHandler,update:RequestHandler,linked:RequestHandler){
 const base='/api/consultations/patients/:id/critical-results';
 app.get(base,auth,read,linked,async(q,r,next)=>{const clinicId=Number(r.locals.auth.clinicId),patientId=Number(q.params.id);if(!Number.isSafeInteger(patientId)||patientId<1){r.sendStatus(400);return;}try{
  const [patients]=await pool.execute<RowDataPacket[]>('SELECT 1 FROM patient WHERE clinic_id=? AND IdPat=? LIMIT 1',[clinicId,patientId]);if(!patients.length){r.sendStatus(404);return;}
  const results=await loadPatientCriticalResults(pool,clinicId,patientId);r.set('Cache-Control','private, no-store').json({results,canConfirm:r.locals.permissions?.consultation?.update===true});
 }catch(e){next(e);}});
 app.post(base+'/:examId/care',auth,read,update,linked,async(q,r,next)=>{
  const patientId=Number(q.params.id),examId=Number(q.params.examId),clinicId=Number(r.locals.auth.clinicId);
  if(!Number.isSafeInteger(patientId)||patientId<1||!Number.isSafeInteger(examId)||examId<1||!q.body||typeof q.body!=='object'||Array.isArray(q.body)){r.sendStatus(400);return;}
  const c=await pool.getConnection();try{await c.beginTransaction();const result=await confirmCriticalCare(c,clinicId,patientId,examId,Number(r.locals.doctorId),Number(r.locals.auth.sub),q.body);if(result.status!==201){await c.rollback();r.status(result.status).json({error:{code:result.code}});return;}await c.commit();r.status(201).json({saved:true,id:result.id});}catch(e){await c.rollback();next(e);}finally{c.release();}
 });
}
