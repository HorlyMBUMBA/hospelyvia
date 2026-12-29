import { useEffect, useId, useRef, useState } from "react";
import { ExamPricePanel } from "./ExamPricePanel";
import { BillingAutomationSettings } from "./BillingAutomationSettings";
import { saveClinicFee, updateClinicFee, deleteClinicFee, type ClinicFee, type ConsultationCareExam } from "./authApi";
import { translate, type Language } from "./i18n";

const categories = {consultation:"Consultation",vitals:"Prélèvement",exam:"Examen",hospital_day:"Chambre / jour",other:"Autre"};
const tariffTabs = [
  {id:"consultation",label:"Consultations",description:"Gérez les prix des consultations de votre clinique.",category:"consultation",code:"CONSULTATION",hint:"CONSULTATION est le tarif utilisé pour la facturation automatique des consultations."},
  {id:"vitals",label:"Prélèvements",description:"Définissez les frais de prélèvement et de prise des constantes.",category:"vitals",code:"VITALS",hint:"VITALS est le tarif utilisé pour le prélèvement des signes vitaux."},
  {id:"nursing",label:"Soins et surveillance",description:"Configurez séparément les soins infirmiers et la surveillance en hospitalisation.",category:"other",code:"NURSING",hint:"NURSING : un soin enregistré. HOSPITAL_VITALS : une surveillance des constantes."},
  {id:"hospital_day",label:"Séjour et chambres",description:"Fixez le tarif journalier général ou un prix propre à une chambre.",category:"hospital_day",code:"HOSPITAL_DAY",hint:"HOSPITAL_DAY : tarif général par jour. ROOM-ID : tarif de la chambre concernée."},
  {id:"exam",label:"Laboratoire et examens",description:"Un prix par catégorie et, si nécessaire, un tarif particulier par examen.",category:"exam",code:"",hint:"Le tarif de l’examen est prioritaire sur celui de sa catégorie."},
  {id:"medicine",label:"Médicaments et devise",description:"Vérifiez le prix calculé des médicaments et la devise des nouvelles factures.",category:"other",code:"",hint:"Les nouveaux médicaments livrés sont tarifés automatiquement. Les anciens tarifs DRUG sont conservés pour consultation."},
  {id:"other",label:"Autres prestations",description:"Retrouvez les actes et frais complémentaires de votre établissement.",category:"other",code:"",hint:"Utilisez un code unique pour chaque prestation complémentaire."},
] as const;
export type TariffTab = typeof tariffTabs[number]["id"];
function tariffTab(fee:ClinicFee):TariffTab {
  if(fee.code.startsWith("DRUG-"))return "medicine";
  if(fee.code==="NURSING"||fee.code==="HOSPITAL_VITALS")return "nursing";
  if(fee.category==="other")return "other";
  return fee.category;
}
export function ClinicTariffsPage({catalog,fees,language,onSaved,canCreate,canUpdate,canDelete,initialTab="consultation",initialFeeCode,initialExam}:{catalog:ConsultationCareExam[];fees:ClinicFee[];language:Language;onSaved:()=>Promise<void>;canCreate:boolean;canUpdate:boolean;canDelete:boolean;initialTab?:TariffTab;initialFeeCode?:string;initialExam?:{catalogId:number|null;category:string|null}}) {
  const tr=(s:string)=>translate(language,s);
  const [activeTab,setActiveTab]=useState<TariffTab>(initialTab);
  const tabId=useId();
  const tabButtons=useRef<Array<HTMLButtonElement|null>>([]);
  const [editing,setEditing]=useState<ClinicFee|null>(()=>canUpdate&&initialFeeCode?fees.find(f=>f.code===initialFeeCode)??null:null);
  const editForm=useRef<HTMLFormElement>(null);
  const editingId=editing?.id;
  useEffect(()=>{if(editingId)editForm.current?.scrollIntoView({block:"center",behavior:"auto"});},[editingId]);
  const [query,setQuery]=useState("");const [status,setStatus]=useState("active");
  const [notice,setNotice]=useState("");const [busy,setBusy]=useState(false);
  async function run(action:()=>Promise<void>){setBusy(true);setNotice("");try{await action();await onSaved();setEditing(null);setNotice(tr("Tarif enregistré."));}catch{setNotice(tr("Impossible d’enregistrer le tarif. Vérifiez vos droits et les informations."));}finally{setBusy(false);}}
  const filtered=fees.filter(f=>tariffTab(f)===activeTab&&(status==="all"||f.active===(status==="active"))&&`${f.label} ${f.code} ${f.examCategory??""} ${categories[f.category]}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="clinic-tariffs">
    <div className="tariff-tab-navigation" role="tablist" aria-label={tr("Types de tarification")}>
      {tariffTabs.map((tab,index)=><button type="button" role="tab" id={tabId+"-tab-"+tab.id} aria-controls={tabId+"-panel-"+tab.id} aria-selected={activeTab===tab.id} tabIndex={activeTab===tab.id?0:-1} key={tab.id} ref={node=>{tabButtons.current[index]=node;}} onClick={()=>{setActiveTab(tab.id);setQuery("");setNotice("");}} onKeyDown={event=>{let next=index;if(event.key==="ArrowRight")next=(index+1)%tariffTabs.length;else if(event.key==="ArrowLeft")next=(index+tariffTabs.length-1)%tariffTabs.length;else if(event.key==="Home")next=0;else if(event.key==="End")next=tariffTabs.length-1;else return;event.preventDefault();setActiveTab(tariffTabs[next].id);setQuery("");setNotice("");tabButtons.current[next]?.focus();}}><span>{tr(tab.label)}</span><small aria-label={tr("Tarifs actifs")}>{fees.filter(f=>tariffTab(f)===tab.id&&f.active).length}</small></button>)}
    </div>
    {tariffTabs.map(tab=><section role="tabpanel" tabIndex={0} id={tabId+"-panel-"+tab.id} aria-labelledby={tabId+"-tab-"+tab.id} hidden={activeTab!==tab.id} className="tariff-type-panel" key={tab.id}>
      <header className="tariff-type-intro"><div><span className="billing-eyebrow">{tr("TARIFICATION DE LA CLINIQUE")}</span><h2>{tr(tab.label)}</h2><p>{tr(tab.description)}</p></div><span className="tariff-type-total">{fees.filter(f=>tariffTab(f)===tab.id).length} {tr("tarif(s) configuré(s)")}</span></header>
      {canCreate&&tab.id==="exam"&&<ExamPricePanel initialExam={initialExam} catalog={catalog} fees={fees} language={language} onSaved={onSaved} showConfigured={false}/>}
      {canCreate&&tab.id==="medicine"&&<BillingAutomationSettings language={language}/>}
      {canCreate&&tab.id!=="exam"&&tab.id!=="medicine"&&<form className="panel billing-form billing-tariff-create" onSubmit={event=>{event.preventDefault();const form=event.currentTarget;const data=new FormData(form);void run(async()=>{await saveClinicFee({code:String(data.get("code")),label:String(data.get("label")),category:tab.category,unitPrice:Number(data.get("price")),active:true});form.reset();});}}>
        <header className="billing-section-heading"><span className="billing-eyebrow">{tr(tab.label)}</span><h2>{tr("Ajouter un tarif")}</h2><p>{tr("Renseignez la prestation et son prix, puis ajoutez-la au catalogue ci-dessous.")}</p></header>
        <div className="billing-fields">
          <label>{tr("Libellé")}<input name="label" required maxLength={180} placeholder={tr(tab.id==="consultation"?"Ex. Consultation générale":tab.id==="vitals"?"Ex. Prélèvement des signes vitaux":tab.id==="nursing"?"Ex. Soins infirmiers":"Nom de la prestation")}/></label>
          <label>{tr("Prix unitaire")}<input name="price" required type="number" min="0" max="1000000000" step="0.01" placeholder="0,00"/></label>
          <label>{tr("Code")}{tab.id==="nursing"?<select name="code" defaultValue={initialFeeCode==="HOSPITAL_VITALS"?"HOSPITAL_VITALS":"NURSING"}><option value="NURSING">NURSING · {tr("Soins infirmiers")}</option><option value="HOSPITAL_VITALS">HOSPITAL_VITALS · {tr("Surveillance des constantes")}</option></select>:<input name="code" required pattern="[A-Za-z0-9_-]{2,60}" defaultValue={tab.code} placeholder={tab.id==="hospital_day"?"HOSPITAL_DAY ou ROOM-ID":tr("Code unique")}/>}<small>{tr("Identifiant unique du tarif")}</small></label>
          <div className="tariff-category-note"><span>{tr("Catégorie")}</span><strong>{tr(tab.label)}</strong><small>{tr("Les tarifs sont classés automatiquement dans cet onglet.")}</small></div>
        </div>
        <p className="billing-help tariff-context-help">{tr(tab.hint)}</p>
        <footer className="billing-actions"><button className="primary-button" disabled={busy}>{tr("Ajouter le tarif")}</button></footer>
      </form>}
    {notice&&<div className="access-notice" role="status">{notice}</div>}
    {editing&&tariffTab(editing)===tab.id&&<form ref={editForm} className="panel billing-form billing-edit-tariff" onSubmit={event=>{event.preventDefault();void run(()=>updateClinicFee(editing.id,{label:editing.label,unitPrice:editing.unitPrice,active:editing.active}));}}>
      <header className="billing-section-heading"><span className="billing-eyebrow">{editing.code}</span><h2>{tr("Modifier le tarif")}</h2></header>
      <div className="billing-fields"><label>{tr("Libellé")}<input required maxLength={180} value={editing.label} onChange={e=>setEditing({...editing,label:e.target.value})}/></label><label>{tr("Prix unitaire")}<input type="number" min="0" max="1000000000" step="0.01" required value={editing.unitPrice} onChange={e=>setEditing({...editing,unitPrice:Number(e.target.value)})}/></label></div>
      <label className="billing-checkbox"><input type="checkbox" checked={editing.active} onChange={e=>setEditing({...editing,active:e.target.checked})}/>{tr("Tarif actif et disponible pour les nouvelles factures")}</label>
      <footer className="billing-actions"><button type="button" className="secondary-button" onClick={()=>setEditing(null)}>{tr("Annuler")}</button><button className="primary-button" disabled={busy}>{tr("Enregistrer les modifications")}</button></footer>
    </form>}
    <section className="panel billing-tariff-list">
      <header className="billing-section-heading billing-list-heading"><div><span className="billing-eyebrow">{tr("VOTRE CATALOGUE")}</span><h2>{tr("Liste des tarifs")}</h2><p>{tr("Recherchez et gérez les tarifs de cette rubrique.")}</p></div><span className="billing-count">{activeTab===tab.id?filtered.length:0} {tr("tarif(s)")}</span></header>
      <div className="billing-filter-bar"><label className="billing-search">{tr("Rechercher")}<input placeholder={tr("Libellé, code ou catégorie…")} value={query} onChange={e=>setQuery(e.target.value)}/></label><label>{tr("Statut")}<select value={status} onChange={e=>setStatus(e.target.value)}><option value="active">{tr("Actifs")}</option><option value="inactive">{tr("Supprimés / inactifs")}</option><option value="all">{tr("Tous")}</option></select></label></div>
      <div className="table-scroll"><table className="journey-table billing-tariff-table" data-mobile-cards="true"><thead><tr>{["Libellé","Code","Catégorie","Prix unitaire","Statut","Actions"].map(s=><th key={s} scope="col">{tr(s)}</th>)}</tr></thead><tbody>{filtered.map(f=><tr key={f.id}>
        <td data-label={tr("Libellé")}><strong>{f.label}</strong></td><td data-label={tr("Code")}><span className="billing-code">{f.code}</span></td><td data-label={tr("Catégorie")}>{tr(categories[f.category])}{f.examCategory&&<small>{f.examCategory}</small>}</td><td data-label={tr("Prix unitaire")} className="billing-price">{f.unitPrice.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td data-label={tr("Statut")}><span className={`billing-status ${f.active?"active":"inactive"}`}>{tr(f.active?"Actif":"Inactif")}</span></td><td data-label={tr("Actions")}><div className="billing-row-actions">{canUpdate&&<button className="secondary-button" disabled={busy} onClick={()=>setEditing({...f})}>{tr("Modifier")}</button>}{canDelete&&f.active&&<button className="secondary-button billing-danger" disabled={busy} onClick={()=>{if(window.confirm(tr("Supprimer ce tarif du catalogue actif ? Les factures existantes seront conservées.")))void run(()=>deleteClinicFee(f.id));}}>{tr("Supprimer")}</button>}</div></td>
      </tr>)}</tbody></table></div>
      {activeTab===tab.id&&!filtered.length&&<p className="empty-state">{tr(query?"Aucun tarif ne correspond à votre recherche.":"Aucun tarif dans cette rubrique pour le statut choisi.")}</p>}
      <p className="billing-help billing-catalog-note">{tr("Les modifications s’appliquent aux prochaines factures. Les factures déjà émises conservent leurs montants.")}</p>
    </section>
    </section>)}
  </div>;
}
