import type {PoolConnection} from 'mysql2/promise';
import type {RowDataPacket,ResultSetHeader} from 'mysql2';
import type {LabAssessment} from '../shared/lab-result-assessment.js';
import {parseAssessments} from '../shared/lab-result-assessment.js';
import type {LabCriticalCare} from '../shared/lab-critical-care.js';
export async function initializeCriticalCare(c:Pick<PoolConnection,'query'>){
 const [columns]=await c.query<RowDataPacket[]>('SHOW COLUMNS FROM lab_result_assessments');
 if(!columns.some(v=>v.Field==='revision'))await c.query('ALTER TABLE lab_result_assessments ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1');
 await c.query(`CREATE TABLE IF NOT EXISTS lab_critical_care(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,clinic_id BIGINT UNSIGNED NOT NULL,exam_id BIGINT NOT NULL,reference_id INT NOT NULL,result_revision BIGINT UNSIGNED NOT NULL,doctor_id BIGINT NOT NULL,doctor_name VARCHAR(255) CHARACTER SET utf8mb4 NOT NULL,actor_id BIGINT UNSIGNED NOT NULL,handled_on DATETIME NOT NULL,comment TEXT CHARACTER SET utf8mb4 NOT NULL,assessment_json LONGTEXT CHARACTER SET utf8mb4 NOT NULL,result_date DATE NOT NULL,result_time TIME NOT NULL,recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY critical_care_once(clinic_id,exam_id,reference_id,result_revision)) ENGINE=InnoDB`);
}
export async function loadCriticalCare(c:Pick<PoolConnection,'execute'>,clinicId:number,examIds:number[]){
 const map=new Map<string,LabCriticalCare>();if(!examIds.length)return map;
 const ids=[...new Set(examIds)];const [rows]=await c.execute<RowDataPacket[]>(`SELECT id,exam_id,reference_id,result_revision,doctor_id,doctor_name,DATE_FORMAT(handled_on,'%Y-%m-%d') AS handledDate,TIME_FORMAT(handled_on,'%H:%i') AS handledTime,comment,DATE_FORMAT(recorded_at,'%Y-%m-%d %H:%i:%s') AS recordedAt FROM lab_critical_care WHERE clinic_id=? AND exam_id IN (${ids.map(()=>'?').join(',')})`,[clinicId,...ids]);
 for(const r of rows)map.set(`${r.exam_id}:${r.result_revision}:${r.reference_id}`,{id:Number(r.id),doctorId:Number(r.doctor_id),doctorName:String(r.doctor_name),handledDate:String(r.handledDate),handledTime:String(r.handledTime),comment:String(r.comment),recordedAt:String(r.recordedAt),revision:Number(r.result_revision)});return map;
}
export function withCriticalCare(assessments:LabAssessment[],examId:number,revision:number,care:Map<string,LabCriticalCare>){return assessments.map(a=>({...a,care:a.critical?care.get(`${examId}:${revision}:${a.referenceId}`)??null:null}));}
export async function invalidateCareForReportChange(c:PoolConnection,clinicId:number,examId:number,description:string,date:string,time:string,actorId:number){
 const [old]=await c.execute<RowDataPacket[]>("SELECT description,DATE_FORMAT(dateResultat,'%Y-%m-%d') AS date,TIME_FORMAT(heureResultat,'%H:%i') AS time FROM resultat WHERE examenID=?",[examId]);
 if(old.length&&(old[0].description!==description||old[0].date!==date||old[0].time!==time)){const [updated]=await c.execute<ResultSetHeader>('UPDATE lab_result_assessments SET revision=revision+1 WHERE clinic_id=? AND exam_id=?',[clinicId,examId]);if(updated.affectedRows)await c.execute('INSERT INTO lab_reference_config_events(event_type,details) VALUES (?,?)',['critical_care_report_revised',JSON.stringify({clinicId,examId,actorId})]);}
}
export function validCareInput(body:Record<string,unknown>,now=new Date()){
 const {date,time,comment,referenceId,revision}=body;
 if(!Number.isSafeInteger(referenceId)||Number(referenceId)<1||!Number.isSafeInteger(revision)||Number(revision)<1||typeof comment!=='string'||!comment.trim()||comment.trim().length>5000||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return false;
 const day=new Date(date+'T00:00:00Z');if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==date)return false;
 const localNow=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
 return `${date} ${time}`<=localNow;
}
export async function confirmCriticalCare(c:PoolConnection,clinicId:number,patientId:number,examId:number,doctorId:number,actorId:number,body:Record<string,unknown>){
 if(!validCareInput(body))return {status:400,code:'invalid_care'};
 const [exams]=await c.execute<RowDataPacket[]>('SELECT e.examenID FROM examen e JOIN consultation co ON co.IDCons=e.IDCons WHERE e.examenID=? AND co.clinic_id=? AND co.IdPat=? AND e.execution_location=\'internal\' FOR UPDATE',[examId,clinicId,patientId]);if(!exams.length)return {status:404,code:'exam_not_found'};
 const [doctors]=await c.execute<RowDataPacket[]>('SELECT m.noms_med FROM users u JOIN medecin m ON m.idmed=u.doctor_id WHERE u.id=? AND u.clinic_id=? AND u.doctor_id=?',[actorId,clinicId,doctorId]);if(!doctors.length)return {status:403,code:'doctor_not_linked'};
 const [rows]=await c.execute<RowDataPacket[]>("SELECT a.assessments_json,a.revision,DATE_FORMAT(r.dateResultat,'%Y-%m-%d') AS date,TIME_FORMAT(r.heureResultat,'%H:%i') AS time FROM lab_result_assessments a JOIN resultat r ON r.examenID=a.exam_id WHERE a.exam_id=? AND a.clinic_id=? FOR UPDATE",[examId,clinicId]);
 if(!rows.length||Number(rows[0].revision)!==Number(body.revision))return {status:409,code:'critical_result_changed'};
 const row=rows[0],assessment=parseAssessments(row.assessments_json).find(a=>a.referenceId===body.referenceId&&a.critical!==null);if(!assessment)return {status:409,code:'result_not_critical'};
 if(`${body.date} ${body.time}`<`${row.date} ${row.time}`)return {status:400,code:'care_before_result'};
 const [existing]=await c.execute<RowDataPacket[]>('SELECT id FROM lab_critical_care WHERE clinic_id=? AND exam_id=? AND reference_id=? AND result_revision=?',[clinicId,examId,Number(body.referenceId),Number(body.revision)]);if(existing.length)return {status:409,code:'critical_already_handled'};
 const [saved]=await c.execute<ResultSetHeader>('INSERT INTO lab_critical_care(clinic_id,exam_id,reference_id,result_revision,doctor_id,doctor_name,actor_id,handled_on,comment,assessment_json,result_date,result_time) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[clinicId,examId,Number(body.referenceId),Number(body.revision),doctorId,String(doctors[0].noms_med),actorId,`${body.date} ${body.time}:00`,String(body.comment).trim(),JSON.stringify(assessment),row.date,row.time+':00']);
 await c.execute('INSERT INTO lab_reference_config_events(event_type,details) VALUES (?,?)',['critical_care_confirmed',JSON.stringify({clinicId,examId,referenceId:body.referenceId,revision:body.revision,doctorId,actorId,careId:saved.insertId})]);return {status:201,id:saved.insertId};
}
