import {ContactInbox} from './ContactInbox';
import { SupportPanel } from "./SupportPanel";
import { AdminClinicEdit } from "./AdminClinicEdit";
import { AdminClinicCreate } from "./AdminClinicCreate";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ClinicSubscriptionPanel } from "./ClinicSubscriptionPanel";
import { SubscriptionPlanCatalog } from "./SubscriptionPlanCatalog";
import { billingPeriods, subscriptionPlans, addDays, type SubscriptionPlanConfig } from "../shared/subscriptions.js";
import { intlLocales, translate, type Language } from "./i18n";
import type { SuperAdminClinic } from "./authApi";
import "./super-admin.css";



type AdminSection = "messages" | "support" | "create" | "dashboard" | "clinics" | "validations" | "subscriptions" | "offers";
const menu = [
  {id:"messages",label:"Messages publics",icon:"mail",description:"Recevez les contacts du site public et répondez par e-mail au nom d’Hospelyvia."},
  { id: "support", label: "Support", icon: "medical", description: "Répondez aux demandes des cliniques et suivez leur résolution." },
  { id: "dashboard", label: "Tableau de bord", icon: "grid", description: "Une vue claire de votre plateforme et des actions à suivre." },
  { id: "clinics", label: "Cliniques", icon: "building", description: "Recherchez un établissement et gérez son accès en quelques clics." },
  { id: "validations", label: "Validations", icon: "check", description: "Examinez les nouvelles demandes d’ouverture d’espace." },
  { id: "subscriptions", label: "Abonnements", icon: "calendar", description: "Suivez les échéances, renouvelez les périodes et gérez les modules." },
  { id: "offers", label: "Offres et tarifs", icon: "layers", description: "Configurez les modules et les tarifs USD de vos trois offres." },
] as const;
function AdminIcon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
    building: <><path d="M4 21V5l8-3 8 3v16M2 21h20M9 21v-5h6v5M8 7h1m6 0h1M8 11h1m6 0h1" /></>,
    check: <><path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8M9 12l4 4L22 5" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2" /></>,
    layers: <><path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5" /></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></>,
    search: <><circle cx="10.5" cy="10.5" r="7" /><path d="m16 16 5 5" /></>,
    logout: <><path d="M10 4H4v16h6m5-13 5 5-5 5M9 12h11" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z" /></>,
    shield: <><path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z" /><path d="m8 12 3 3 5-6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    medical: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.grid}</svg>;
}

