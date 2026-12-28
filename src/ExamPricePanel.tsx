import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { saveExamPrice, type ConsultationCareExam, type ClinicFee } from "./authApi";
import { translate, type Language } from "./i18n";
import "./exam-referrals.css";

export function ExamPricePanel({ catalog, fees, language, onSaved, showConfigured=true,initialExam }: { catalog:ConsultationCareExam[];fees:ClinicFee[];language:Language;onSaved:()=>Promise<void>;showConfigured?:boolean;initialExam?:{catalogId:number|null;category:string|null} }) {
  const target=catalog.find(item=>item.id===initialExam?.catalogId);
  const defaultCategory=target?.category??(catalog.some(item=>item.category===initialExam?.category)?initialExam?.category??"":"");
  const defaultFee=fees.find(fee=>fee.active&&fee.category==="exam"&&(target?fee.code===`EXAM-${target.id}`:fee.examCategory===defaultCategory));
  const tr=(text:string)=>translate(language,text);const[mode,setMode]=useState(target?"exam":"category");const[category,setCategory]=useState(defaultCategory);const[examId,setExamId]=useState(target?String(target.id):"");const[price,setPrice]=useState(defaultFee?String(defaultFee.unitPrice):"");const[busy,setBusy]=useState(false);const[notice,setNotice]=useState("");
  const priceInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(initialExam&&defaultCategory)priceInput.current?.focus();},[initialExam,defaultCategory]);
  const categories=useMemo(()=>[...new Set(catalog.map(item=>item.category))].sort((a,b)=>a.localeCompare(b)),[catalog]);
  const matching=(cat:string,id:string)=>fees.find(fee=>fee.active&&fee.category==="exam"&&(mode==="category"?fee.examCategory===cat:fee.code===`EXAM-${id}`));
  async function save(event:FormEvent){event.preventDefault();setBusy(true);setNotice("");try{await saveExamPrice({...(mode==="category"?{category}:{catalogId:Number(examId)}),unitPrice:Number(price)});await onSaved();setNotice(tr("Tarif d’examen enregistré."));}catch{setNotice(tr("Impossible d’enregistrer le tarif. Vérifiez vos droits et le montant."));}finally{setBusy(false);}}
  return <section className="panel exam-price-panel"><h2>{tr("Tarifs des examens")}</h2><p>{tr("Définissez un prix par catégorie, puis un prix particulier pour les examens qui le nécessitent. Le prix de l’examen est prioritaire sur celui de la catégorie.")}</p><form className="exam-price-fields" onSubmit={event=>void save(event)}>
    <label>{tr("Appliquer le tarif à")}<select value={mode} onChange={event=>{const nextMode=event.target.value;setMode(nextMode);const fee=fees.find(f=>f.active&&f.category==="exam"&&(nextMode==="category"?f.examCategory===category:f.code===`EXAM-${examId}`));setPrice(fee?String(fee.unitPrice):"");}}><option value="category">{tr("Une catégorie d’examens")}</option><option value="exam">{tr("Un examen précis")}</option></select></label>
    <label>{tr("Catégorie")}<select required value={category} onChange={event=>{setCategory(event.target.value);setExamId("");const fee=matching(event.target.value,"");setPrice(fee?String(fee.unitPrice):"");}}><option value="">{tr("Choisir une catégorie")}</option>{categories.map(item=><option key={item} value={item}>{item}</option>)}</select></label>
    {mode==="exam"&&<label>{tr("Examen")}<select required value={examId} onChange={event=>{setExamId(event.target.value);const fee=matching(category,event.target.value);setPrice(fee?String(fee.unitPrice):"");}}><option value="">{tr("Choisir un examen")}</option>{catalog.filter(item=>item.category===category).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    <label>{tr("Prix unitaire")}<input ref={priceInput} data-shortcut-price={initialExam&&defaultCategory?"true":undefined} required type="number" min="0" max="1000000000" step="0.01" value={price} onChange={event=>setPrice(event.target.value)}/></label><button type="submit" className="primary-button" disabled={busy||!category||(mode==="exam"&&!examId)}>{tr(busy?"Enregistrement…":"Enregistrer le tarif")}</button>
  </form>{notice&&<p role="status">{notice}</p>}{showConfigured&&<div className="exam-price-list">{fees.filter(fee=>fee.active&&fee.category==="exam").map(fee=><span key={fee.id}>{fee.label} · {fee.unitPrice.toLocaleString(undefined,{maximumFractionDigits:2})}{fee.examCategory&&` · ${tr("Tarif de catégorie")}`}</span>)}</div>}</section>;
}
