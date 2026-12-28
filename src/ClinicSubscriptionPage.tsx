import { useEffect, useState } from "react";
import { accessModules } from "../shared/permissions.js";
import { billingPeriods, subscriptionPlans, subscriptionProgress, type ClinicSubscription } from "../shared/subscriptions.js";
import { getOwnSubscription, type OwnSubscriptionOverview } from "./authApi";
import { intlLocales, translate, type Language } from "./i18n";
import "./subscription-visibility.css";

export function ClinicSubscriptionWarning({ subscription, language, onOpen }: { subscription: ClinicSubscription | null; language: Language; onOpen: () => void }) {
  const tr = (value: string) => translate(language, value);
  const progress = subscriptionProgress(subscription);
  if (!subscription || !progress.renewalSoon) return null;
  return <aside className={`clinic-expiry-banner ${progress.daysRemaining <= 1 ? "urgent" : ""}`} role="alert">
    <span className="clinic-expiry-symbol" aria-hidden="true">!</span><div><strong>{tr(progress.daysRemaining === 0 ? "Votre abonnement expire aujourd’hui" : progress.daysRemaining === 1 ? "Votre abonnement expire demain" : "Votre abonnement arrive à échéance")}</strong><p>{progress.daysRemaining > 1 && <>{progress.daysRemaining} {tr("jours restants")} · </>}{tr("Fin de validité")} : {subscription.endsOn.split("-").reverse().join("/")}. {tr("Contactez le super administrateur pour préparer le renouvellement.")}</p></div><button onClick={onOpen}>{tr("Voir mon abonnement")} →</button>
  </aside>;
}
export function ClinicSubscriptionPage({ language }: { language: Language }) {
  const tr = (value: string) => translate(language, value);
  const [data, setData] = useState<OwnSubscriptionOverview | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true; let fetching = false;
    const load = async () => { if (fetching) return; fetching = true; try { const result = await getOwnSubscription(); if (active) { setData(result); setError(false); } } catch { if (active) setError(true); } finally { fetching = false; } };
    void load(); const focus = () => { void load(); }; const timer = window.setInterval(focus, 60_000); window.addEventListener("focus", focus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", focus); };
  }, [refresh]);
  return <section className="own-subscription-page">
    <div className="own-subscription-heading"><div><span className="public-section-kicker">{tr("VOTRE ESPACE, VOTRE ABONNEMENT")}</span><h1>{tr("Mon abonnement")}</h1><p>{tr("Suivez votre période d’accès, vos modules et vos renouvellements.")}</p></div><button className="secondary-button" onClick={() => setRefresh(current => current + 1)}>{tr("Actualiser")}</button></div>
    {error && <div className="own-subscription-error" role="alert">{tr("Impossible d’actualiser votre abonnement. Réessayez.")}</div>}
    {!data ? !error && <p role="status">{tr("Chargement de l’abonnement…")}</p> : <ClinicSubscriptionDetails data={data} language={language} />}
  </section>;
}

export function ClinicSubscriptionDetails({ data, language }: { data: OwnSubscriptionOverview; language: Language }) {
  const tr = (value: string) => translate(language, value);
  const formatDate = (value: string) => new Intl.DateTimeFormat(intlLocales[language], { dateStyle: "long", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z"));
  return <>
      <div className="own-subscription-summary"><div><span>{tr("Offre actuelle")}</span><h2>{tr(subscriptionPlans.find(plan => plan.id === data.subscription.plan)!.label)}</h2><p>{data.subscription.priceUsd === null || data.subscription.priceUsd === undefined ? tr("Tarif sur demande") : `${data.subscription.priceUsd} USD · ${tr(billingPeriods.find(period => period.id === data.subscription.billingPeriod)?.label ?? "pour la période d’abonnement")}`}</p></div><span className="own-subscription-status">{tr(data.progress.state === "active" ? "Actif" : data.progress.state === "expired" ? "Expiré" : data.progress.state === "scheduled" ? "À venir" : "Suspendu")}</span></div>
      <div className="own-subscription-period"><article><span>{tr("Date de début")}</span><strong>{formatDate(data.subscription.startsOn)}</strong></article><article><span>{tr("Date de fin incluse")}</span><strong>{formatDate(data.subscription.endsOn)}</strong></article><article className={data.progress.renewalSoon ? "ending" : ""}><span>{tr("Temps restant")}</span><strong>{data.progress.daysRemaining === 0 ? tr("Dernier jour") : data.progress.daysRemaining + " " + tr("jours restants")}</strong></article></div>
      <section className="own-subscription-progress"><div><h2>{tr("Progression de la période")}</h2><span>{data.progress.percent}%</span></div><progress aria-label={tr("Progression de l’abonnement")} max={100} value={data.progress.percent} /><p>{data.progress.elapsedDays} / {data.progress.totalDays} {tr("jours écoulés")}. {tr("Le renouvellement se prépare auprès du super administrateur.")}</p></section>
      <section className="own-subscription-modules"><h2>{tr("Vos modules inclus")}</h2><div>{data.subscription.modules.map(id => <span key={id}>✓ {tr(accessModules.find(module => module.id === id)!.label)}</span>)}</div></section>
      <section className="own-subscription-history"><h2>{tr("Historique de votre abonnement")}</h2><p>{tr("Vos dernières périodes et modifications d’abonnement.")}</p>{!data.history.length ? <p>{tr("Aucune modification enregistrée.")}</p> : <ol>{data.history.map(event => <li key={event.id}><span className="own-history-dot" /><div><strong>{tr(subscriptionPlans.find(plan => plan.id === event.plan)!.label)}</strong><span>{formatDate(event.startsOn)} → {formatDate(event.endsOn)}</span><small>{tr(event.status === "active" ? "Actif" : "Suspendu")} · {event.modules.length} {tr("modules")} · {new Intl.DateTimeFormat(intlLocales[language], { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.updatedAt))}</small></div></li>)}</ol>}</section>

  </>;
}
