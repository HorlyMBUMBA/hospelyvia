import { useEffect, useId, useRef, useState } from "react";
import { getCompanyInvoiceDetail, type ClinicInvoice } from "./authApi";
import { InvoiceDetail } from "./InvoicePaymentsWorkspace";
import { translate, type Language } from "./i18n";

export function CompanyInvoiceDetailDialog({companyId,invoiceId,language,onClose}:{companyId:number;invoiceId:number;language:Language;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),heading=useId();
  const [invoice,setInvoice]=useState<ClinicInvoice|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  const tr=(s:string)=>translate(language,s);
  useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
  useEffect(()=>{let active=true;void getCompanyInvoiceDetail(companyId,invoiceId).then(value=>{if(active)setInvoice(value);}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[companyId,invoiceId,retry]);
  return <dialog ref={dialog} className="company-invoice-detail-dialog" aria-labelledby={heading} onCancel={event=>{event.preventDefault();onClose();}}>
    <header className="company-invoice-detail-heading"><div><span className="billing-eyebrow">{tr("RELEVÉ MENSUEL")}</span><h2 id={heading}>{tr("Détail de la facture")}</h2>{invoice&&<p>{invoice.patientName} · {invoice.invoiceNumber}</p>}</div><button type="button" className="secondary-button" onClick={onClose}>{tr("Retour au relevé")}</button></header>
    {!invoice&&!error&&<p role="status">{tr("Chargement de la facture…")}</p>}
    {error&&<div role="alert"><p>{tr("Impossible de charger cette facture. Vérifiez la connexion et vos droits.")}</p><button type="button" className="secondary-button" onClick={()=>{setError(false);setInvoice(null);setRetry(n=>n+1);}}>{tr("Réessayer")}</button></div>}
    {invoice&&<InvoiceDetail key={invoice.id} invoice={invoice} busy={false} canPay={false} tr={tr} pay={async()=>{}} initialFormat="detailed"/>}
  </dialog>;
}
