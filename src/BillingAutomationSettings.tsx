import { useEffect, useState } from "react";
import { getBillingSettings, saveBillingCurrency, type BillingSettings } from "./authApi";
import { translate, type Language } from "./i18n";
export function BillingAutomationSettings({language}:{language:Language}){
  const tr=(s:string)=>translate(language,s);
  const [settings,setSettings]=useState<BillingSettings|null>(null),[currency,setCurrency]=useState<"CDF"|"USD">("CDF");
  const [product,setProduct]=useState("");const [busy,setBusy]=useState(false);const [notice,setNotice]=useState("");
  useEffect(()=>{let active=true;getBillingSettings().then(data=>{if(active){setSettings(data);setCurrency(data.currency);}}).catch(()=>{if(active)setNotice("Impossible de charger les paramètres de facturation.");});return()=>{active=false;};},[]);
  const selected=settings?.medicineCatalog.find(item=>String(item.id)===product);
  const calculatedPrice=selected?.unitPrice??null;
  const number=(value:number|null|undefined)=>value===null||value===undefined?"—":value.toLocaleString("fr-FR",{maximumFractionDigits:8});
  return <section className="panel billing-form">
    <header className="billing-section-heading"><span className="billing-eyebrow">{tr("FACTURATION AUTOMATIQUE")}</span><h2>{tr("Médicaments et devise")}</h2><p>{tr("Le prix unitaire est calculé lors de la livraison : prix d’achat × marge de détail × taux de change. Seuls les produits livrés et substitués sont facturés.")}</p></header>
    <div className="billing-medicine-formula"><code>tproduit.pua × tproduit.marge_det × tdevise_taux.taux</code><small>{tr("Montant de la ligne = prix unitaire calculé × quantité effectivement livrée.")}</small></div>
    <label>{tr("Vérifier le calcul d’un médicament")}<select disabled={!settings} value={product} onChange={event=>setProduct(event.target.value)}><option value="">{tr("Choisir un médicament")}</option>{settings?.medicineCatalog.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {selected&&<div className="billing-medicine-calculation"><dl><div><dt>{tr("Prix d’achat (pua)")}</dt><dd>{number(selected.purchasePrice)}</dd></div><div><dt>{tr("Marge de détail")}</dt><dd>× {number(selected.retailMargin)}</dd></div><div><dt>{tr("Taux applicable")}</dt><dd>× {number(selected.exchangeRate)}</dd>{selected.rateDate&&<small>{selected.rateDate.split("-").reverse().join("/")}</small>}</div></dl><div className="billing-medicine-price"><span>{tr("Prix unitaire calculé")}</span><strong>{calculatedPrice===null?tr("Prix indisponible"):`${calculatedPrice.toLocaleString("fr-FR",{minimumFractionDigits:2,maximumFractionDigits:2})} ${settings?.currency}`}</strong></div>{calculatedPrice===null&&<p className="billing-help billing-warning">{tr("Vérifiez le prix d’achat, la marge de détail et la présence d’un taux valide. Le médicament livré restera en attente de tarification tant que le calcul est impossible.")}</p>}</div>}
    <p className="billing-help">{tr("En cas de substitution, le calcul utilise le produit réellement livré. Le taux retenu est le plus récent dont la date est antérieure ou égale à celle de la livraison. Le prix unitaire est arrondi à deux décimales, puis multiplié par la quantité livrée.")}</p>
    <p className="billing-help">{tr("Les valeurs utilisées sont conservées avec la livraison. Les anciens tarifs manuels DRUG ne sont plus utilisés pour les nouvelles livraisons ; les montants déjà facturés sont conservés.")}</p>
    <form className="billing-fields billing-currency-form" onSubmit={event=>{event.preventDefault();setBusy(true);setNotice("");void saveBillingCurrency(currency).then(()=>{setSettings(current=>current?{...current,currency}:current);setNotice("La devise des nouvelles factures a été enregistrée.");}).catch(()=>setNotice("Impossible d’enregistrer la devise.")).finally(()=>setBusy(false));}}><label>{tr("Devise des nouvelles factures")}<select value={currency} disabled={!settings} onChange={event=>setCurrency(event.target.value as "CDF"|"USD")}><option value="CDF">CDF · Franc congolais (FC)</option><option value="USD">USD · Dollar américain</option></select></label><button className="secondary-button" disabled={busy||!settings}>{tr("Enregistrer la devise")}</button></form>
    <p className="billing-help">{tr("La modification de la devise ne convertit pas les montants. Le taux renseigné doit correspondre à la devise utilisée pour la facturation.")}</p>
    <p className="billing-help">{tr("Pour les soins hospitaliers, configurez NURSING (soin enregistré), HOSPITAL_VITALS (surveillance) et HOSPITAL_DAY ou le tarif de la chambre. Les journées d’entrée et de sortie sont incluses ; un transfert de chambre est pris en compte le lendemain.")}</p>
    {notice&&<p role="status">{tr(notice)}</p>}
  </section>;
}