type Props = {
  language: Language; languageControl: ReactNode; adminEmail: string;
  clinics: SuperAdminClinic[]; allClinics: SuperAdminClinic[]; plans: SubscriptionPlanConfig[];
  searchQuery: string; searching: boolean; onSearch: (value: string) => void;
  notice: string; updatingId: number | null;
  onChangeStatus: (clinic: SuperAdminClinic, status: "active" | "suspended") => Promise<void>;
  onRefresh: () => Promise<void>; onPlansSaved: () => Promise<void>;
  onExit: () => void; onSignOut: () => Promise<void>;
};
export function SuperAdminWorkspace(props: Props) {
  const { language, languageControl, adminEmail, clinics, allClinics, plans, searchQuery, searching, onSearch, notice, updatingId, onChangeStatus, onRefresh, onPlansSaved, onExit, onSignOut } = props;
  const tr = (value: string) => translate(language, value);
  const [editingClinicId, setEditingClinicId] = useState<number | null>(null);
  const [section, setSection] = useState<AdminSection>("dashboard");
  const [clinicStatus, setClinicStatus] = useState("all");
  const [subscriptionFilter, setSubscriptionFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [creationNotice, setCreationNotice] = useState("");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const heading = useRef<HTMLHeadingElement>(null);
  const current = section === "create" ? { label: "Ajouter une clinique", description: "Créez un établissement, son compte administrateur et son abonnement." } : menu.find(item => item.id === section)!;
  const pending = allClinics.filter(clinic => clinic.status === "pending");
  const expired = allClinics.filter(clinic => clinic.subscription?.state === "expired");
  const dueSoon = allClinics.filter(clinic => clinic.subscription?.state === "active" && clinic.subscription.endsOn >= today && clinic.subscription.endsOn <= addDays(today, 7));
  const active = allClinics.filter(clinic => clinic.status === "active");
  const recent = [...allClinics].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  const selectedSource = searchQuery.trim() ? clinics : allClinics;
  const visible = selectedSource.filter(clinic => section === "validations" ? clinic.status === "pending" : section === "subscriptions" ? subscriptionFilter === "all" || (subscriptionFilter === "missing" ? !clinic.subscription : subscriptionFilter === "due" ? dueSoon.some(item => item.id === clinic.id) : clinic.subscription?.state === subscriptionFilter) : clinicStatus === "all" || clinic.status === clinicStatus);
  useEffect(() => { heading.current?.focus(); }, [section]);
  function navigate(next: AdminSection, filter = "all") {
    setEditingClinicId(null); setCreationNotice(""); setSection(next); setClinicStatus("all"); setSubscriptionFilter(filter); onSearch("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function manage(clinic: SuperAdminClinic) { setSection("clinics"); setClinicStatus("all"); onSearch(String(clinic.id)); window.scrollTo({ top: 0, behavior: "instant" }); }
  async function refresh() { setRefreshing(true); setRefreshError(""); try { await onRefresh(); } catch { setRefreshError(tr("Impossible d’actualiser les données. Réessayez.")); } finally { setRefreshing(false); } }
  const formatDate = (date: string) => new Intl.DateTimeFormat(intlLocales[language], { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date.slice(0, 10) + "T00:00:00Z"));
  const workspaceRef=useRef<HTMLElement>(null);
  const mobileMenuRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    const menu=mobileMenuRef.current,workspace=workspaceRef.current;
    if(!menu||!workspace)return;
    const measure=()=>workspace.style.setProperty('--sa-mobile-menu-height',Math.ceil(menu.getBoundingClientRect().height)+'px');
    measure();const observer=new ResizeObserver(measure);observer.observe(menu);
    return()=>observer.disconnect();
  },[]);
  return <main ref={workspaceRef} className="sa-workspace" lang={language}>
    <a href="#sa-content" className="sa-skip">{tr("Aller au contenu")}</a>
    <aside ref={mobileMenuRef} className="sa-floating-sidebar">
      <button className="sa-brand" onClick={() => navigate("dashboard")} aria-label={tr("Hospelyvia — Tableau de bord")}><span className="sa-brand-symbol"><AdminIcon name="medical" size={21} /></span><span>Hospe<span>lyvia</span><small>{tr("SUPER ADMINISTRATION")}</small></span></button>
      <div className="sa-menu-caption">{tr("PILOTAGE DE LA PLATEFORME")}</div>
      <button className="sa-sidebar-create" onClick={() => navigate("create")}><span aria-hidden="true">＋</span>{tr("Ajouter une clinique")}</button>
      <nav className="sa-navigation" aria-label={tr("Menu super administrateur")}>{menu.map(item => <button key={item.id} className={section === item.id ? "active" : ""} aria-current={section === item.id ? "page" : undefined} onClick={() => navigate(item.id)} title={tr(item.label)}><AdminIcon name={item.icon} /><span>{tr(item.label)}</span>{item.id === "validations" && pending.length > 0 && <b>{pending.length}</b>}</button>)}</nav>
      <div className="sa-sidebar-bottom"><div className="sa-access-note"><AdminIcon name="shield" size={19} /><span>{tr("Un espace pour tout piloter")}<small>{tr("Accès super administrateur")}</small></span></div><button onClick={onExit}><AdminIcon name="globe" size={17} />{tr("Voir le site public")}</button><button onClick={() => void onSignOut()}><AdminIcon name="logout" size={17} />{tr("Se déconnecter")}</button></div>
    </aside>
    <div className="sa-main">
      <header className="sa-topbar"><div className="sa-breadcrumb">{tr("Administration")}<span>/</span><strong>{tr(current.label)}</strong></div><div className="sa-topbar-actions">{languageControl}<div className="sa-account"><span>{adminEmail.slice(0, 2).toUpperCase()}</span><div><strong>{tr("Super administrateur")}</strong><small>{adminEmail}</small></div></div><button className="sa-mobile-logout" aria-label={tr("Voir le site public")} onClick={onExit}><AdminIcon name="globe" /></button><button className="sa-mobile-logout" aria-label={tr("Se déconnecter")} onClick={() => void onSignOut()}><AdminIcon name="logout" /></button></div></header>
      <section className="sa-content" id="sa-content">
        <div className="sa-page-heading"><div><span className="sa-eyebrow">{tr("VOTRE ESPACE DE PILOTAGE")}</span><h1 ref={heading} tabIndex={-1}>{tr(current.label)}</h1><p>{tr(current.description)}</p></div><div className="sa-heading-actions">{section !== "create" && <button className="sa-add-clinic" onClick={() => navigate("create")} disabled={!plans.length}><span aria-hidden="true">＋</span>{tr("Ajouter une clinique")}</button>}<button className="sa-secondary" aria-label={tr(refreshing ? "Actualisation…" : "Actualiser")} onClick={() => void refresh()} disabled={refreshing}><AdminIcon name="refresh" size={16} /><span>{tr(refreshing ? "Actualisation…" : "Actualiser")}</span></button></div></div>
        {(notice || refreshError || creationNotice) && <div className="sa-notice" role="status">{refreshError || creationNotice || notice}</div>}
        {section === "messages" ? <ContactInbox/> : section === "support" ? <SupportPanel admin/> : section === "create" ? <AdminClinicCreate plans={plans} language={language} onCancel={() => navigate("clinics")} onCreated={async id => {
          setCreationNotice(tr("Clinique créée avec succès.") + " #" + id);
          try { await onRefresh(); } catch { setRefreshError(tr("La clinique est créée. Actualisez la liste pour la retrouver.")); }
          setSection("clinics"); setClinicStatus("all"); onSearch(String(id)); window.scrollTo({ top: 0, behavior: "instant" });
        }} /> : section === "dashboard" ? <>
          <div className="sa-welcome"><div><span>{tr("BIENVENUE DANS VOTRE ESPACE")}</span><h2>{tr("Votre plateforme, en un regard.")}</h2><p>{tr("Accompagnez vos cliniques, suivez leurs abonnements et faites évoluer vos offres.")}</p><button onClick={() => navigate("clinics")}>{tr("Gérer les cliniques")}<AdminIcon name="arrow" size={17} /></button></div><div className="sa-welcome-mark"><AdminIcon name="shield" size={62} /><span>Hospelyvia<small>{tr("Super administration")}</small></span></div></div>
          <div className="sa-metrics">
            {[{ label: "Cliniques actives", value: active.length, icon: "building", tone: "green", next: "clinics" }, { label: "Demandes à valider", value: pending.length, icon: "check", tone: "amber", next: "validations" }, { label: "Abonnements expirés", value: expired.length, icon: "calendar", tone: "rose", next: "subscriptions", filter: "expired" }, { label: "Échéances sous 7 jours", value: dueSoon.length, icon: "clock", tone: "blue", next: "subscriptions", filter: "due" }].map(item => <button key={item.label} className={`sa-metric ${item.tone}`} onClick={() => { navigate(item.next as AdminSection, item.filter); if (item.next === "clinics") setClinicStatus("active"); }}><span className="sa-metric-label">{tr(item.label)}<AdminIcon name={item.icon} size={18} /></span><strong>{item.value.toString().padStart(2, "0")}</strong><span className="sa-metric-link">{tr("Consulter")}<AdminIcon name="arrow" size={14} /></span></button>)}
          </div>
          <div className="sa-overview-grid"><section className="sa-card"><div className="sa-card-heading"><div><h2>{tr("Vos actions prioritaires")}</h2><p>{tr("Les points qui méritent votre attention.")}</p></div><span className="sa-count">{pending.length + expired.length + dueSoon.length}</span></div>{[{ title: "Valider les demandes", text: "Accepter ou suspendre les nouveaux établissements.", count: pending.length, icon: "check", next: "validations" }, { title: "Renouveler les abonnements", text: "Rétablir l’accès des cliniques arrivées à échéance.", count: expired.length, icon: "calendar", next: "subscriptions", filter: "expired" }, { title: "Anticiper les échéances", text: "Préparer les renouvellements des 7 prochains jours.", count: dueSoon.length, icon: "clock", next: "subscriptions", filter: "due" }].map(item => <button className="sa-task" key={item.title} onClick={() => navigate(item.next as AdminSection, item.filter)}><span className="sa-task-icon"><AdminIcon name={item.icon} /></span><span><strong>{tr(item.title)}</strong><small>{tr(item.text)}</small></span><b>{item.count}</b><AdminIcon name="arrow" size={17} /></button>)}</section>
          <section className="sa-card"><div className="sa-card-heading"><div><h2>{tr("Vos offres d’abonnement")}</h2><p>{tr("Modules et tarifs toujours à portée de main.")}</p></div><AdminIcon name="layers" /></div><div className="sa-plan-list">{plans.map(plan => <button key={plan.id} onClick={() => navigate("offers")}><span><strong>{tr(subscriptionPlans.find(item => item.id === plan.id)!.label)}</strong><small>{plan.modules.length} {tr("modules")}</small></span><span className="sa-plan-price">{plan.priceUsd === null ? tr("À configurer") : `${plan.priceUsd} USD`}<small>{plan.id === "trial" ? tr("30 jours gratuits") : tr(billingPeriods.find(item => item.id === plan.billingPeriod)!.label)}</small></span></button>)}</div></section></div>
          <section className="sa-card sa-recent"><div className="sa-card-heading"><div><h2>{tr("Dernières cliniques inscrites")}</h2><p>{tr("Retrouvez rapidement vos établissements.")}</p></div><button className="sa-text-button" onClick={() => navigate("clinics")}>{tr("Voir toutes les cliniques")}<AdminIcon name="arrow" size={15} /></button></div>{recent.length ? recent.map(clinic => <button key={clinic.id} className="sa-recent-row" onClick={() => manage(clinic)}><span className="sa-clinic-avatar">{clinic.name.slice(0, 2).toUpperCase()}</span><span><strong>{clinic.name}</strong><small>#{clinic.id} · {formatDate(clinic.createdAt)}</small></span><span className={`admin-status status-${clinic.status}`}>{tr(clinic.status === "pending" ? "En attente" : clinic.status === "active" ? "Validé" : "Suspendu")}</span><AdminIcon name="arrow" size={16} /></button>) : <div className="sa-empty">{tr("Vos cliniques apparaîtront ici après leur inscription.")}</div>}</section>
        </> : section === "offers" ? <SubscriptionPlanCatalog plans={plans} language={language} onSaved={onPlansSaved} defaultExpanded /> : <>
          <div className="sa-list-toolbar"><label className="sa-search"><AdminIcon name="search" /><input type="search" maxLength={160} aria-label={tr("Rechercher une clinique")} placeholder={tr("Nom, identifiant ou e-mail administrateur")} value={searchQuery} onChange={event => onSearch(event.target.value)} /></label>{section === "clinics" && <select aria-label={tr("Statut de la clinique")} value={clinicStatus} onChange={event => setClinicStatus(event.target.value)}><option value="all">{tr("Tous les statuts")}</option><option value="active">{tr("Validés")}</option><option value="pending">{tr("En attente")}</option><option value="suspended">{tr("Suspendus")}</option></select>}{section === "subscriptions" && <select aria-label={tr("Statut de l’abonnement")} value={subscriptionFilter} onChange={event => setSubscriptionFilter(event.target.value)}>{[{ id: "all", label: "Tous les abonnements" }, { id: "active", label: "Actifs" }, { id: "expired", label: "Expirés" }, { id: "due", label: "Échéance sous 7 jours" }, { id: "scheduled", label: "À venir" }, { id: "suspended", label: "Suspendus" }, { id: "missing", label: "Sans abonnement" }].map(filter => <option key={filter.id} value={filter.id}>{tr(filter.label)}</option>)}</select>}{searchQuery && <button className="sa-secondary" onClick={() => onSearch("")}>{tr("Effacer")}</button>}</div>
          <p className="sa-result-count" role="status">{searching ? tr("Recherche en cours…") : `${visible.length} ${tr("clinique(s) trouvée(s)")}`}</p>
          <div className="admin-clinic-list sa-clinic-list" aria-busy={searching}>{searching ? <div className="sa-empty">{tr("Recherche en cours…")}</div> : !visible.length ? <div className="sa-empty"><AdminIcon name={section === "validations" ? "check" : "search"} size={30} /><h2>{tr(section === "validations" && !searchQuery ? "Aucune demande en attente" : "Aucune clinique trouvée")}</h2><p>{tr(section === "validations" && !searchQuery ? "Toutes les demandes ont été traitées." : "Essayez un autre nom ou modifiez les filtres.")}</p><button className="sa-text-button" onClick={() => navigate("clinics")}>{tr("Voir toutes les cliniques")}<AdminIcon name="arrow" size={15} /></button></div> : visible.map(clinic => <article className="admin-clinic-card" key={clinic.id}>
            <div className="admin-clinic-info"><span className={`admin-status status-${clinic.status}`}>{tr(clinic.status === "pending" ? "En attente" : clinic.status === "active" ? "Validé" : "Suspendu")}</span><h2>{clinic.name} <small>#{clinic.id}</small></h2><p>{clinic.adminName || "—"} · {clinic.adminEmail || "—"}</p>{clinic.requestedPlan&&<p><strong>{tr("Offre demandée")} : {tr(subscriptionPlans.find(p=>p.id===clinic.requestedPlan)?.label??clinic.requestedPlan)}</strong>{clinic.requestedPlan==="trial"?<small> · {tr(clinic.emailConfirmed?"Adresse confirmée":"Confirmation e-mail attendue")}</small>:clinic.status==="pending"?<small> · {tr("Configurez l’abonnement ci-dessous, puis validez l’espace.")}</small>:null}</p>}<small>{tr("Demande reçue")} : {formatDate(clinic.createdAt)}</small>{clinic.reviewedAt && <small>{tr("Dernière décision")} : {clinic.reviewedBy} · {formatDate(clinic.reviewedAt)}</small>}</div>
            <div className="admin-clinic-actions"><button type="button" aria-expanded={editingClinicId === clinic.id} onClick={() => setEditingClinicId(editingClinicId === clinic.id ? null : clinic.id)}>{tr(editingClinicId === clinic.id ? "Fermer la modification" : "Modifier les informations")}</button>{clinic.status !== "active" && <button className="admin-approve" disabled={updatingId === clinic.id} onClick={() => void onChangeStatus(clinic, "active")}>{tr("Valider l’espace")}</button>}{clinic.status !== "suspended" && <button className="admin-suspend" disabled={updatingId === clinic.id} onClick={() => void onChangeStatus(clinic, "suspended")}>{tr("Suspendre")}</button>}</div>
            {editingClinicId === clinic.id && <AdminClinicEdit key={clinic.id} clinicId={clinic.id} language={language} onCancel={() => setEditingClinicId(null)} onSaved={async id => {
              setCreationNotice(tr("Informations de la clinique mises à jour.") + " #" + id); setEditingClinicId(null);
              try { await onRefresh(); } catch { setRefreshError(tr("Les modifications sont enregistrées. Actualisez la liste pour les afficher.")); }
              onSearch(String(id));
            }} />}
            <ClinicSubscriptionPanel plans={plans} clinic={clinic} language={language} onSaved={onRefresh} />
          </article>)}</div>
        </>}
      </section>
    </div>
  </main>;
}
