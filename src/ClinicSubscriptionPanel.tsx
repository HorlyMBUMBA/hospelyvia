import { useState } from "react";
import { accessModules } from "../shared/permissions.js";
import { addDays, billingPeriods, subscriptionPlans, type SubscriptionPlanConfig, type SubscriptionInput, type SubscriptionPlan, type SubscriptionEvent } from "../shared/subscriptions.js";
import { AuthApiError, saveClinicSubscription, getClinicSubscriptionHistory, type SuperAdminClinic } from "./authApi";
import { translate, intlLocales, type Language } from "./i18n";
import "./subscriptions.css";

export function ClinicSubscriptionPanel({ clinic, language, onSaved, plans }: { clinic: SuperAdminClinic; plans: SubscriptionPlanConfig[]; language: Language; onSaved: () => Promise<void> }) {
  const tr = (text: string) => translate(language, text);
  const allowedModules = (plan: SubscriptionPlan) => plans.find(config => config.id === plan)?.modules ?? [];
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState<SubscriptionInput>(() => clinic.subscription ?? { plan: "trial", startsOn: today, endsOn: addDays(today, 29), status: "active", modules: allowedModules("trial") });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<SubscriptionEvent[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const dateLabel = (value: string) => new Intl.DateTimeFormat(intlLocales[language], { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z"));
  const stateLabels = { active: "Actif", scheduled: "À venir", expired: "Expiré", suspended: "Suspendu" };
  async function loadHistory() {
    setHistoryLoading(true);
    try { setHistory(await getClinicSubscriptionHistory(clinic.id)); }
    catch { setNotice(tr("Impossible de charger l’historique.")); }
    finally { setHistoryLoading(false); }
  }
  function changePlan(plan: SubscriptionPlan) {
    setInput(current => ({ ...current, plan, modules: allowedModules(plan), endsOn: plan === "trial" ? addDays(current.startsOn, 29) : current.endsOn }));
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      await saveClinicSubscription(clinic.id, input);
      setNotice(tr("Abonnement enregistré."));
      await onSaved();
      if (history !== null) await loadHistory();
    } catch (error) {
      setNotice(tr(error instanceof AuthApiError && error.code === "invalid_subscription" ? "Vérifiez les dates et les modules. L’évaluation doit durer exactement 30 jours." : "Impossible d’enregistrer l’abonnement. Réessayez."));
    } finally { setBusy(false); }
  }
  return <section className="subscription-panel" aria-label={`${tr("Abonnement")} — ${clinic.name}`}>
    <div className="subscription-summary">
      <div><strong>{tr(subscriptionPlans.find(plan => plan.id === clinic.subscription?.plan)?.label ?? "Aucun abonnement")}</strong>
        <span className={`subscription-badge ${clinic.subscription?.state ?? "missing"}`}>{tr(clinic.subscription ? stateLabels[clinic.subscription.state] : "À configurer")}</span>
        {clinic.subscription && <small>{dateLabel(clinic.subscription.startsOn)} → {dateLabel(clinic.subscription.endsOn)} · {clinic.subscription.modules.length} {tr("modules")} · {clinic.subscription.priceUsd === null || clinic.subscription.priceUsd === undefined ? tr("Tarif à configurer") : `${clinic.subscription.priceUsd} USD ${tr(billingPeriods.find(period => period.id === clinic.subscription?.billingPeriod)?.label ?? "pour la période d’abonnement")}`}</small>}
      </div>
      <button type="button" className="cancel-button" aria-expanded={open} disabled={!plans.length} onClick={() => { if (!open) { setInput(clinic.subscription ?? { plan: "trial", startsOn: today, endsOn: addDays(today, 29), status: "active", modules: allowedModules("trial") }); setNotice(""); } setOpen(!open); }}>{tr(open ? "Fermer" : "Gérer l’abonnement")}</button>
    </div>
    {open && <form className="subscription-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>{tr("Offre et période")}</legend>
        <div className="subscription-fields">
          <label>{tr("Offre")}<select value={input.plan} onChange={event => changePlan(event.target.value as SubscriptionPlan)}>{subscriptionPlans.map(plan => <option key={plan.id} value={plan.id}>{tr(plan.label)}</option>)}</select></label>
          <label>{tr("Date de début")}<input type="date" required min="1000-01-01" max="9999-12-02" value={input.startsOn} onChange={event => { const startsOn = event.target.value; setInput(current => ({ ...current, startsOn, endsOn: current.plan === "trial" && startsOn ? addDays(startsOn, 29) : current.endsOn })); }} /></label>
          <label>{tr("Date de fin incluse")}<input type="date" required min={input.startsOn} max="9999-12-31" readOnly={input.plan === "trial"} value={input.endsOn} onChange={event => setInput(current => ({ ...current, endsOn: event.target.value }))} /></label>
          <label>{tr("Statut")}<select value={input.status} onChange={event => setInput(current => ({ ...current, status: event.target.value as SubscriptionInput["status"] }))}><option value="active">{tr("Actif")}</option><option value="suspended">{tr("Suspendu")}</option></select></label>
        </div>
        <p>{tr("Tarif de l’offre")} : {plans.find(plan => plan.id === input.plan)?.priceUsd ?? tr("À configurer")} {plans.find(plan => plan.id === input.plan)?.priceUsd !== null && "USD"} · {tr(billingPeriods.find(period => period.id === plans.find(plan => plan.id === input.plan)?.billingPeriod)?.label ?? "pour la période d’abonnement")}. {tr("Pour renouveler, modifiez la période puis enregistrez.")}</p>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>{tr("Modules autorisés")}</legend>
        <div className="subscription-modules">{accessModules.map(module => {
          const available = allowedModules(input.plan).includes(module.id);
          return <label key={module.id} className={!available ? "unavailable" : ""}><input type="checkbox" checked={input.modules.includes(module.id)} disabled={!available || input.plan === "trial" || module.id === "dashboard"} onChange={event => setInput(current => ({ ...current, modules: event.target.checked ? [...current.modules, module.id] : current.modules.filter(id => id !== module.id) }))} />{tr(module.label)}{!available && <small>{tr("Hors offre")}</small>}</label>;
        })}</div>
      </fieldset>
      <label className="subscription-note">{tr("Motif du changement (facultatif)")}<textarea maxLength={500} rows={2} value={input.note ?? ""} disabled={busy} onChange={event => setInput(current => ({ ...current, note: event.target.value }))} /></label>
      <div className="subscription-actions"><button className="admin-approve" type="submit" disabled={busy}>{tr(busy ? "Enregistrement…" : "Enregistrer l’abonnement")}</button><button className="cancel-button" type="button" disabled={historyLoading || busy} onClick={() => void loadHistory()}>{tr(historyLoading ? "Chargement…" : "Historique")}</button></div>
      {notice && <p role="status" className="subscription-notice">{notice}</p>}
      {history !== null && <div className="subscription-history"><h3>{tr("Dernières modifications")}</h3>{!history.length && <p>{tr("Aucune modification enregistrée.")}</p>}{history.map(event => <article key={event.id}><strong>{tr(subscriptionPlans.find(plan => plan.id === event.plan)!.label)} · {tr(event.status === "active" ? "Actif" : "Suspendu")}</strong><span>{dateLabel(event.startsOn)} → {dateLabel(event.endsOn)} · {event.modules.length} {tr("modules")}</span><small>{new Intl.DateTimeFormat(intlLocales[language], { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.updatedAt))} · {event.updatedBy}</small>{event.note && <p>{event.note}</p>}</article>)}</div>}
    </form>}
  </section>;
}
