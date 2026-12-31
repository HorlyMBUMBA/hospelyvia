import { useEffect, useState } from "react";
import { accessModules } from "../shared/permissions.js";
import { billingPeriods, subscriptionPlans, type SubscriptionPlan, type PublicSubscriptionPlan } from "../shared/subscriptions.js";
import { getPublicSubscriptionPlans } from "./authApi";
import { intlLocales, translate, type Language } from "./i18n";
import "./subscription-visibility.css";

export function PublicSubscriptionOffers({ language, onCreate }: { language: Language; onCreate: (plan?:SubscriptionPlan) => void }) {
  const tr = (value: string) => translate(language, value);
  const [plans, setPlans] = useState<PublicSubscriptionPlan[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; let fetching = false;
    const load = async () => {
      if (fetching) return; fetching = true;
      try { const result = await getPublicSubscriptionPlans(); if (active) { setPlans(result); setError(false); } }
      catch { if (active) { setError(true); setPlans(null); } }
      finally { fetching = false; }
    };
    void load(); const focus = () => { void load(); }; const timer = window.setInterval(focus, 60_000);
    window.addEventListener("focus", focus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", focus); };
  }, [retry]);
  return <section className="public-offers" id="offres" aria-labelledby="public-offers-heading">
    <div className="public-offers-heading"><span className="public-section-kicker">{tr("DES OFFRES POUR CHAQUE CLINIQUE")}</span><h2 id="public-offers-heading">{tr("Choisissez les outils qui accompagnent vos soins.")}</h2><p>{tr("Découvrez nos trois offres, leurs modules et leurs tarifs en dollars américains.")}</p></div>
    {error ? <div className="public-offers-error" role="status"><p>{tr("Les offres sont temporairement indisponibles. Réessayez dans quelques instants.")}</p><button onClick={() => { setError(false); setRetry(current => current + 1); }}>{tr("Réessayer")}</button></div> : !plans ? <p className="public-offers-loading" role="status">{tr("Chargement des offres…")}</p> : <div className="public-offer-grid">{plans.map(plan => <article className={`public-offer-card ${plan.id}`} key={plan.id}>
      <span className="public-offer-tag">{tr(plan.id === "trial" ? "30 jours pour découvrir" : plan.id === "standard" ? "Les essentiels au quotidien" : "Pour aller plus loin")}</span>
      <h3>{tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}</h3>
      <div className="public-offer-price">{plan.priceUsd === null ? <strong>{tr("Sur demande")}</strong> : <><strong>{new Intl.NumberFormat(intlLocales[language], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(plan.priceUsd))}</strong><span>USD</span></>}</div>
      <p className="public-offer-period">{tr(plan.id === "trial" ? "Gratuit pendant 30 jours" : plan.priceUsd === null ? "Contactez-nous pour connaître le tarif" : billingPeriods.find(period => period.id === plan.billingPeriod)!.label)}</p>
      <button type="button" className="public-cta public-offer-choose" aria-label={`${tr("Choisir offre")} — ${tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}`} onClick={() => onCreate(plan.id)}>{tr("Choisir offre")} <span aria-hidden="true">→</span></button>
      <div className="public-offer-module-count">{plan.modules.length} {tr("modules inclus")}</div>
      <ul>{plan.modules.slice(0, 6).map(id => <li key={id}><span aria-hidden="true">✓</span>{tr(accessModules.find(module => module.id === id)!.label)}</li>)}</ul>
      {plan.modules.length > 6 && <details><summary>{tr("Voir tous les modules")}</summary><ul>{plan.modules.slice(6).map(id => <li key={id}><span aria-hidden="true">✓</span>{tr(accessModules.find(module => module.id === id)!.label)}</li>)}</ul></details>}
      <small>{tr(plan.id === "trial" ? "Découvrez la plateforme avant de choisir votre offre." : "Les modules activés pour votre clinique dépendent de l’offre souscrite.")}</small>
    </article>)}</div>}
    <div className="public-offers-footer"><p>{tr("Prêt à créer votre espace de soins ?")}</p><button className="public-cta" onClick={() => onCreate()}>{tr("Créer mon espace")} <span aria-hidden="true">→</span></button></div>
  </section>;
}
