import type {LabAssessment} from './lab-result-assessment.js';
import {completedAge} from './lab-reference-selection.js';
export const diagnosisStatuses={suspected:'Suspecté',confirmed:'Confirmé',ruled_out:'Écarté'} as const;
export type DiagnosisStatus=keyof typeof diagnosisStatuses;
export const diagnosisAgeBands={'0_4':'0–4 ans','5_14':'5–14 ans','15_24':'15–24 ans','25_44':'25–44 ans','45_64':'45–64 ans','65_plus':'65 ans et plus',unknown:'Âge inconnu'} as const;
export const diagnosisSexes={male:'Masculin',female:'Féminin',unknown:'Sexe non renseigné'} as const;
export function diagnosisDemographics(birth:string|null,sex:string,date:string){
 const value=sex.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const gender=['homme','male','masculin','m'].includes(value)?'male':['femme','female','feminin','f'].includes(value)?'female':'unknown';
 const age=birth?completedAge(birth,date,'years'):null;
 const ageBand=age===null?'unknown':age<5?'0_4':age<15?'5_14':age<25?'15_24':age<45?'25_44':age<65?'45_64':'65_plus';return {sex:gender,age,ageBand};
}
export function validClinicalDate(value:unknown){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;}
export type DiagnosisEvidence={assessments?:LabAssessment[];examId:number;name:string;date:string;time:string;result:string;revision:number|null;referenceValues:string|null;fingerprint:string;changed?:boolean};
export type StructuredDiagnosis={id:number;consultationId:number;catalogueId:number;label:string;status:DiagnosisStatus;basis:string;clinicalDate:string;justification:string;version:number;doctorName:string;validatedAt:string;sex:string;age:number|null;evidence:DiagnosisEvidence[]};
export type DiagnosisCatalogueItem={id:number;label:string;code:string|null};
export function currentDiagnosticConsultation(patientId:number,appointment:{id:number;status:string}|null,saved:{patientId:number;appointmentId:number|null;id:number}|null,history:Array<{id:number;appointmentId:number}>){
 if(saved?.patientId===patientId&&saved.appointmentId===(appointment?.id??null))return saved.id;
 return appointment?.status==='completed'?history.find(c=>c.appointmentId===appointment.id)?.id??null:null;
}
