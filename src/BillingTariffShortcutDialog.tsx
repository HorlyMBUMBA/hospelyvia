import { useEffect, useId, useRef, useState } from "react";
import { ClinicTariffsPage, type TariffTab } from "./ClinicTariffsPage";
import type { ClinicFee, ConsultationCareExam } from "./authApi";
import { translate, type Language } from "./i18n";

export type InvoiceExamTariffTarget={sourceId:number|null;catalogId:number|null;category:string|null;description:string};
export function BillingTariffShortcutDialog({sourceType,description,invoiceNumber,language,fees,catalog,canCreate,canUpdate,canDelete,onSaved,onClose,examTarget,examOptions=[]}:{sourceType:string;description:string;invoiceNumber:string;language:Language;fees:ClinicFee[];catalog:ConsultationCareExam[];canCreate:boolean;canUpdate:boolean;canDelete:boolean;onSaved:()=>Promise<void>;onClose:()=>void;examTarget?:InvoiceExamTariffTarget;examOptions?:InvoiceExamTariffTarget[]}) {
  const dialog=useRef<HTMLDialogElement>(null),headingId=useId();
  const tr=(value:string)=>translate(language,value);
  const tab:TariffTab=({exam:"exam",pharmacy:"medicine",hospital_day:"hospital_day",consultation:"consultation",vitals:"vitals",nursing:"nursing",hospital_vitals:"nursing"} as Record<string,TariffTab>)[sourceType]??"other";
  const code=({consultation:"CONSULTATION",vitals:"VITALS",hospital_day:"HOSPITAL_DAY",nursing:"NURSING",hospital_vitals:"HOSPITAL_VITALS"} as Record<string,string>)[sourceType];
  const [examIndex,setExamIndex]=useState(()=>Math.max(0,examOptions.findIndex(item=>item.sourceId===examTarget?.sourceId)));
  const selectedExam=sourceType==="exam"?(examOptions[examIndex]??examTarget):undefined;
  useEffect(()=>{const element=dialog.current;element?.showModal();element?.querySelector<HTMLInputElement>('[data-shortcut-price="true"]')?.focus();return()=>element?.close();},[]);
  return <dialog ref={dialog} className="billing-tariff-shortcut-dialog" aria-labelledby={headingId} onCancel={event=>{event.preventDefault();onClose();}}>
    <header className="billing-shortcut-heading"><div><span className="billing-eyebrow">{invoiceNumber}</span><h2 id={headingId}>{tr("Configurer le tarif manquant")}</h2><p>{selectedExam?.description??description}</p></div><button type="button" className="secondary-button" onClick={onClose}>{tr("Retour à la facture")}</button></header>
    {sourceType==="exam"&&examOptions.length>1&&<label className="billing-shortcut-exam-selector">{tr("Examen à tarifer")}<select value={examIndex} onChange={event=>setExamIndex(Number(event.target.value))}>{examOptions.map((exam,index)=><option value={index} key={`${exam.sourceId}-${index}`}>{exam.category?`${exam.category} · `:""}{exam.description}</option>)}</select><small>{tr("Chaque choix présélectionne la catégorie et l’examen concernés.")}</small></label>}
    <p className="billing-help billing-shortcut-help">{tr("Après enregistrement, la facture sera actualisée et vous y reviendrez automatiquement.")}</p>
    {sourceType==="exam"&&selectedExam&&!catalog.some(item=>item.id===selectedExam.catalogId)&&<p className="billing-help billing-warning">{tr("Le rattachement de cet examen au catalogue est incomplet. Vérifiez l’examen et sa catégorie avant de configurer son tarif.")}</p>}
    {tab==="medicine"&&<p className="billing-help billing-warning">{tr("Pour les médicaments, vérifiez le prix d’achat, la marge et le taux dans les données du produit et des devises. Aucun tarif manuel ne remplace ce calcul.")}</p>}
    <ClinicTariffsPage key={selectedExam?`${examIndex}-${selectedExam.sourceId}-${selectedExam.catalogId}`:tab} initialExam={selectedExam} initialTab={tab} initialFeeCode={code} catalog={catalog} fees={fees} language={language} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} onSaved={onSaved}/>
  </dialog>;
}
