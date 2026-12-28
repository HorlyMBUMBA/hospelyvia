import type {PoolConnection} from 'mysql2/promise';
import type {RowDataPacket} from 'mysql2';
export type DiagnosisStatsFilters={from:string;to:string;status:string;sex:string;ageBand:string;catalogueId:number|null};
export async function clinicalDiagnosisStatistics(c:Pick<PoolConnection,'execute'>,clinicId:number,f:DiagnosisStatsFilters){
 const [rows]=await c.execute<RowDataPacket[]>(`SELECT ev.* FROM clinical_diagnosis_events ev JOIN consultation co ON co.IDCons=ev.consultation_id AND co.clinic_id=ev.clinic_id WHERE ev.clinic_id=? AND co.dateCons BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM clinical_diagnosis_events newer WHERE newer.clinic_id=ev.clinic_id AND newer.diagnosis_id=ev.diagnosis_id AND newer.version>ev.version)`,[clinicId,f.from,f.to]);
 const cohort=rows.filter(r=>(f.sex==='all'||r.sex===f.sex)&&(f.ageBand==='all'||r.age_band===f.ageBand));
 const denominator=new Set(cohort.map(r=>Number(r.patient_id))).size;
 const selected=cohort.filter(r=>(f.status==='all'||r.status===f.status)&&(f.catalogueId===null||Number(r.catalogue_id)===f.catalogueId));
 type Bucket={key:string;label:string;status:string;sex:string;ageBand:string;diagnoses:number;patients:Set<number>};
 const group=(dimensions:'condition'|'demographics')=>{const buckets=new Map<string,Bucket>();for(const r of selected){const key=dimensions==='condition'?`${r.catalogue_id}:${r.status}`:`${r.sex}:${r.age_band}`;let bucket=buckets.get(key);if(!bucket){bucket={key,label:dimensions==='condition'?String(r.label):'',status:dimensions==='condition'?String(r.status):'',sex:String(r.sex),ageBand:String(r.age_band),diagnoses:0,patients:new Set()};buckets.set(key,bucket);}bucket.diagnoses++;bucket.patients.add(Number(r.patient_id));}return [...buckets.values()].map(b=>({...b,patients:b.patients.size,percent:denominator?Number((b.patients.size/denominator*100).toFixed(2)):null})).sort((a,b)=>b.patients-a.patients||a.label.localeCompare(b.label,'fr'));};
 const patients=new Set(selected.map(r=>Number(r.patient_id))).size;
 return {from:f.from,to:f.to,filters:f,denominator,patients,diagnoses:selected.length,percent:denominator?Number((patients/denominator*100).toFixed(2)):null,conditions:group('condition'),demographics:group('demographics'),definition:'Patients uniques avec au moins un diagnostic structuré rattaché à une consultation de la période, selon les filtres sexe/âge ; tous diagnostics et statuts pour le dénominateur. Statut actuellement validé des diagnostics des consultations de la période. Les catégories ne sont pas additives. Les anciens diagnostics libres sont exclus.'};
}
