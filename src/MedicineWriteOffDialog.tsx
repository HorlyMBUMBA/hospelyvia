import { useEffect,useRef,useState } from 'react';
import type { CatalogueRow } from '../shared/medicine-catalogue';
import { medicineDisplayName } from '../shared/medicine-search';
import { translate,type Language } from './i18n';

export type MedicineWriteOffInput={productId:number;locationId:number;quantity:number;category:'expired'|'damaged';reason:string;reference:string};
export function MedicineWriteOffDialog({row,language,busy,error,onClose,onSubmit}:{row:CatalogueRow;language:Language;busy:boolean;error:string;onClose:()=>void;onSubmit:(input:MedicineWriteOffInput)=>void}){
 const tr=(v:string)=>translate(language,v),dialog=useRef<HTMLDialogElement>(null),quantityInput=useRef<HTMLInputElement>(null);
 const [category,setCategory]=useState<'expired'|'damaged'>(row.expiry==='expired'?'expired':'damaged'),[quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[reference,setReference]=useState('');
 useEffect(()=>{const d=dialog.current;d?.showModal();quantityInput.current?.focus();return()=>d?.close();},[]);
 const amount=Number(quantity),after=row.quantity-amount,maximum=Math.min(row.quantity,1e9),valid=Boolean(row.location?.active)&&amount>0&&amount<=maximum&&reason.trim().length>0;
 const format=(v:number)=>v.toLocaleString('fr-FR',{maximumFractionDigits:8});
 return <dialog ref={dialog} className="medicine-writeoff-dialog" aria-labelledby="medicine-writeoff-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <header><div><span>{tr('SORTIE NON COMMERCIALE')}</span><h2 id="medicine-writeoff-title">{tr('Sortir un médicament du stock')}</h2><p>{medicineDisplayName(row.product)} · {row.location?.name}</p></div><button type="button" disabled={busy} className="writeoff-close" aria-label={tr('Fermer')} onClick={onClose}>×</button></header>
  {error&&<p className="writeoff-error" role="alert">{error}</p>}
  <form onSubmit={e=>{e.preventDefault();if(valid&&row.location&&!busy)onSubmit({productId:row.product.id,locationId:Number(row.location.id),quantity:amount,category,reason:reason.trim(),reference:reference.trim()});}}>
   <div className="writeoff-stock"><div><small>{tr('Stock disponible')}</small><strong>{format(row.quantity)} <span>{row.product.packaging}</span></strong></div><div><small>{tr('Stock après sortie')}</small><strong className={after<0?'invalid':''}>{quantity&&Number.isFinite(after)?format(Math.max(0,after)):'—'}</strong></div></div>
   <div className="writeoff-grid"><label>{tr('Motif de sortie')}<select value={category} disabled={busy} onChange={e=>setCategory(e.target.value as 'expired'|'damaged')}><option value="expired">{tr('Périmé')}</option><option value="damaged">{tr('Altéré / endommagé')}</option></select></label><label>{tr('Quantité à sortir')}<input ref={quantityInput} required type="number" min="0.001" max={maximum} step="0.001" disabled={busy} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label></div>
   <button type="button" className="writeoff-all" disabled={busy||row.quantity<=0||row.quantity>1e9} onClick={()=>{setQuantity(String(row.quantity));quantityInput.current?.focus();}}>{tr('Utiliser tout le stock de cet emplacement')}</button>
   <label>{tr('Référence du constat (facultative)')}<input maxLength={120} disabled={busy} value={reference} onChange={e=>setReference(e.target.value)} placeholder={tr('N° de constat, procès-verbal…')}/></label>
   <label>{tr('Observations obligatoires')}<textarea required maxLength={255} rows={3} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)} placeholder={tr('Précisez le constat et les produits concernés…')}/></label>
   <p className="writeoff-help">{tr('La quantité indiquée sera retirée uniquement de cet emplacement. Cette sortie conserve le médicament et son historique ; elle ne correspond pas à une vente ni à une livraison patient.')}</p>
   <footer><button type="button" disabled={busy} className="writeoff-cancel" onClick={onClose}>{tr('Annuler')}</button><button type="submit" disabled={busy||!valid} className="writeoff-confirm">{tr(busy?'Enregistrement…':'Confirmer la sortie de stock')}</button></footer>
  </form>
 </dialog>;
}
