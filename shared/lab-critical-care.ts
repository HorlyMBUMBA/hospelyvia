export type LabCriticalCare={id:number;doctorId:number;doctorName:string;handledDate:string;handledTime:string;comment:string;recordedAt:string;revision:number};
export function parseCriticalCare(value:unknown):LabCriticalCare|null{
 if(!value||typeof value!=='object')return null;const v=value as Record<string,unknown>;
 return Number.isSafeInteger(v.id)&&Number.isSafeInteger(v.doctorId)&&Number.isSafeInteger(v.revision)&&['doctorName','handledDate','handledTime','comment','recordedAt'].every(k=>typeof v[k]==='string')?v as LabCriticalCare:null;
}
