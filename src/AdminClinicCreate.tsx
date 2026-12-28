import { useState, useEffect, useRef, type ChangeEvent, type FormEvent } from "react";
import { accessModules } from "../shared/permissions.js";
import { addDays, billingPeriods, subscriptionPlans, type SubscriptionPlanConfig } from "../shared/subscriptions.js";
import { AuthApiError, createClinicAsSuperAdmin, type AdminClinicInput } from "./authApi";
import { translate, type Language } from "./i18n";
import "./admin-clinic-create.css";

export function AdminClinicCreate({ plans, language, onCancel, onCreated }: { plans: SubscriptionPlanConfig[]; language: Language; onCancel: () => void; onCreated: (id: number) => Promise<void> }) {
  const tr = (value: string) => translate(language, value);
  const [step, setStep] = useState(0);
  const formHeading = useRef<HTMLLegendElement>(null);
  useEffect(() => { formHeading.current?.focus(); }, [step]);
  const [input, setInput] = useState<AdminClinicInput>(() => {
    const today = new Date().toISOString().slice(0, 10);
    return { clinicName: "", nationalId: "", rccm: "", taxNumber: "", phone: "", address: "", logoData: null, adminName: "", email: "", password: "", status: "active", subscription: { plan: "trial", startsOn: today, endsOn: addDays(today, 29), status: "active", modules: plans.find(plan => plan.id === "trial")?.modules ?? [] } };
  });
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [readingLogo, setReadingLogo] = useState(false);
  const [notice, setNotice] = useState("");
  const config = plans.find(plan => plan.id === input.subscription.plan);
  function textField(field: "clinicName" | "nationalId" | "rccm" | "taxNumber" | "phone" | "address" | "adminName" | "email" | "password", value: string) { setInput(current => ({ ...current, [field]: value })); }
  async function readLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; setNotice("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1_000_000) { setNotice(tr("Le logo doit être une image PNG, JPEG ou WebP de 1 Mo maximum.")); event.target.value = ""; return; }
    setReadingLogo(true);
    try {
      const logoData = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("logo")); reader.onerror = () => reject(new Error("logo")); reader.readAsDataURL(file); });
      setInput(current => ({ ...current, logoData }));
    } catch { setNotice(tr("Impossible de lire cette image. Choisissez un autre fichier.")); }
    finally { setReadingLogo(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setNotice("");
    if (step === 1 && (input.password.length < 12 || new TextEncoder().encode(input.password).length > 72 || input.password !== confirmation)) { setNotice(tr("Le mot de passe doit contenir au moins 12 caractères, au plus 72 octets, et correspondre à la confirmation.")); return; }
    if (step < 2) { setStep(step + 1); return; }
    if (!config) { setNotice(tr("Les offres ne sont pas chargées. Actualisez la page.")); return; }
    setBusy(true);
    try {
      const result = await createClinicAsSuperAdmin(input);
      setInput(current => ({ ...current, password: "" })); setConfirmation("");
      await onCreated(result.id);
    } catch (error) {
      setNotice(tr(error instanceof AuthApiError && error.code === "email_exists" ? "Cette adresse e-mail est déjà utilisée. Revenez à l’étape Administrateur pour la modifier." : error instanceof AuthApiError && error.code === "invalid_subscription" ? "Les modules de cette offre ont changé. Actualisez la page avant de créer la clinique." : "La création a échoué. Vérifiez les informations et réessayez."));
    } finally { setBusy(false); }
  }
  return <section className="clinic-create">
    <ol className="clinic-create-steps" aria-label={tr("Étapes de création")}>{["Établissement", "Administrateur", "Abonnement et vérification"].map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined} className={index <= step ? "current" : ""}><span>{index + 1}</span><strong>{tr(label)}</strong></li>)}</ol>
    <form onSubmit={submit} autoComplete="off" aria-label={tr("Ajouter une clinique")}>
      <fieldset disabled={busy || readingLogo}>
        {step === 0 ? <><legend ref={formHeading} tabIndex={-1}>{tr("Informations de l’établissement")}</legend><p className="clinic-create-help">{tr("Renseignez l’identité officielle et les coordonnées de la clinique. Les champs marqués * sont obligatoires.")}</p>
          <div className="clinic-create-grid"><label className="wide">{tr("Nom de la clinique")} *<input required maxLength={160} value={input.clinicName} onChange={event => textField("clinicName", event.target.value)} autoFocus /></label>
            <label>{tr("ID NAT")}<input maxLength={80} value={input.nationalId} onChange={event => textField("nationalId", event.target.value)} /></label><label>{tr("RCCM")}<input maxLength={80} value={input.rccm} onChange={event => textField("rccm", event.target.value)} /></label>
            <label>{tr("Numéro d’impôt")}<input maxLength={80} value={input.taxNumber} onChange={event => textField("taxNumber", event.target.value)} /></label><label>{tr("Téléphone de la clinique")}<input type="tel" maxLength={40} value={input.phone} onChange={event => textField("phone", event.target.value)} /></label>
            <label className="wide">{tr("Adresse complète")}<textarea maxLength={255} rows={3} value={input.address} onChange={event => textField("address", event.target.value)} /></label>
            <label className="wide">{tr("Logo de la clinique")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void readLogo(event)} /><small>{tr("PNG, JPEG ou WebP · 1 Mo maximum")}</small></label>
            {input.logoData && <div className="clinic-create-logo"><img src={input.logoData} alt={tr("Aperçu du logo")} /><button type="button" className="sa-text-button" onClick={() => setInput(current => ({ ...current, logoData: null }))}>{tr("Retirer le logo")}</button></div>}
          </div></> : step === 1 ? <><legend ref={formHeading} tabIndex={-1}>{tr("Compte administrateur de la clinique")}</legend><p className="clinic-create-help">{tr("Ce compte sera rattaché uniquement à cette clinique. Il utilisera l’adresse e-mail et le mot de passe définis ici.")}</p><div className="clinic-create-grid">
            <label className="wide">{tr("Nom complet de l’administrateur")} *<input required maxLength={140} value={input.adminName} onChange={event => textField("adminName", event.target.value)} autoComplete="name" autoFocus /></label>
            <label className="wide">{tr("Adresse e-mail de connexion")} *<input required type="email" maxLength={254} value={input.email} onChange={event => textField("email", event.target.value)} autoComplete="off" /></label>
            <label>{tr("Mot de passe")} *<input required type="password" minLength={12} maxLength={72} value={input.password} onChange={event => textField("password", event.target.value)} autoComplete="new-password" /><small>{tr("12 caractères minimum, 72 octets maximum")}</small></label>
            <label>{tr("Confirmer le mot de passe")} *<input required type="password" minLength={12} maxLength={72} value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" /></label>
          </div></> : <><legend ref={formHeading} tabIndex={-1}>{tr("Abonnement initial et vérification")}</legend><p className="clinic-create-help">{tr("Vérifiez le récapitulatif, choisissez l’offre et définissez la période d’accès.")}</p>
            <div className="clinic-create-recap">{input.logoData && <img src={input.logoData} alt="" />}<div><strong>{input.clinicName}</strong><span>{input.address || tr("Adresse non renseignée")}</span><span>{input.phone || tr("Téléphone non renseigné")}</span><small>{tr("Administrateur")} : {input.adminName} · {input.email}</small></div></div>
            <dl className="clinic-create-identifiers">{[{ label: "ID NAT", value: input.nationalId }, { label: "RCCM", value: input.rccm }, { label: "Numéro d’impôt", value: input.taxNumber }].map(item => <div key={item.label}><dt>{tr(item.label)}</dt><dd>{item.value || tr("Non renseigné")}</dd></div>)}</dl>
            <div className="clinic-create-grid"><label>{tr("Statut de la clinique")}<select value={input.status} onChange={event => setInput(current => ({ ...current, status: event.target.value as AdminClinicInput["status"] }))}><option value="active">{tr("Validée — accès selon l’abonnement")}</option><option value="pending">{tr("En attente de validation")}</option></select></label>
              <label>{tr("Offre d’abonnement")}<select value={input.subscription.plan} onChange={event => { const plan = plans.find(item => item.id === event.target.value)!; setInput(current => ({ ...current, subscription: { ...current.subscription, plan: plan.id, modules: plan.modules, endsOn: plan.id === "trial" ? addDays(current.subscription.startsOn, 29) : current.subscription.endsOn } })); }}>{plans.map(plan => <option key={plan.id} value={plan.id}>{tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}</option>)}</select></label>
              <label>{tr("Date de début")} *<input required type="date" min="1000-01-01" max="9999-12-02" value={input.subscription.startsOn} onChange={event => { const startsOn = event.target.value; setInput(current => ({ ...current, subscription: { ...current.subscription, startsOn, endsOn: current.subscription.plan === "trial" && startsOn ? addDays(startsOn, 29) : current.subscription.endsOn } })); }} /></label>
              <label>{tr("Date de fin incluse")} *<input required type="date" min={input.subscription.startsOn} max="9999-12-31" readOnly={input.subscription.plan === "trial"} value={input.subscription.endsOn} onChange={event => setInput(current => ({ ...current, subscription: { ...current.subscription, endsOn: event.target.value } }))} /></label>
            </div><p className="clinic-create-price">{tr("Tarif de l’offre")} : {config?.priceUsd === null ? tr("À configurer") : `${config?.priceUsd ?? "—"} USD`} · {tr(billingPeriods.find(period => period.id === config?.billingPeriod)?.label ?? "pour la période d’abonnement")}{input.subscription.plan === "trial" && ` · ${tr("30 jours gratuits")}`}</p>
            <h3>{tr("Modules activés")}</h3><div className="subscription-modules">{accessModules.map(module => <label key={module.id} className={!config?.modules.includes(module.id) ? "unavailable" : ""}><input type="checkbox" checked={input.subscription.modules.includes(module.id)} disabled={!config?.modules.includes(module.id) || input.subscription.plan === "trial" || module.id === "dashboard"} onChange={event => setInput(current => ({ ...current, subscription: { ...current.subscription, modules: event.target.checked ? [...current.subscription.modules, module.id] : current.subscription.modules.filter(id => id !== module.id) } }))} />{tr(module.label)}</label>)}</div>
            <p className="clinic-create-help">{tr(input.status === "pending" ? "La clinique devra être validée avant de pouvoir se connecter. Les dates de l’abonnement ci-dessus restent applicables." : "La clinique pourra se connecter si son abonnement est actif à la date de connexion.")}</p>
          </>}
      </fieldset>
      {notice && <p className="sa-notice" role="alert">{notice}</p>}
      <div className="clinic-create-actions"><button type="button" className="sa-secondary" disabled={busy || readingLogo} onClick={step === 0 ? onCancel : () => { setNotice(""); setStep(step - 1); }}>{tr(step === 0 ? "Annuler" : "Retour")}</button><span>{step + 1}/3</span><button type="submit" className="clinic-create-submit" disabled={busy || readingLogo || !plans.length}>{tr(busy ? "Création en cours…" : readingLogo ? "Lecture du logo…" : step < 2 ? "Continuer" : "Créer la clinique")}</button></div>
    </form>
  </section>;
}
