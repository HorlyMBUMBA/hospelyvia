import {parseCriticalCare,type LabCriticalCare} from './lab-critical-care.js';
export type LabAssessment={care?:LabCriticalCare|null;referenceId:number;version:number;parameter:string;value:string;unit:string;lower:number|null;upper:number|null;criticalLow:number|null;criticalHigh:number|null;critical:'low'|'high'|null;status:'low'|'normal'|'high'|'uninterpretable';reason:string;method:string;device:string};
export const assessmentLabels={low:'↓ Bas',normal:'Normal — dans l’intervalle',high:'↑ Élevé',uninterpretable:'Non interprétable automatiquement'};
export function numericValue(value:unknown):number|null{
 if(typeof value!=='string'&&typeof value!=='number')return null;
 const text=String(value).trim();if(!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(text))return null;
 const exponent=Number(text.toLowerCase().split('e')[1]??0);if(Math.abs(exponent)>400)return null;
 const number=Number(text.replace(',','.'));return Number.isFinite(number)?number:null;
}
function compareDecimal(a:unknown,b:unknown){
 const parts=(v:unknown)=>{const [mantissa,exp='0']=String(v).trim().replace(',','.').toLowerCase().split('e');const decimals=mantissa.split('.')[1]?.length??0;return {integer:BigInt(mantissa.replace('.','').replace(/^\+/,'')),scale:decimals-Number(exp)};};
 const x=parts(a),y=parts(b),scale=Math.max(x.scale,y.scale);const left=x.integer*10n**BigInt(scale-x.scale),right=y.integer*10n**BigInt(scale-y.scale);return left<right?-1:left>right?1:0;
}
export function validCriticalThresholds(profile:Record<string,unknown>){
 const lo=profile.critical_low,hi=profile.critical_high,hasLo=lo!=null&&lo!=='',hasHi=hi!=null&&hi!=='';
 if(!hasLo&&!hasHi)return true;
 if(!['interval','decision_limit','therapeutic'].includes(String(profile.result_kind)))return false;
 if((hasLo&&numericValue(lo)===null)||(hasHi&&numericValue(hi)===null))return false;
 if(hasLo&&hasHi&&compareDecimal(lo,hi)>=0)return false;
 if(hasLo&&numericValue(profile.lower_bound)!==null&&compareDecimal(lo,profile.lower_bound)>=0)return false;
 if(hasHi&&numericValue(profile.upper_bound)!==null&&compareDecimal(hi,profile.upper_bound)<=0)return false;
 return true;
}
export function assessLabValue(profile:Record<string,unknown>,value:unknown,unit:unknown):LabAssessment{
 const lower=numericValue(profile.lower_bound),upper=numericValue(profile.upper_bound),number=numericValue(value);
 let status:LabAssessment['status']='uninterpretable',reason='Une valeur numérique exacte est nécessaire.';
 if(number!==null){
  if(String(unit)!==String(profile.unit)||!String(unit??'').trim())reason='L’unité doit correspondre exactement à la référence ; aucune conversion automatique.';
  else if(profile.result_kind!=='interval'||lower===null||upper===null||lower>upper)reason='Cette référence ne définit pas un intervalle numérique bilatéral ; interprétation par le laboratoire.';
  else {status=compareDecimal(value,profile.lower_bound)<0?'low':compareDecimal(value,profile.upper_bound)>0?'high':'normal';reason='Comparaison avec les bornes inclusives de la référence activée retenue.';}
 }
 const criticalLow=numericValue(profile.critical_low),criticalHigh=numericValue(profile.critical_high);
 let critical:LabAssessment['critical']=null;
 if(number!==null&&String(unit)===String(profile.unit)&&String(unit??'').trim()&&validCriticalThresholds(profile)){
  if(criticalLow!==null&&compareDecimal(value,profile.critical_low)<=0)critical='low';
  else if(criticalHigh!==null&&compareDecimal(value,profile.critical_high)>=0)critical='high';
 }
 return {care:null,referenceId:Number(profile.id),version:Number(profile.version),parameter:String(profile.parameter_name),value:String(value??''),unit:String(unit??''),lower,upper,criticalLow,criticalHigh,critical,status,reason,method:String(profile.method),device:String(profile.device)};
}
export function parseAssessments(value:unknown):LabAssessment[]{
 try{const rows=typeof value==='string'?JSON.parse(value):value;return Array.isArray(rows)?rows.filter(r=>r&&Number.isSafeInteger(r.referenceId)&&typeof r.parameter==='string'&&typeof r.value==='string'&&typeof r.unit==='string'&&['low','normal','high','uninterpretable'].includes(r.status)).map(r=>({...r,care:parseCriticalCare(r.care),criticalLow:numericValue(r.criticalLow),criticalHigh:numericValue(r.criticalHigh),critical:['low','high'].includes(r.critical)?r.critical:null})):[];}catch{return [];}
}
