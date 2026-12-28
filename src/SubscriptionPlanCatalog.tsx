import { useState } from "react";
import { accessModules } from "../shared/permissions.js";
import { billingPeriods, subscriptionPlans, type SubscriptionPlanConfig, type PlanConfigInput } from "../shared/subscriptions.js";
import { AuthApiError, saveSubscriptionPlan } from "./authApi";
import { translate, type Language } from "./i18n";
import "./subscriptions.css";

export function SubscriptionPlanCatalog({ plans, language, onSaved, defaultExpanded = false }: { defaultExpanded?: boolean; plans: SubscriptionPlanConfig[]; language: Language; onSaved: () => Promise<void> }) {
  const tr = (text: string) => translate(language, text);
  const [expanded, setExpanded] = useState(defaultExpanded);
  return <section className="plan-catalog">
    <div className="plan-catalog-heading"><div><h2>{tr("Offres, modules et tarifs USD")}</h2><p>{tr("Configurez les trois offres et les modules disponibles pour leurs cliniques.")}</p></div><button className="cancel-button" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{tr(expanded ? "Fermer la configuration" : "Configurer les offres")}</button></div>
    {!plans.length && <p role="status">{tr("Chargement des offres…")}</p>}
    <div className="plan-overview">{plans.map(plan => <article key={plan.id}><strong>{tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}</strong><span>{plan.priceUsd === null ? tr("Tarif à configurer") : `${plan.priceUsd} USD`}</span><small>{tr(billingPeriods.find(period => period.id === plan.billingPeriod)!.label)} · {plan.modules.length} {tr("modules")}</small></article>)}</div>
    {expanded && <><p className="plan-scope-note">{tr("Les modifications s’appliquent aux cliniques de l’offre. Les restrictions propres à une clinique sont conservées. L’évaluation dure toujours 30 jours.")}</p><div className="plan-editors">{plans.map(plan => <PlanEditor key={`${plan.id}:${plan.version}`} plan={plan} language={language} onSaved={onSaved} />)}</div></>}
  </section>;
}
function PlanEditor({ plan, language, onSaved }: { plan: SubscriptionPlanConfig; language: Language; onSaved: () => Promise<void> }) {
  const tr = (text: string) => translate(language, text);
  const [input, setInput] = useState<PlanConfigInput>(() => ({ modules: plan.modules, priceUsd: plan.priceUsd, billingPeriod: plan.billingPeriod, version: plan.version }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    try { await saveSubscriptionPlan(plan.id, input); await onSaved(); setNotice(tr("Offre enregistrée.")); }
    catch (error) { setNotice(tr(error instanceof AuthApiError && error.code === "plan_config_changed" ? "Cette offre a été modifiée ailleurs. Actualisez avant de réessayer." : "Impossible d’enregistrer l’offre. Vérifiez le tarif et les modules.")); }
    finally { setBusy(false); }
  }
  return <form className="plan-editor" aria-label={`${tr("Offre")} ${tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}`} onSubmit={save}>
    <h3>{tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}</h3>
    <fieldset disabled={busy}>
      <legend>{tr("Tarification en dollars américains")}</legend>
      <label>{tr("Montant USD")}<input type="number" min="0" max="999999.99" step="0.01" readOnly={plan.id === "trial"} placeholder={tr("À configurer")} value={input.priceUsd ?? ""} onChange={event => setInput(current => ({ ...current, priceUsd: event.target.value === "" ? null : event.target.value }))} /></label>
      <label>{tr("Période tarifaire")}<select disabled={plan.id === "trial"} value={input.billingPeriod} onChange={event => setInput(current => ({ ...current, billingPeriod: event.target.value as PlanConfigInput["billingPeriod"] }))}>{billingPeriods.map(period => <option key={period.id} value={period.id}>{tr(period.label)}</option>)}</select></label>
      <p>{tr(plan.id === "trial" ? "L’évaluation est gratuite pendant 30 jours." : "Saisissez 0 pour une offre gratuite, ou laissez le montant vide pour le configurer plus tard.")}</p>
    </fieldset>
    <fieldset disabled={busy}><legend>{tr("Modules de l’offre")}</legend><div className="plan-module-list">{accessModules.map(module => <label key={module.id}><input type="checkbox" checked={input.modules.includes(module.id)} disabled={module.id === "dashboard"} onChange={event => setInput(current => ({ ...current, modules: event.target.checked ? [...current.modules, module.id] : current.modules.filter(id => id !== module.id) }))} />{tr(module.label)}</label>)}</div></fieldset>
    <button type="submit" className="admin-approve" disabled={busy}>{tr(busy ? "Enregistrement…" : "Enregistrer l’offre")}</button>
    {notice && <p role="status">{notice}</p>}
  </form>;
}
