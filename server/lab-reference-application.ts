import {loadCriticalCare,withCriticalCare} from './lab-critical-care.js';
import {parseAssessments,assessLabValue} from '../shared/lab-result-assessment.js';
import type {PoolConnection} from 'mysql2/promise';
import type {RowDataPacket} from 'mysql2';
import {profileApplies,profileSummary,type LabProfile} from '../shared/lab-reference-selection.js';
export async function applicableLabReferences(c:Pick<PoolConnection,'execute'>,clinicId:number,examId:number,date:string,clinicalContext:string){
 const [rows]=await c.execute<RowDataPacket[]>(`SELECT e.idExamenLabo AS catalogueId,p.SexePat AS sex,DATE_FORMAT(p.DateNaisPat,'%Y-%m-%d') AS birthDate FROM examen e JOIN consultation co ON co.IDCons=e.IDCons JOIN patient p ON p.clinic_id=co.clinic_id AND p.IdPat=co.IdPat WHERE e.examenID=? AND co.clinic_id=? AND e.execution_location='internal'`,[examId,clinicId]);
 if(!rows.length)return null;const patient=rows[0];const [profiles]=await c.execute<RowDataPacket[]>("SELECT * FROM examenvaleur WHERE clinic_id=? AND idexamen=? AND reference_status='validated'",[clinicId,patient.catalogueId]);
 return profiles.filter(p=>profileApplies(p as unknown as LabProfile,{clinicId,examCatalogueId:Number(patient.catalogueId),birthDate:patient.birthDate,sex:String(patient.sex),date,clinicalContext}));
}
export async function saveLabReferenceSnapshot(c:PoolConnection,clinicId:number,examId:number,date:string,ids:unknown,clinicalContext:unknown,actorId:number){
 if(!Array.isArray(ids)||ids.length>50||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length||!['general','not_pregnant','pregnant'].includes(String(clinicalContext)))return false;
 // Serializes activation/deactivation and the result's reference snapshot.
 await c.execute('SELECT id FROM lab_reference_control WHERE id=1 FOR UPDATE');
 const applicable=await applicableLabReferences(c,clinicId,examId,date,String(clinicalContext));if(!applicable)return false;
 const selected=ids.map(id=>applicable.find(p=>Number(p.id)===id));if(selected.some(p=>!p))return false;
 if(new Set(selected.map(p=>String(p!.parameter_name).trim().toLocaleLowerCase())).size!==selected.length)return false;
 const profiles=selected as RowDataPacket[];const summary=profiles.map(p=>profileSummary(p as unknown as LabProfile)).join('\n');
 await c.execute(`INSERT INTO lab_result_reference_snapshots(exam_id,clinic_id,reference_text,profiles_json,evaluated_on,clinical_context,actor_id) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE reference_text=VALUES(reference_text),profiles_json=VALUES(profiles_json),evaluated_on=VALUES(evaluated_on),clinical_context=VALUES(clinical_context),actor_id=VALUES(actor_id)`,[examId,clinicId,summary,JSON.stringify(profiles),date,String(clinicalContext),actorId]);
 await c.execute('INSERT INTO lab_reference_config_events(event_type,details) VALUES (?,?)',['result_reference_snapshot',JSON.stringify({clinicId,examId,actorId,date,ids,clinicalContext,profiles})]);return true;
}

export async function saveLabAssessments(c:PoolConnection,clinicId:number,examId:number,measurements:unknown,referenceChanged:boolean,actorId:number){
 if(measurements===undefined&&!referenceChanged)return true;
 if(measurements!==undefined&&(!Array.isArray(measurements)||measurements.length>50))return false;
 const [rows]=await c.execute<RowDataPacket[]>("SELECT profiles_json,DATE_FORMAT(evaluated_on,'%Y-%m-%d') AS date,clinical_context FROM lab_result_reference_snapshots WHERE exam_id=? AND clinic_id=?",[examId,clinicId]);
 if(measurements!==undefined){await c.execute('SELECT id FROM lab_reference_control WHERE id=1 FOR UPDATE');}
 const profiles:Record<string,unknown>[]=rows.length?JSON.parse(rows[0].profiles_json):[];
 if(measurements!==undefined&&profiles.length){const active=await applicableLabReferences(c,clinicId,examId,rows[0].date,rows[0].clinical_context);if(!active||profiles.some(p=>!active.some(a=>Number(a.id)===Number(p.id)&&Number(a.version)===Number(p.version))))return false;}
 const values=(measurements??[]) as Array<{referenceId:number;value:string;unit:string}>;
 if(values.some(v=>!v||!Number.isSafeInteger(v.referenceId)||typeof v.value!=='string'||v.value.length>80||typeof v.unit!=='string'||v.unit.length>50||!profiles.some(p=>Number(p.id)===v.referenceId))||new Set(values.map(v=>v.referenceId)).size!==values.length)return false;
 const assessments=profiles.map(p=>{const v=values.find(v=>v.referenceId===Number(p.id));return assessLabValue(p,v?.value??'',v?.unit??String(p.unit??''));});
 await c.execute('INSERT INTO lab_result_assessments(exam_id,clinic_id,assessments_json,actor_id) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE assessments_json=VALUES(assessments_json),actor_id=VALUES(actor_id),revision=revision+1',[examId,clinicId,JSON.stringify(assessments),actorId]);
 const [savedVersion]=await c.execute<RowDataPacket[]>('SELECT revision FROM lab_result_assessments WHERE exam_id=? AND clinic_id=?',[examId,clinicId]);
 await c.execute('INSERT INTO lab_reference_config_events(event_type,details) VALUES (?,?)',['result_assessment',JSON.stringify({clinicId,examId,actorId,revision:Number(savedVersion[0].revision),assessments})]);return true;
}

export async function loadPatientCriticalResults(c:Pick<PoolConnection,'execute'>,clinicId:number,patientId:number){
 const [rows]=await c.execute<RowDataPacket[]>(`SELECT e.examenID AS examId,co.IDCons AS consultationId,COALESCE(NULLIF(e.designationExamen,''),el.LIBELLE,e.typeExamen) AS examName,DATE_FORMAT(r.dateResultat,'%Y-%m-%d') AS date,TIME_FORMAT(r.heureResultat,'%H:%i') AS time,a.revision,a.assessments_json FROM lab_result_assessments a JOIN examen e ON e.examenID=a.exam_id JOIN consultation co ON co.IDCons=e.IDCons AND co.clinic_id=a.clinic_id JOIN resultat r ON r.examenID=e.examenID LEFT JOIN examenlabo el ON el.id=e.idExamenLabo WHERE co.clinic_id=? AND co.IdPat=? AND e.execution_location='internal' ORDER BY r.dateResultat DESC,r.heureResultat DESC,e.examenID DESC`,[clinicId,patientId]);
 const care=await loadCriticalCare(c,clinicId,rows.map(r=>Number(r.examId)));
 return rows.map(row=>({revision:Number(row.revision),examId:Number(row.examId),consultationId:Number(row.consultationId),examName:String(row.examName),date:String(row.date),time:String(row.time??''),assessments:withCriticalCare(parseAssessments(row.assessments_json),Number(row.examId),Number(row.revision),care).filter(a=>a.critical!==null)})).filter(row=>row.assessments.length);
}
