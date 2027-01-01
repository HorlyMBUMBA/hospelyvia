import {PublicContact} from './PublicContact';
import {RegistrationSuccessPage,RegistrationConfirmationPage} from "./RegistrationPages";
import {readRegistrationReceipt} from "./authApi";
import type {RegistrationReceipt} from "./authApi";
import type {SubscriptionPlan} from "../shared/subscriptions";
import { featurePath, readPublicFeatureSlug, updatePublicMetadata } from "./publicSeo";
import { publicFeatures, publicFeatureGroups } from "./publicFeatures";
import {appointmentServiceChoices,appointmentServiceKey} from "../shared/appointment-services";
import { SuggestionInput } from "./SuggestionInput";
const PATIENT_CATEGORIES=[["Abonné","Abonnement auprès de l’établissement."],["Assuré","Bénéficie d’une assurance maladie."],["Ayant droit","Couverture d’un affilié principal."],["Conventionné","Convention avec une entreprise ou organisation."],["Exonéré","Dispensé de certains frais médicaux."],["Famille du personnel","Famille d’un agent avec prise en charge spécifique."],["Indigent","Dans l’incapacité de payer ses soins."],["Mutualiste","Affilié à une mutuelle de santé."],["Partenaire","Pris en charge par une organisation partenaire."],["Personnel","Agent bénéficiant de conditions particulières."],["Privé","Paie directement ses soins."],["Subventionné","Soins financés partiellement ou totalement par un organisme."]];
// Keep SDK fingerprint search available for a later release.
const FINGERPRINT_SEARCH_ENABLED = false;
import { SupportPanel } from "./SupportPanel";
import { PublicSubscriptionOffers } from "./PublicSubscriptionOffers";
import { ClinicSubscriptionPage, ClinicSubscriptionWarning } from "./ClinicSubscriptionPage";
import { SuperAdminWorkspace } from "./SuperAdminWorkspace";
import { subscriptionPlans, subscriptionProgress, type ClinicSubscription, type SubscriptionPlanConfig } from "../shared/subscriptions.js";
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import "./App.css";
import "./i18n.css";
import "./workflow.css";
import "./design-system.css";
import "./public-features.css";
import { intlLocales, languageNames, translate, type Language } from "./i18n";
import { hasModuleAccess, type AccessAction, type AccessModuleId } from "../shared/permissions.js";
import { ClinicUsersPage, InvitationAcceptancePage } from "./ClinicUsersPage";
import { captureFingerprintFromReader } from "./fingerprintCapture";
import { formatPatientAge } from "./patientFormatting";
import { AuthApiError, getSubscriptionPlans, createClinicEntity, deleteClinicEntity, deletePatient as deletePatientApi, getAppointmentDoctors, getAppointmentPerformance, getAppointments, getClinicEntities, getCurrentSession, getHospitalizationCount, getNotificationTasks, getPatients, getSuperAdminClinics, getSuperAdminSession, loginClinic, loginSuperAdmin, logoutClinic, logoutSuperAdmin, registerClinic, rescheduleAppointment as rescheduleAppointmentApi, saveAppointment as saveAppointmentApi, savePatient as savePatientApi, searchPatientByFingerprint, setSuperAdminClinicStatus, updateAppointmentStatus as updateAppointmentStatusApi, updateClinicEntity, updateClinicProfile, type AppointmentDoctor, type AppointmentInput, type AppointmentPerformance, type AppointmentRecord, type AppointmentStatus, type AuthSession, type ClinicEntity, type ClinicProfile, type NotificationTask, type PatientInput, type PatientRecord, type PatientRelation, type SuperAdminClinic } from "./authApi";

const MedicineStockWorkspace=lazy(()=>import("./MedicineStockWorkspace").then(module=>({default:module.MedicineStockWorkspace})));
const CompanyFinancialDashboard=lazy(()=>import("./CompanyFinancialDashboard").then(module=>({default:module.CompanyFinancialDashboard})));
const HospitalizationPage = lazy(() => import("./HospitalizationPage").then((module) => ({ default: module.HospitalizationPage })));
const ClinicSettingsPage = lazy(()=>import("./ClinicSettingsPage").then(module=>({default:module.ClinicSettingsPage})));
const HospitalRoomsPage = lazy(() => import("./HospitalizationPage").then((module) => ({ default: module.HospitalRoomsPage })));
const ConsultationPage = lazy(() => import("./ConsultationPage").then((module) => ({ default: module.ConsultationPage })));
const VitalsIntakePage = lazy(() => import("./VitalsIntakePage").then((module) => ({ default: module.VitalsIntakePage })));
const PharmacyDeliveryPage = lazy(() => import("./PharmacyDeliveryPage").then((module) => ({ default: module.PharmacyDeliveryPage })));
const ExamResultsPage = lazy(() => import("./ExamResultsPage").then((module) => ({ default: module.ExamResultsPage })));
const RemainingModulesPage = lazy(() => import("./RemainingModulesPage").then((module) => ({ default: module.RemainingModulesPage })));
const PatientJourneyPanel = lazy(() => import("./PatientJourneyPanel").then((module) => ({ default: module.PatientJourneyPanel })));
const ConsultationReportPage = lazy(() => import("./ConsultationReportPage").then((module) => ({ default: module.ConsultationReportPage })));

class WorkspaceModuleBoundary extends Component<{ children: ReactNode; onBack: () => void; retryLabel: string; backLabel: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Le module du workspace n’a pas pu s’afficher.", error, info); }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; onBack: () => void; retryLabel: string; backLabel: string }>) {
    if (this.state.failed && previous.children !== this.props.children) this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <section className="panel workspace-module-error" role="alert"><strong>{this.props.retryLabel}</strong><div><button type="button" className="secondary-button" onClick={() => window.location.reload()}>{translate(document.documentElement.lang as Language, "Réessayer")}</button><button type="button" className="primary-button" onClick={this.props.onBack}>{this.props.backLabel}</button></div></section>;
    return this.props.children;
  }
}

type WorkflowModuleId = Exclude<AccessModuleId, "dashboard" | "patients" | "appointments" | "records"> | "hospitalRooms";
type View = AccessModuleId | "users" | "hospitalRooms" | "subscription" | "settings";
type AppointmentPeriod = "day" | "week" | "month" | "quarter" | "year" | "custom";
type AccessMode = "login" | "register";
type PatientStatus = "Nouveau" | "Suivi" | "À revoir";
type AppointmentForm = {
  date: string;
  time: string;
  patientId: string;
  doctorId: string;
  reason: string;
};

type Patient = {
  id: number;
  name: string;
  email: string;
  phone: string;
  age: number;
  gender: string;
  reason: string;
  lastVisit: string;
  nextVisit: string;
  status: PatientStatus;
  color: string;
  birthDate?: string | null;
  address?: string | null;
  category?: string | null;
  birthPlace?: string | null;
  entityCode?: number;
  entityName?: string;
  profession?: string | null;
  maritalStatus?: string | null;
  antecedent?: string | null;
  parentId?: number | null;
  hasFingerprint?: boolean;
  createdAt?: string;
  relationships?: PatientRelation[];
};

type PatientForm = {
  name: string;
  email: string;
  phone: string;
  age: number;
  gender: string;
  reason: string;
  birthDate: string;
  address: string;
  category: string;
  birthPlace: string;
  entityCode: number;
  profession: string;
  maritalStatus: string;
  antecedent: string;
  relationships: { patientId: number; type: PatientRelation["type"] }[];
  fingerprintTemplate: string;
  removeFingerprint: boolean;
  fingerprintConsent: boolean;
};

const initialPatients: Patient[] = [
  { id: 1048, name: "Sophie Martin", email: "sophie.martin@email.com", phone: "+33 6 12 34 56 78", age: 34, gender: "Femme", reason: "Suivi général", lastVisit: "2026-11-10", nextVisit: "Aujourd'hui, 10:30", status: "Suivi", color: "lavender" },
  { id: 1047, name: "Thomas Bernard", email: "thomas.bernard@email.com", phone: "+33 6 23 45 67 89", age: 52, gender: "Homme", reason: "Consultation cardiologie", lastVisit: "2026-11-09", nextVisit: "Aujourd'hui, 11:15", status: "À revoir", color: "blue" },
  { id: 1046, name: "Emma Petit", email: "emma.petit@email.com", phone: "+33 6 34 56 78 90", age: 27, gender: "Femme", reason: "Bilan annuel", lastVisit: "2026-11-08", nextVisit: "Aujourd'hui, 14:00", status: "Nouveau", color: "rose" },
  { id: 1045, name: "Lucas Robert", email: "lucas.robert@email.com", phone: "+33 6 45 67 89 01", age: 41, gender: "Homme", reason: "Suivi dermatologique", lastVisit: "2026-11-07", nextVisit: "Demain, 09:00", status: "Suivi", color: "mint" },
  { id: 1044, name: "Camille Richard", email: "camille.richard@email.com", phone: "+33 6 56 78 90 12", age: 63, gender: "Femme", reason: "Consultation générale", lastVisit: "2026-11-06", nextVisit: "Demain, 10:45", status: "Suivi", color: "peach" },
  { id: 1043, name: "Nathan Durand", email: "nathan.durand@email.com", phone: "+33 6 67 89 01 23", age: 19, gender: "Homme", reason: "Première consultation", lastVisit: "2026-11-05", nextVisit: "—", status: "Nouveau", color: "blue" },
];
const defaultEntity: ClinicEntity = { code: 1, name: "Privé", isDefault: true };
const emptyPatientForm = (entityCode = defaultEntity.code): PatientForm => ({
  name: "",
  email: "",
  phone: "",
  age: 30,
  gender: "Femme",
  reason: "",
  birthDate: "",
  address: "",
  category: "",
  birthPlace: "",
  entityCode,
  profession: "",
  maritalStatus: "",
  antecedent: "",
  relationships: [],
  fingerprintTemplate: "",
  removeFingerprint: false,
  fingerprintConsent: false,
});
const patientFromRecord = (record: PatientRecord): Patient => {
  const birthDate = record.birthDate ?? "";
  const birthTime = birthDate ? new Date(`${birthDate}T00:00:00`) : null;
  const today = new Date();
  const age = birthTime
    ? today.getFullYear() - birthTime.getFullYear() - (today < new Date(today.getFullYear(), birthTime.getMonth(), birthTime.getDate()) ? 1 : 0)
    : 0;
  const colors = ["lavender", "blue", "rose", "mint", "peach", "cyan"];
  return {
    id: record.id,
    name: record.name,
    email: record.email??"",
    phone: record.phone ?? "",
    age,
    gender: record.gender,
    reason: record.antecedent ?? record.category ?? "—",
    lastVisit: "—",
    nextVisit: "À planifier",
    status: "Nouveau",
    color: colors[record.id % colors.length],
    birthDate,
    address: record.address,
    category: record.category,
    birthPlace: record.birthPlace,
    entityCode: record.entityCode,
    entityName: record.entityName,
    profession: record.profession,
    maritalStatus: record.maritalStatus,
    antecedent: record.antecedent,
    parentId: record.parentId,
    hasFingerprint: record.hasFingerprint,
    createdAt: record.createdAt,
    relationships: record.relationships,
  };
};
const CURRENT_YEAR = new Date().getFullYear();
const supportedLanguages: Language[] = ["fr", "en", "pt", "zh", "sw", "es"];

function formatPatientDate(language: Language, value: string) {
  if (value === "—") return value;
  return new Intl.DateTimeFormat(intlLocales[language], { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(`${value}T12:00:00`));
}

function isLanguage(value: string | null): value is Language {
  return value !== null && supportedLanguages.includes(value as Language);
}

function getSavedLanguage(): Language {
  const savedLanguage = window.localStorage.getItem("eclinic-language");
  return isLanguage(savedLanguage) ? savedLanguage : "fr";
}

function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getLocalTimeString(date = new Date()): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function getAppointmentPeriodDates(period: Exclude<AppointmentPeriod, "custom">, reference = new Date()) {
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());
  const end = new Date(start);
  if (period === "day") {
    // Keep the current local date as both endpoints.
  } else if (period === "week") {
    const day = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - day);
    end.setTime(start.getTime()); end.setDate(start.getDate() + 6);
  } else if (period === "month") {
    start.setDate(1); end.setMonth(start.getMonth() + 1, 0);
  } else if (period === "quarter") {
    const firstMonth = Math.floor(start.getMonth() / 3) * 3;
    start.setMonth(firstMonth, 1); end.setMonth(firstMonth + 3, 0);
  } else {
    start.setMonth(0, 1); end.setMonth(11, 31);
  }
  return { from: getLocalDateString(start), to: getLocalDateString(end) };
}

function emptyAppointmentForm(date: string, patientId = ""): AppointmentForm {
  return { date, time: getLocalTimeString(), patientId, doctorId: "", reason: "" };
}

function userCanAccess(
  user: AuthSession["user"] | null,
  module: AccessModuleId,
  action: AccessAction,
): boolean {
  return !user || hasModuleAccess(user.permissions, module, action);
}

function userCanBrowsePatientDirectory(user: AuthSession["user"] | null): boolean {
  return userCanAccess(user, "patients", "read") || Boolean(
    user?.role === "clinic_user" &&
    user.doctorId !== null &&
    userCanAccess(user, "consultation", "read"),
  );
}

function LanguageSelect({ language, onChange, compact = false }: { language: Language; onChange: (language: Language) => void; compact?: boolean }) {
  return (
    <label className={`language-select${compact ? " language-select-compact" : ""}`}>
      <span aria-hidden="true">文</span>
      <select aria-label={translate(language, "Langue")} value={language} onChange={(event) => {
        if (isLanguage(event.target.value)) onChange(event.target.value);
      }}>
        {supportedLanguages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}
      </select>
    </label>
  );
}

const navItems: { id: AccessModuleId; label: string; icon: "grid" | "users" | "calendar" | "file" }[] = [
  { id: "dashboard", label: "Vue d’ensemble", icon: "grid" },
  { id: "patients", label: "Patients", icon: "users" },
  { id: "appointments", label: "Rendez-vous", icon: "calendar" },
  { id: "records", label: "Dossiers médicaux", icon: "file" },
];

const workflowSections: { label: string; modules: { id: WorkflowModuleId; label: string; description: string; icon: string }[] }[] = [
  {
    label: "1. Accueil & triage",
    modules: [
      { id: "vitalsIntake", label: "Prélèvement des signes vitaux", description: "Enregistrer les constantes du patient avant son passage en consultation.", icon: "pulse" },
    ],
  },
  {
    label: "2. Consultation & décision",
    modules: [
      { id: "consultation", label: "Consultation", description: "Consigner les observations, le diagnostic et la conduite à tenir.", icon: "stethoscope" },
      { id: "prescription", label: "Prescription", description: "Préparer une prescription liée au dossier du patient.", icon: "prescription" },
      { id: "examRecommendation", label: "Recommandation d’examens", description: "Demander les examens utiles à la prise en charge du patient.", icon: "lab" },
    ],
  },
  {
    label: "3. Examens & résultats",
    modules: [
      { id: "examResults", label: "Résultats des examens", description: "Consulter et rattacher les résultats au parcours du patient.", icon: "file" },
    ],
  },
  {
    label: "4. Hospitalisation & maternité",
    modules: [
      { id: "maternity", label: "Maternité", description: "Suivre les épisodes de maternité et les soins associés.", icon: "maternity" },
      { id: "hospitalization", label: "Hospitalisation · admission et sortie", description: "Organiser l’admission, le séjour et la sortie du patient.", icon: "bed" },
      { id: "hospitalRooms", label: "Gérer les chambres", description: "Consulter les chambres, leur capacité et les places disponibles.", icon: "bed" },
      { id: "vitalsMonitoring", label: "Surveillance des signes vitaux", description: "Suivre l’évolution des constantes au cours de la prise en charge.", icon: "pulse" },
    ],
  },
  {
    label: "5. Pharmacie & délivrance",
    modules: [
      { id: "medicineStock", label: "Médicaments et stock", description: "Gérer le catalogue, les entrées, sorties et mouvements pharmacie/dépôt.", icon: "prescription" },
      { id: "pharmacyDelivery", label: "Pharmacie & livraison des produits prescrits", description: "Préparer les produits prescrits et suivre leur délivrance ou livraison.", icon: "truck" },
    ],
  },
  {
    label: "6. Facturation",
    modules: [
      { id: "invoicePayment", label: "Paiement des factures", description: "Consulter les factures et suivre leur règlement.", icon: "invoice" },
    ],
  },
  {
    label: "7. États & rapports",
    modules: [
      { id: "consultationReport", label: "Consultation Rapport", description: "Produire des états patients et médicaux regroupés par affiliation, catégorie ou famille.", icon: "file" },
    ],
  },
];

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const shapes: Record<string, React.ReactNode> = {
    grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
    users: <><path d="M16 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" /><circle cx="9.5" cy="7.5" r="3.5" /><path d="M17 11a3.5 3.5 0 0 0 0-7M21 20v-1.6a3.4 3.4 0 0 0-2.5-3.3" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="m9 15 2 2 4-4" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h8" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    pulse: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
    heart: <path d="M20.8 8.7c0 4.2-8.8 10-8.8 10s-8.8-5.8-8.8-10A4.7 4.7 0 0 1 12 6.3a4.7 4.7 0 0 1 8.8 2.4Z" />,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    phone: <path d="M21 16.4v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 10.2 18a19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.9 3.2 2 2 0 0 1 3.9 1h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 1.8L7.5 8.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 1.8-.6l3 .5a2 2 0 0 1 1.4 2Z" />,
    medical: <><path d="M7 3v4M17 3v4M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /><path d="M12 9v8M8 13h8" /></>,
    stethoscope: <><path d="M6 3v5a4 4 0 0 0 8 0V3M4 3h4M12 3h4M10 12v2a5 5 0 0 0 10 0v-1" /><circle cx="20" cy="11" r="2" /><circle cx="10" cy="19" r="2" /></>,
    prescription: <><path d="M7 3h10l4 4v14H7zM17 3v5h5" /><path d="M10 12h8M10 16h5M4 7v14" /></>,
    lab: <><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" /><path d="M8 15h8" /></>,
    pharmacy: <><path d="M4 7h16v14H4zM3 3h18v4H3z" /><path d="M12 11v6M9 14h6" /></>,
    maternity: <><circle cx="12" cy="7" r="3" /><path d="M8 21v-2a4 4 0 0 1 8 0v2M5 14a3 3 0 1 0 0-6M19 8a3 3 0 1 0 0 6M2 21v-1a3 3 0 0 1 3-3M22 21v-1a3 3 0 0 0-3-3" /></>,
    bed: <><path d="M3 5v15M3 16h18v4M21 12v8M3 12h18a3 3 0 0 1 3 3v1H3z" /><path d="M7 12V8h5a3 3 0 0 1 3 3v1" /></>,
    invoice: <><path d="M6 2h12v20l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" /></>,
    truck: <><path d="M3 6h11v12H3zM14 10h4l3 3v5h-7z" /><circle cx="7.5" cy="19" r="1.5" /><circle cx="17.5" cy="19" r="1.5" /></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...common}>{shapes[name] ?? shapes.file}</svg>;
}

function getInitials(name: string) {
  return name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

export default function App() {
  const [language, setLanguage] = useState<Language>(getSavedLanguage);
  const [workspaceEntered, setWorkspaceEntered] = useState(false);
  const [publicPreviewOpen, setPublicPreviewOpen] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [superAdminOpen, setSuperAdminOpen] = useState(false);
  const [clinicName, setClinicName] = useState("Clinique Saint-Cœur");
  const [clinicProfile, setClinicProfile] = useState<ClinicProfile>({ id: 0, name: "Clinique Saint-Cœur", nationalId: null, rccm: null, taxNumber: null, phone: null, address: null, logoData: null });
  const [subscription, setSubscription] = useState<ClinicSubscription | null>(null);
  const [subscriptionNotice, setSubscriptionNotice] = useState("");
  const [supportOpen,setSupportOpen]=useState(false);
  const [clinicProfileOpen, setClinicProfileOpen] = useState(false);
  const [account, setAccount] = useState<AuthSession["user"] | null>(null);
  const [accessMode, setAccessMode] = useState<AccessMode | null>(()=>window.location.pathname==="/inscription-reussie"?"register":null);
  const [registrationPlan,setRegistrationPlan]=useState<SubscriptionPlan>("trial");
  const [view, setView] = useState<View>("dashboard");
  const previousView = useRef<View>("dashboard");
  const publicScrollPosition = useRef(0);
  const [notificationTasks, setNotificationTasks] = useState<NotificationTask[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsError, setNotificationsError] = useState(false);
  const [vitalsAlertAcknowledged, setVitalsAlertAcknowledged] = useState(false);
  const alertAudioContext = useRef<AudioContext | null>(null);
  const [vitalsTargetPatient, setVitalsTargetPatient] = useState<{ id: number; name: string; appointmentId: number } | null>(null);
  const [invitationToken, setInvitationToken] = useState(() => new URLSearchParams(window.location.search).get("invitation"));
  const [expandedWorkflow, setExpandedWorkflow] = useState<string | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [appointmentReminder, setAppointmentReminder] = useState<Pick<AppointmentRecord, "id" | "date" | "time" | "patientId" | "patientName"> | null>(null);
  const [appointmentReminderNotice, setAppointmentReminderNotice] = useState("");
  const [appointmentPerformance, setAppointmentPerformance] = useState<AppointmentPerformance | null>(null);
  const [performanceLoading, setPerformanceLoading] = useState(false);
  const [performanceNotice, setPerformanceNotice] = useState("");
  const [performanceFrom, setPerformanceFrom] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 6); return getLocalDateString(date); });
  const [performanceTo, setPerformanceTo] = useState(getLocalDateString);
  const [appointmentTab, setAppointmentTab] = useState<"pending" | "completed">("pending");
  const [appointmentPeriod, setAppointmentPeriod] = useState<AppointmentPeriod>("day");
  const [appointmentFrom, setAppointmentFrom] = useState(() => getAppointmentPeriodDates("day").from);
  const [appointmentTo, setAppointmentTo] = useState(() => getAppointmentPeriodDates("day").to);
  const [activeHospitalizationCount, setActiveHospitalizationCount] = useState<number | null>(null);
  const [appointmentDoctors, setAppointmentDoctors] = useState<AppointmentDoctor[]>([]);
  const [appointmentDate, setAppointmentDate] = useState(getLocalDateString);
  const [appointmentLoading, setAppointmentLoading] = useState(false);
  const [appointmentNotice, setAppointmentNotice] = useState("");
  const [appointmentDoctorNotice, setAppointmentDoctorNotice] = useState("");
  const [appointmentDoctorsLoading, setAppointmentDoctorsLoading] = useState(true);
  const [appointmentFormOpen, setAppointmentFormOpen] = useState(false);
  const [appointmentEditing, setAppointmentEditing] = useState<AppointmentRecord | null>(null);
  const [appointmentRescheduling, setAppointmentRescheduling] = useState<AppointmentRecord | null>(null);
  const [appointmentForm, setAppointmentForm] = useState<AppointmentForm>(() => emptyAppointmentForm(getLocalDateString()));
  const [appointmentPatientQuery, setAppointmentPatientQuery] = useState("");
  const [appointmentPatientSearchOpen, setAppointmentPatientSearchOpen] = useState(false);
  const [appointmentSaving, setAppointmentSaving] = useState(false);
  const [appointmentBusyId, setAppointmentBusyId] = useState<number | null>(null);
  const [entities, setEntities] = useState<ClinicEntity[]>([defaultEntity]);
  const [patientNotice, setPatientNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Tous");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [form, setForm] = useState<PatientForm>(emptyPatientForm());
  const [entityName, setEntityName] = useState("");
  const [entityNotice, setEntityNotice] = useState("");
  const [manageEntities, setManageEntities] = useState(false);
  const [fingerprintQuery, setFingerprintQuery] = useState("");
  const [fingerprintSearching, setFingerprintSearching] = useState(false);
  const [fingerprintCapturing, setFingerprintCapturing] = useState(false);
  const [fingerprintCaptureNotice, setFingerprintCaptureNotice] = useState("");
  const [relationSearch,setRelationSearch]=useState("");
  const [relationPatientId, setRelationPatientId] = useState("");
  const [relationType, setRelationType] = useState<PatientRelation["type"]>("parent");

  function patientLoadErrorMessage(error: unknown): string {
    const code = error instanceof AuthApiError ? error.code : "";
    if (code === "api_unavailable") return "Impossible de joindre l’API. Vérifiez que le serveur fonctionne sur le port 3001.";
    if (code === "unauthenticated") return "Votre session a expiré. Déconnectez-vous puis reconnectez-vous.";
    if (code === "invalid_response") return "L’API a renvoyé des données patient invalides. Redémarrez le serveur pour appliquer la dernière version.";
    return `Le chargement des patients a échoué (${code || "erreur inconnue"}). Consultez le terminal du serveur pour le détail.`;
  }

  async function refreshClinicData(user: AuthSession["user"] | null = account): Promise<Patient[]> {
    if (!userCanBrowsePatientDirectory(user)) {
      setPatients([]);
      setEntities([]);
      setPatientNotice("");
      setQuery("");
      setEntityNotice("");
      return [];
    }
    const linkedDoctor = user?.role === "clinic_user" && user.doctorId !== null;
    const entityRequest = linkedDoctor ? Promise.resolve<ClinicEntity[]>([]) : getClinicEntities();
    const [patientResult, entityResult] = await Promise.allSettled([getPatients(), entityRequest]);
    if (entityResult.status === "fulfilled") {
      setEntities(entityResult.value);
      setEntityNotice("");
    } else {
      console.error("Impossible de charger les entités.", entityResult.reason);
      setEntityNotice("Impossible de charger les entités d’affiliation. Vérifiez le serveur et réessayez.");
    }
    if (patientResult.status === "rejected") {
      console.error("Impossible de charger les patients.", patientResult.reason);
      setPatients([]);
      setPatientNotice(patientLoadErrorMessage(patientResult.reason));
      throw patientResult.reason;
    }
    const mappedPatients = patientResult.value.map(patientFromRecord);
    setPatients(mappedPatients);
    setPatientNotice("");
    setFingerprintCaptureNotice("");
    return mappedPatients;
  }

  async function refreshAppointments(from = appointmentFrom, to = appointmentTo): Promise<AppointmentRecord[]> {
    const records = account ? await getAppointments(from, to) : [];
    setAppointments(records);
    setAppointmentNotice("");
    return records;
  }

  function chooseAppointmentPeriod(period: AppointmentPeriod) {
    setAppointmentPeriod(period);
    if (period === "custom") return;
    const range = getAppointmentPeriodDates(period);
    setAppointmentFrom(range.from);
    setAppointmentTo(range.to);
  }

  useEffect(() => {
    window.localStorage.setItem("eclinic-language", language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (!account?.id) {
      setNotificationTasks([]);
      setNotificationsError(false);
      setNotificationsOpen(false);
      return;
    }
    let active = true;
    const refresh = () => {
      void getNotificationTasks()
        .then((tasks) => {
          if (active) {
            setNotificationTasks(tasks);
            setNotificationsError(false);
          }
        })
        .catch((error: unknown) => {
          console.error("Impossible de charger les tâches de notification.", error);
          if (active) setNotificationsError(true);
        });
    };
    const refreshOnFocus = () => refresh();
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [account?.id, account?.role, account?.doctorId]);

  const subscriptionIsNearEnd = account?.role === "clinic_admin" && !demoMode && subscriptionProgress(subscription).renewalSoon;
  const notificationTotal = notificationTasks.reduce((total, task) => total + task.count, 0) + (subscriptionIsNearEnd ? 1 : 0);
  const hasPendingVitalsAlert = notificationTasks.some((task) => task.kind === "vitals" && task.count > 0);

  useEffect(() => {
    const unlockAudio = () => {
      if (!alertAudioContext.current && typeof window.AudioContext === "function") {
        alertAudioContext.current = new window.AudioContext();
      }
      if (alertAudioContext.current?.state === "suspended") void alertAudioContext.current.resume();
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
    window.addEventListener("pointerdown", unlockAudio);
    window.addEventListener("keydown", unlockAudio);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, []);

  useEffect(() => {
    if (!hasPendingVitalsAlert) {
      setVitalsAlertAcknowledged(false);
      return;
    }
    if (notificationsOpen) setVitalsAlertAcknowledged(true);
  }, [hasPendingVitalsAlert, notificationsOpen]);

  useEffect(() => {
    if (!hasPendingVitalsAlert || vitalsAlertAcknowledged) return;
    const ring = () => {
      const context = alertAudioContext.current;
      if (!context || context.state !== "running") return;
      const start = context.currentTime;
      [880, 660].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start + index * 0.19);
        gain.gain.exponentialRampToValueAtTime(0.12, start + index * 0.19 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + index * 0.19 + 0.15);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start + index * 0.19);
        oscillator.stop(start + index * 0.19 + 0.16);
      });
    };
    ring();
    const timer = window.setInterval(ring, 4500);
    return () => window.clearInterval(timer);
  }, [hasPendingVitalsAlert, vitalsAlertAcknowledged]);

  useEffect(() => {
    if (!account || !userCanAccess(account, "hospitalization", "read")) {
      setActiveHospitalizationCount(null);
      return;
    }
    let active = true;
    const refreshCount = () => {
      void getHospitalizationCount()
        .then((count) => { if (active) setActiveHospitalizationCount(count); })
        .catch((error: unknown) => {
          console.error("Impossible de charger le compteur des hospitalisations.", error);
          if (active) setActiveHospitalizationCount(null);
        });
    };
    refreshCount();
    const timer = window.setInterval(refreshCount, 60_000);
    window.addEventListener("focus", refreshCount);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCount);
    };
  }, [account?.id, account?.role, view]);

  useEffect(() => {
    if (!account || !userCanAccess(account, "appointments", "read")) {
      setAppointments([]);
      setAppointmentNotice("");
      setAppointmentDoctors([]);
      setAppointmentDoctorNotice("");
      return;
    }
    let active = true;
    setAppointmentLoading(true);
    getAppointments(appointmentFrom, appointmentTo)
      .then((records) => {
        if (active) {
          setAppointments(records);
          setAppointmentNotice("");
        }
      })
      .catch((error: unknown) => {
        console.error("Impossible de charger les rendez-vous.", error);
        if (active) setAppointmentNotice("Impossible de charger les rendez-vous. Vérifiez le serveur et réessayez.");
      })
      .finally(() => {
        if (active) setAppointmentLoading(false);
      });
    return () => { active = false; };
  }, [account, appointmentFrom, appointmentTo]);

  useEffect(() => {
    if (!account || !userCanAccess(account, "appointments", "read") || performanceFrom > performanceTo) {
      setAppointmentPerformance(null);
      return;
    }
    let active = true;
    setPerformanceLoading(true);
    getAppointmentPerformance(performanceFrom, performanceTo)
      .then((data) => { if (active) { setAppointmentPerformance(data); setPerformanceNotice(""); } })
      .catch((error: unknown) => { console.error("Impossible de charger les indicateurs des rendez-vous.", error); if (active) setPerformanceNotice("Impossible de charger les indicateurs sur cette période."); })
      .finally(() => { if (active) setPerformanceLoading(false); });
    return () => { active = false; };
  }, [account, performanceFrom, performanceTo]);

  useEffect(() => {
    if (!account || !userCanAccess(account, "appointments", "read")) return;
    let active = true;
    getAppointmentDoctors()
      .then((records) => {
        if (active) {
          setAppointmentDoctors(records);
          setAppointmentDoctorNotice("");
        }
      })
      .catch((error: unknown) => {
        console.error("Impossible de charger les médecins et leurs spécialités.", error);
        if (active) {
          setAppointmentDoctors([]);
          setAppointmentDoctorNotice("Impossible de charger les services de la clinique rattachés à un médecin.");
        }
      })
      .finally(() => {
        if (active) setAppointmentDoctorsLoading(false);
      });
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    let active = true;
    getCurrentSession()
      .then((session) => {
        if (!active || !session) return;
        setDemoMode(false);
        setPatients([]);
        setAccount(session.user);
        setClinicName(session.clinic.name);
        setClinicProfile(session.clinic);
        setSubscription(session.subscription ?? null);
        setWorkspaceEntered(true);
        refreshClinicData(session.user)
          .catch((error: unknown) => {
            if (active) {
              console.error("Le chargement initial des données cliniques a échoué.", error);
            }
          });
      })
      .catch((error: unknown) => {
        if (active) console.error("Impossible de vérifier la session Hospelyvia.", error);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!account?.id || demoMode) return;
    let active = true;
    const refresh = async () => {
      try {
        const session = await getCurrentSession();
        if (!active || !session) return;
        setAccount(current => current && JSON.stringify(current) !== JSON.stringify(session.user) ? session.user : current);
        setSubscription(session.subscription ?? null);
        setClinicName(session.clinic.name);
        setClinicProfile(session.clinic);
      } catch (error) {
        if (active && error instanceof AuthApiError && error.code.startsWith("subscription_")) {
          setSubscriptionNotice(translate(language, "L’abonnement de votre clinique ne permet plus l’accès. Contactez le super administrateur."));
          setAccount(null); setPatients([]); setAppointments([]); setWorkspaceEntered(false); setAccessMode("login");
        }
      }
    };
    const onFocus = () => { void refresh(); };
    const timer = window.setInterval(onFocus, 60_000);
    window.addEventListener("focus", onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [account?.id, demoMode, language]);

  useEffect(() => {
    if (!account || view === "users" || view === "subscription" || view === "settings") return;
    const module = view === "hospitalRooms" ? "hospitalization" : view;
    if (!userCanAccess(account, module as AccessModuleId, "read")) { setView("dashboard"); setSelectedPatient(null); }
  }, [account, view]);

  const filteredPatients = useMemo(() => patients.filter((patient) => {
    const matchesQuery = `${patient.name} ${patient.email} ${patient.phone} ${patient.id} ${patient.entityName ?? ""} ${patient.category ?? ""} ${patient.profession ?? ""}`.toLocaleLowerCase("fr").includes(query.toLocaleLowerCase("fr"));
    return matchesQuery && (statusFilter === "Tous" || patient.status === statusFilter);
  }), [patients, query, statusFilter]);
  const latestPatients = useMemo(() => [...filteredPatients].sort((first, second) => {
    const firstCreated = first.createdAt ? Date.parse(`${first.createdAt.replace(" ", "T")}Z`) : Number.NaN;
    const secondCreated = second.createdAt ? Date.parse(`${second.createdAt.replace(" ", "T")}Z`) : Number.NaN;
    if (Number.isFinite(firstCreated) && Number.isFinite(secondCreated) && firstCreated !== secondCreated) {
      return secondCreated - firstCreated;
    }
    return second.id - first.id;
  }), [filteredPatients]);

  const tr = (source: string) => translate(language, source);
  const canAccess = (module: AccessModuleId, action: AccessAction) => userCanAccess(account, module, action);
  const canBrowsePatients = userCanBrowsePatientDirectory(account);
  const performanceTotals = appointmentPerformance?.totals ?? { total: 0, completed: 0, pending: 0, cancelled: 0, noShow: 0 };
  const performanceRate = performanceTotals.total - performanceTotals.cancelled > 0 ? Math.round(performanceTotals.completed / (performanceTotals.total - performanceTotals.cancelled) * 100) : 0;
  const completedAppointments = appointments.filter((appointment) => appointment.status === "completed");
  const pendingAppointments = appointments.filter((appointment) => appointment.status !== "completed");
  const [invoiceSection,setInvoiceSection]=useState<"tariffs"|"new"|"list"|"companies">("list");
  const selectedWorkflowModule = workflowSections.flatMap((section) => section.modules).find((module) => module.id === view);
  const mainContentRef = useRef<HTMLElement | null>(null);
  const appointmentServices = appointmentServiceChoices(appointmentDoctors);
  const selectedAppointmentDoctor = appointmentDoctors.find((doctor) => String(doctor.id) === appointmentForm.doctorId);
  const appointmentReminderText = appointmentReminder ? `Bonjour ${appointmentReminder.patientName}, nous vous rappelons votre rendez-vous à ${clinicName} le ${formatPatientDate(language, appointmentReminder.date)} à ${appointmentReminder.time}.${clinicProfile.phone ? ` Pour toute question ou demande de report, contactez-nous au ${clinicProfile.phone}.` : " Pour toute question ou demande de report, contactez l’accueil de la clinique."}` : "";
  const appointmentPatientSearchTerm = appointmentPatientQuery.replace(/[·#]/g, " ").trim().toLocaleLowerCase(language);
  const appointmentPatientMatches = appointmentPatientSearchTerm
    ? patients.filter((patient) => `${patient.name} ${patient.id}`.toLocaleLowerCase(language).includes(appointmentPatientSearchTerm)).slice(0, 8)
    : patients.slice(0, 8);
  const loadingAppointmentDoctors = Boolean(account) && appointmentDoctorsLoading;
  const pageTitle = tr(view === "settings" ? "Paramètres de la clinique" : view === "users" ? "Utilisateurs et accès" : view === "subscription" ? "Mon abonnement" : navItems.find((item) => item.id === view)?.label ?? selectedWorkflowModule?.label ?? "Vue d’ensemble");
  const dashboardGreetingName = demoMode ? "Dr. Moreau" : account?.name?.trim() || "";
  const todayLabel = new Intl.DateTimeFormat(intlLocales[language], { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

  useEffect(() => {
    if (!workspaceEntered || publicPreviewOpen) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    mainContentRef.current?.focus({ preventScroll: true });
  }, [view, workspaceEntered, publicPreviewOpen]);

  if (superAdminOpen) {
    return <SuperAdminPage language={language} onLanguageChange={setLanguage} onExit={() => setSuperAdminOpen(false)} />;
  }

  if (invitationToken) {
    return <InvitationAcceptancePage
      language={language}
      token={invitationToken}
      onAuthenticated={(session) => {
        window.history.replaceState({}, "", window.location.pathname);
        setInvitationToken(null);
        onAuthenticated(session);
      }}
    />;
  }

  function openNewPatient() {
    setEditing(null);
    setForm(emptyPatientForm(entities.find((entity) => entity.isDefault)?.code ?? entities[0]?.code ?? 0));
    setRelationPatientId("");setRelationSearch("");
    setRelationType("parent");
    setFingerprintCaptureNotice("");
    setPatientNotice("");
    setFormOpen(true);
  }

  function openEditPatient(patient: Patient) {
    setSelectedPatient(null);
    setEditing(patient);
    setRelationPatientId("");
    setRelationType("parent");
    setFingerprintCaptureNotice("");
    setForm({
      ...emptyPatientForm(patient.entityCode ?? entities.find((entity) => entity.isDefault)?.code ?? entities[0]?.code ?? 0),
      name: patient.name,
      email: patient.email,
      phone: patient.phone,
      age: patient.age,
      gender: patient.gender,
      reason: patient.reason,
      birthDate: patient.birthDate ?? "",
      address: patient.address ?? "",
      category: patient.category ?? "",
      birthPlace: patient.birthPlace ?? "",
      profession: patient.profession ?? "",
      maritalStatus: patient.maritalStatus ?? "",
      antecedent: patient.antecedent ?? "",
      relationships: (patient.relationships ?? []).map(({ patientId, type }) => ({ patientId, type })),
    });
    setFormOpen(true);
  }

  function addPatientRelation() {
    const patientId = Number(relationPatientId);
    if (
      !Number.isSafeInteger(patientId) ||
      patientId <= 0 ||
      patientId === editing?.id ||
      form.relationships.some((relation) => relation.patientId === patientId)
    ) return;
    setForm((current) => ({
      ...current,
      relationships: [...current.relationships, { patientId, type: relationType }],
    }));
    setRelationPatientId("");
  }

  async function capturePatientFingerprint() {
    setFingerprintCapturing(true);
    setFingerprintCaptureNotice("");
    try {
      const captured = await captureFingerprintFromReader();
      setForm((current) => ({ ...current, fingerprintTemplate: captured.template, fingerprintConsent: false, removeFingerprint: false }));
      setFingerprintCaptureNotice(captured.deviceName ? `Capture reçue du lecteur ${captured.deviceName}. Cochez le consentement avant d’enregistrer.` : "Capture reçue. Cochez le consentement du patient avant d’enregistrer.");
    } catch (error) {
      setFingerprintCaptureNotice(error instanceof Error && error.message === "fingerprint_reader_bridge_unavailable"
        ? "Windows Hello peut confirmer un utilisateur, mais le navigateur ne peut pas lire son gabarit biométrique. Pour enregistrer l’empreinte propre au patient, installez le connecteur du fabricant ou collez le gabarit exporté par son SDK."
        : "La capture n’a pas abouti. Vérifiez le lecteur et réessayez.");
    } finally { setFingerprintCapturing(false); }
  }

  async function savePatient(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPatientNotice("");
    if (account) {
      try {
        const gender: PatientInput["gender"] = form.gender === "Femme" || form.gender === "Homme" || form.gender === "Autre" ? form.gender : "Non renseigné";
        const input: PatientInput = {
          name: form.name,
          gender,
          birthDate: form.birthDate || null,
          address: form.address || null,
          phone: form.phone || null,
          email: form.email.trim() || null,
          category: form.category || null,
          birthPlace: form.birthPlace || null,
          entityCode: form.entityCode,
          profession: form.profession || null,
          maritalStatus: form.maritalStatus || null,
          antecedent: form.antecedent || form.reason || null,
          relationships: form.relationships,
          fingerprintTemplate: form.removeFingerprint ? null : form.fingerprintTemplate.trim() || undefined,
          fingerprintConsent: form.fingerprintConsent,
        };
        const saved = await savePatientApi(input, editing?.id);
        setPatients((current) => {
          const next = current.filter((patient) => patient.id !== saved.id);
          return [patientFromRecord(saved), ...next];
        });
      } catch (error) {
        console.error("L’enregistrement du patient a échoué.", error);
        const code = error instanceof AuthApiError ? error.code : "";
        setPatientNotice(code === "biometric_not_configured"
          ? "Le chiffrement biométrique n’est pas configuré sur le serveur."
          : code === "fingerprint_consent_required"
            ? "Le consentement est requis pour enregistrer un gabarit d’empreinte."
            : code === "fingerprint_already_registered"
              ? "Cette empreinte est déjà associée à un patient."
              : "Impossible d’enregistrer le patient. Vérifiez la connexion et les données saisies.");
        return;
      }
    } else if (editing) {
      setPatients((current) => current.map((patient) => patient.id === editing.id ? {
        ...patient,
        ...form,
        relationships: form.relationships.map((relation) => ({
          ...relation,
          name: current.find((entry) => entry.id === relation.patientId)?.name ?? `#${relation.patientId}`,
        })),
        reason: form.antecedent || form.category || form.reason,
        hasFingerprint: Boolean(form.fingerprintTemplate) || (patient.hasFingerprint && !form.removeFingerprint),
      } : patient));
    } else {
      const newPatient: Patient = {
        ...form,
        id: Math.max(...patients.map((patient) => patient.id), 1000) + 1,
        email: form.email,
        relationships: form.relationships.map((relation) => ({
          ...relation,
          name: patients.find((entry) => entry.id === relation.patientId)?.name ?? `#${relation.patientId}`,
        })),
        reason: form.antecedent || form.category || form.reason,
        lastVisit: "—",
        nextVisit: "À planifier",
        status: "Nouveau",
        color: "cyan",
        hasFingerprint: Boolean(form.fingerprintTemplate),
        entityName: entities.find((entity) => entity.code === form.entityCode)?.name ?? "Privé",
      };
      setPatients((current) => [newPatient, ...current]);
    }
    setFormOpen(false);
  }

  function openNewAppointment() {
    setAppointmentEditing(null);
    setAppointmentRescheduling(null);
    const defaultPatient = patients[0];
    setAppointmentForm({
      ...emptyAppointmentForm(appointmentDate, defaultPatient ? String(defaultPatient.id) : ""),
      doctorId: appointmentDoctors[0] ? String(appointmentDoctors[0].id) : "",
    });
    setAppointmentPatientQuery(defaultPatient ? `${defaultPatient.name} · #${defaultPatient.id}` : "");
    setAppointmentPatientSearchOpen(false);
    setAppointmentNotice("");
    setAppointmentFormOpen(true);
  }

  function openEditAppointment(appointment: AppointmentRecord) {
    setAppointmentRescheduling(null);
    setAppointmentEditing(appointment);
    setAppointmentForm({
      date: appointment.date,
      time: appointment.time,
      patientId: String(appointment.patientId),
      doctorId: String(appointment.doctorId),
      reason: appointment.reason,
    });
    const patient = patients.find((entry) => entry.id === appointment.patientId);
    setAppointmentPatientQuery(patient ? `${patient.name} · #${patient.id}` : `#${appointment.patientId}`);
    setAppointmentPatientSearchOpen(false);
    setAppointmentNotice("");
    setAppointmentFormOpen(true);
  }

  function openRescheduleAppointment(appointment: AppointmentRecord) {
    setAppointmentEditing(null);
    setAppointmentRescheduling(appointment);
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + 1);
    setAppointmentForm({ date: getLocalDateString(nextDate), time: appointment.time, patientId: String(appointment.patientId), doctorId: String(appointment.doctorId), reason: appointment.reason });
    const patient = patients.find((entry) => entry.id === appointment.patientId);
    setAppointmentPatientQuery(patient ? `${patient.name} · #${patient.id}` : `#${appointment.patientId}`);
    setAppointmentPatientSearchOpen(false);
    setAppointmentNotice("");
    setAppointmentFormOpen(true);
  }

  async function saveAppointment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const patientId = Number(appointmentForm.patientId);
    const doctorId = Number(appointmentForm.doctorId);
    if (!Number.isSafeInteger(patientId) || patientId <= 0) {
      setAppointmentNotice("Sélectionnez un patient pour ce rendez-vous.");
      return;
    }
    const doctor = appointmentDoctors.find((entry) => entry.id === doctorId);
    if (!doctor) {
      setAppointmentNotice("Sélectionnez un service valide pour ce rendez-vous.");
      return;
    }
    const input: AppointmentInput = {
      date: appointmentForm.date,
      time: appointmentForm.time,
      patientId,
      doctorId,
      reason: appointmentForm.reason.trim(),
    };
    setAppointmentSaving(true);
    setAppointmentNotice("");
    try {
      const saved = account
        ? appointmentRescheduling ? await rescheduleAppointmentApi(appointmentRescheduling.id, input) : await saveAppointmentApi(input, appointmentEditing?.id)
        : {
            ...input,
            id: appointmentEditing?.id ?? Math.max(...appointments.map((appointment) => appointment.id), 0) + 1,
            patientName: patients.find((patient) => patient.id === patientId)?.name ?? "",
            doctor: doctor.name,
            specialty: doctor.specialty,
            status: appointmentEditing?.status ?? "scheduled" as AppointmentStatus,
            realizedAt: appointmentEditing?.realizedAt ?? null,
            createdAt: appointmentEditing?.createdAt ?? new Date().toISOString(),
            rescheduledFromId: appointmentRescheduling?.id ?? null,
          };
      setAppointments((current) => [
        ...(appointmentRescheduling || (saved.date >= appointmentFrom && saved.date <= appointmentTo) ? [saved] : []),
        ...current.filter((appointment) => appointment.id !== saved.id),
      ].sort((first, second) => first.date.localeCompare(second.date) || first.time.localeCompare(second.time)));
      if (appointmentRescheduling) { setAppointmentPeriod("custom"); setAppointmentFrom(saved.date); setAppointmentTo(saved.date); }
      setAppointmentDate(saved.date);
      setAppointmentFormOpen(false);
      setAppointmentEditing(null);
      setAppointmentRescheduling(null);
    } catch (error) {
      console.error("L’enregistrement du rendez-vous a échoué.", error);
      const code = error instanceof AuthApiError ? error.code : "";
      setAppointmentNotice(code === "patient_slot_unavailable"
        ? "Ce patient a déjà un rendez-vous à cette date et heure."
        : code === "appointment_already_rescheduled"
          ? "Un nouveau rendez-vous a déjà été créé pour cette absence. Actualisez la liste."
        : code === "appointment_reschedule_not_allowed"
          ? "Seul un rendez-vous marqué absent peut être reporté."
        : code === "appointment_conflict"
          ? "Un conflit est survenu pendant la réservation. Actualisez le planning puis réessayez."
        : code === "patient_not_found"
          ? "Le patient sélectionné n’existe plus dans cette clinique."
          : code === "doctor_not_found"
            ? "Le médecin sélectionné n’existe plus dans le répertoire."
          : code === "appointment_not_editable"
            ? "Un rendez-vous terminé ou annulé ne peut plus être modifié."
            : "Impossible d’enregistrer le rendez-vous. Vérifiez la connexion et les données saisies.");
    } finally {
      setAppointmentSaving(false);
    }
  }

  async function changeAppointmentStatus(appointment: AppointmentRecord, status: AppointmentStatus) {
    if (appointment.status === status || appointment.status === "completed" || appointment.status === "cancelled" || appointment.status === "no_show") return;
    setAppointmentBusyId(appointment.id);
    setAppointmentNotice("");
    try {
      if (account) {
        await updateAppointmentStatusApi(appointment.id, status);
        await refreshAppointments(appointmentFrom, appointmentTo);
      } else {
        setAppointments((current) => current.map((entry) => entry.id === appointment.id
          ? { ...entry, status, realizedAt: status === "completed" ? new Date().toISOString() : null }
          : entry));
      }
    } catch (error) {
      console.error("La mise à jour du statut du rendez-vous a échoué.", error);
      const code = error instanceof AuthApiError ? error.code : "";
      setAppointmentNotice(code === "appointment_status_final"
        ? "Ce rendez-vous a déjà atteint un statut final."
        : "Impossible de modifier le statut du rendez-vous. Vérifiez la connexion et réessayez.");
    } finally {
      setAppointmentBusyId(null);
    }
  }

  async function removePatient(patient: Patient) {
    if (window.confirm(`${tr("Supprimer le dossier de")} ${patient.name} ?`)) {
      if (account) {
        try {
          await deletePatientApi(patient.id);
        } catch (error) {
          console.error("La suppression du patient a échoué.", error);
          setPatientNotice(error instanceof AuthApiError && error.code === "patient_has_appointments"
            ? "Ce patient a des rendez-vous enregistrés. Annulez ou archivez-les avant de supprimer son dossier."
            : "Impossible de supprimer le patient. Vérifiez la connexion et réessayez.");
          return;
        }
      }
      setPatients((current) => current.filter((entry) => entry.id !== patient.id));
      setSelectedPatient(null);
    }
  }

  async function addEntity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = entityName.trim();
    if (!name) return;
    try {
      const entity = account
        ? await createClinicEntity(name)
        : { code: Math.max(...entities.map((entry) => entry.code), 0) + 1, name, isDefault: false };
      setEntities((current) => [...current, entity].sort((a, b) => a.name.localeCompare(b.name)));
      setEntityName("");
      setEntityNotice("");
    } catch (error) {
      console.error("La création de l’entité a échoué.", error);
      setEntityNotice(error instanceof AuthApiError && error.code === "entity_exists"
        ? "Une entité portant ce nom existe déjà."
        : "Impossible d’ajouter l’entité. Vérifiez la connexion et réessayez.");
    }
  }

  async function renameEntity(entity: ClinicEntity) {
    if (entity.isDefault) return;
    const name = window.prompt("Nouveau nom de l’entité", entity.name)?.trim();
    if (!name || name === entity.name) return;
    try {
      const updated = account
        ? await updateClinicEntity(entity.code, name)
        : { ...entity, name };
      setEntities((current) => current.map((entry) => entry.code === updated.code ? updated : entry));
      setPatients((current) => current.map((patient) => patient.entityCode === updated.code
        ? { ...patient, entityName: updated.name }
        : patient));
    } catch (error) {
      console.error("Le renommage de l’entité a échoué.", error);
      setEntityNotice("Impossible de renommer l’entité. Vérifiez qu’aucune autre entité ne porte déjà ce nom.");
    }
  }

  async function removeEntity(entity: ClinicEntity) {
    if (entity.isDefault || !window.confirm(`Supprimer l’entité ${entity.name} ?`)) return;
    try {
      if (account) await deleteClinicEntity(entity.code);
      setEntities((current) => current.filter((entry) => entry.code !== entity.code));
      setPatients((current) => current.map((patient) => patient.entityCode === entity.code
        ? { ...patient, entityCode: defaultEntity.code, entityName: defaultEntity.name }
        : patient));
    } catch (error) {
      console.error("La suppression de l’entité a échoué.", error);
      setEntityNotice(error instanceof AuthApiError && error.code === "entity_in_use"
        ? "Cette entité est utilisée par des patients. Réaffectez-les avant de la supprimer."
        : "Impossible de supprimer l’entité. Vérifiez la connexion et réessayez.");
    }
  }

  async function submitFingerprintSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) {
      setPatientNotice("La recherche biométrique est disponible uniquement dans un compte connecté.");
      return;
    }
    setFingerprintSearching(true);
    setPatientNotice("");
    try {
      const patientId = await searchPatientByFingerprint(fingerprintQuery.trim());
      if (patientId === null) {
        setPatientNotice("Aucun patient ne correspond exactement à ce gabarit d’empreinte.");
      } else {
        const patient = patients.find((entry) => entry.id === patientId);
        if (patient) setSelectedPatient(patient);
        else {
          const refreshedPatients = await refreshClinicData();
          setSelectedPatient(refreshedPatients.find((entry) => entry.id === patientId) ?? null);
        }
        setPatientNotice("");
      }
    } catch (error) {
      console.error("La recherche par empreinte a échoué.", error);
      setPatientNotice(error instanceof AuthApiError && error.code === "biometric_not_configured"
        ? "Le chiffrement biométrique n’est pas configuré sur le serveur."
        : "Recherche impossible. Vérifiez le gabarit fourni par le SDK et la connexion.");
    } finally {
      setFingerprintSearching(false);
    }
  }

  function chooseView(nextView: View) {
    if ((nextView === "users" || nextView === "subscription" || nextView === "settings") && account?.role !== "clinic_admin") return;
    if (nextView === "patients" && !userCanBrowsePatientDirectory(account)) return;
    if (nextView !== "settings" && nextView !== "users" && nextView !== "subscription" && nextView !== "patients" && !userCanAccess(account, nextView === "hospitalRooms" ? "hospitalization" : nextView, "read")) return;
    if (nextView === "records" && !userCanBrowsePatientDirectory(account)) return;
    if (nextView === "consultationReport" && !userCanBrowsePatientDirectory(account)) return;
    if (nextView === "subscription" || nextView === "settings") setSelectedPatient(null);
    if (nextView === "dashboard") setAppointmentDate(getLocalDateString());
    if (nextView !== view) previousView.current = view;
    setView(nextView);
    setMobileMenuOpen(false);
  }

  function returnToPublicSite() {
    publicScrollPosition.current = window.scrollY;
    setPublicPreviewOpen(true);
    window.scrollTo({ top: 0 });
  }

  function returnToWorkspace() {
    setPublicPreviewOpen(false);
    requestAnimationFrame(() => window.scrollTo({ top: publicScrollPosition.current }));
  }

  function openPatientFile(patient: Patient) {
    setSelectedPatient(patient);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function onAuthenticated(session: AuthSession, showProfile = false) {
    setDemoMode(false);
    setPatients([]);
    setPatientNotice("");
    setSubscriptionNotice("");
    setAccount(session.user);
    setClinicName(session.clinic.name);
    setClinicProfile(session.clinic);
        setSubscription(session.subscription ?? null);
    setAccessMode(null);
    setWorkspaceEntered(true);
    setClinicProfileOpen(showProfile);
    refreshClinicData(session.user).catch((error: unknown) => {
      console.error("Le chargement des données cliniques après connexion a échoué.", error);
    });
  }

  function enterDemo() {
    setDemoMode(true);
    setPatients(initialPatients);
    setPatientNotice("");
    setClinicName("Démo Hospelyvia");
    setClinicProfile({ id: 0, name: "Démo Hospelyvia", nationalId: null, rccm: null, taxNumber: null, phone: null, address: null, logoData: null });
    setWorkspaceEntered(true);
    setAccessMode(null);
    setView("dashboard");
  }

  async function handleLogout() {
    try {
      await logoutClinic();
      setDemoMode(false);
      setAccount(null);
      setActiveHospitalizationCount(null);
      setAppointmentDoctors([]);
      setAppointmentDoctorNotice("");
      setAppointmentDoctorsLoading(true);
      setPatients([]);
      setEntities([defaultEntity]);
      setPatientNotice("");
      setClinicName("Clinique Saint-Cœur");
      setClinicProfile({ id: 0, name: "Clinique Saint-Cœur", nationalId: null, rccm: null, taxNumber: null, phone: null, address: null, logoData: null });
      setClinicProfileOpen(false);
      setWorkspaceEntered(false);
      setAccessMode(null);
      setView("dashboard");
    } catch (error) {
      console.error("La déconnexion Hospelyvia a échoué.", error);
      window.alert(tr("La déconnexion a échoué. Vérifiez votre connexion et réessayez."));
    }
  }

  if(window.location.pathname==="/confirmation-compte") return <RegistrationConfirmationPage onLogin={()=>{window.history.replaceState(null,"","/");setAccessMode("login");setWorkspaceEntered(false);}} onBack={()=>{window.history.replaceState(null,"","/");setAccessMode(null);setWorkspaceEntered(false);}}/>;

  if (!workspaceEntered || publicPreviewOpen) {
    return accessMode
      ? <AccessPage initialPlan={registrationPlan} language={language} onLanguageChange={setLanguage} mode={accessMode} onModeChange={setAccessMode} onBack={() => setAccessMode(null)} onDemo={enterDemo} onAuthenticated={onAuthenticated} initialNotice={subscriptionNotice} onSuperAdminAuthenticated={() => { setAccessMode(null); setSuperAdminOpen(true); }} />
      : <PublicHome language={language} onLanguageChange={setLanguage} onOpenAuth={(mode,plan)=>{setRegistrationPlan(plan??"trial");setAccessMode(mode);}} onOpenSuperAdmin={() => setSuperAdminOpen(true)} onDemo={enterDemo} workspaceActive={workspaceEntered} onReturnToWorkspace={returnToWorkspace} />;
  }

  if(view==='medicineStock'&&account&&canAccess('medicineStock','read'))return <WorkspaceModuleBoundary onBack={()=>chooseView('dashboard')} retryLabel={tr('Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.')} backLabel={tr('Retour au tableau de bord')}><Suspense fallback={<div className="panel consultation-loading" role="status">{tr('Chargement de la gestion du stock…')}</div>}><MedicineStockWorkspace language={language} languageControl={<LanguageSelect language={language} onChange={setLanguage} compact/>} clinicName={clinicName} userName={account.name} isClinicAdmin={account.role==='clinic_admin'} canCreate={canAccess('medicineStock','create')} canUpdate={canAccess('medicineStock','update')} canDelete={canAccess('medicineStock','delete')} onBack={()=>chooseView('dashboard')} onSignOut={handleLogout}/></Suspense></WorkspaceModuleBoundary>;

  return (
    <div className="clinic-app">
      {mobileMenuOpen && <button className="mobile-backdrop" aria-label={tr("Fermer le menu")} onClick={() => setMobileMenuOpen(false)} />}
      <aside className={`sidebar${mobileMenuOpen ? " sidebar-open" : ""}`}>
        <a className="clinic-brand" href="#" onClick={(event) => { event.preventDefault(); chooseView("dashboard"); }}>
          <span className="clinic-brand-mark"><span /></span>
          <span className="clinic-brand-name">Hospe<span>lyvia</span><small>{tr("Le parcours de soins connecté")}</small></span>
        </a>
        <button className="sidebar-public-link" type="button" onClick={returnToPublicSite}>{tr("Voir le site public")} <Icon name="arrow" size={15} /></button>

        <div className="sidebar-clinic">
          <span className="clinic-avatar">{clinicProfile.logoData ? <img src={clinicProfile.logoData} alt="" /> : getInitials(clinicName)}</span>
          <span><strong>{clinicName}</strong><small>{tr("Établissement principal")}</small></span>
          <span className="clinic-switch">⌄</span>
        </div>

        {!demoMode && subscription && <div className="clinic-subscription-info"><strong>{tr(subscriptionPlans.find(plan => plan.id === subscription.plan)!.label)}</strong><br />{tr("Valable jusqu’au")} {subscription.endsOn.split("-").reverse().join("/")}</div>}
        <div className="nav-caption">{tr("ESPACE DE TRAVAIL")}</div>
        <nav className="side-nav" aria-label={tr("Navigation principale")}>
          {navItems.filter((item) => (item.id === "patients" ? canBrowsePatients : canAccess(item.id, "read")) && (item.id !== "records" || canBrowsePatients)).map((item) => (
            <button key={item.id} className={`nav-link${view === item.id ? " active" : ""}`} onClick={() => chooseView(item.id)}>
              <Icon name={item.icon} size={19} /><span>{tr(item.label)}</span>
              {item.id === "appointments" && appointments.filter((appointment) => appointment.status === "scheduled" || appointment.status === "confirmed").length > 0 && <span className="nav-count">{appointments.filter((appointment) => appointment.status === "scheduled" || appointment.status === "confirmed").length}</span>}
            </button>
          ))}
          {account?.role === "clinic_admin" && <button className={`nav-link${view === "users" ? " active" : ""}`} onClick={() => chooseView("users")}><Icon name="users" size={19} /><span>{tr("Utilisateurs et accès")}</span></button>}
        </nav>

        <div className="workflow-nav">
          <div className="nav-caption">{tr("PARCOURS DE SOINS")}</div>
          {workflowSections.map((section) => {
            const availableModules = section.modules.filter((module) => canAccess(module.id === "hospitalRooms" ? "hospitalization" : module.id, "read") && (module.id !== "consultationReport" || canBrowsePatients));
            if (!availableModules.length) return null;
            const expanded = expandedWorkflow === section.label;
            return (
              <div className="workflow-group" key={section.label}>
                <button className={`workflow-group-toggle${expanded ? " expanded" : ""}`} aria-expanded={expanded} onClick={() => setExpandedWorkflow((current) => current === section.label ? null : section.label)}>
                  <span>{tr(section.label)}</span><span className="workflow-chevron">⌄</span>
                </button>
                {expanded && <div className="workflow-submenu">
                  {availableModules.flatMap((module) => module.id === "invoicePayment" ? ([{id:"tariffs" as const,label:"Configurer les tarifs de la clinique"},{id:"new" as const,label:"Nouvelle facture"},{id:"list" as const,label:"Factures et paiements"},{id:"companies" as const,label:"Entreprises et tiers payant"}].filter(item=>item.id!=="new"||canAccess("invoicePayment","create")).map(item=><button key={item.id} className={`workflow-link${view==="invoicePayment"&&invoiceSection===item.id?" active":""}`} aria-current={view==="invoicePayment"&&invoiceSection===item.id?"page":undefined} onClick={()=>{setInvoiceSection(item.id);chooseView("invoicePayment");}}><Icon name="invoice" size={16}/><span>{tr(item.label)}</span></button>)) : (
                    <button key={module.id} className={`workflow-link${view === module.id ? " active" : ""}`} aria-current={view === module.id ? "page" : undefined} onClick={() => chooseView(module.id)}>
                      <Icon name={module.icon} size={16} /><span>{tr(module.label)}</span>
                    </button>
                  ))}
                </div>}
              </div>
            );
          })}
        </div>

        <div className="sidebar-bottom">
          <div className="nav-caption">{tr("PRÉFÉRENCES")}</div>
          {account?.role === "clinic_admin" && !demoMode && <button className={`nav-link${view === "subscription" ? " active" : ""}`} onClick={() => chooseView("subscription")}><Icon name="calendar" size={19} /><span>{tr("Mon abonnement")}</span>{subscriptionIsNearEnd && <span className="nav-count">!</span>}</button>}
          {account?.role === "clinic_admin" && <button className={`nav-link${view === "settings" ? " active" : ""}`} onClick={() => chooseView("settings")}><Icon name="settings" size={19} /><span>{tr("Paramètres")}</span></button>}
          <div className="sidebar-help"><span className="help-mark">?</span><strong>{tr("Besoin d’aide ?")}</strong><p>{tr("Notre équipe est là pour vous.")}</p><button onClick={() => setSupportOpen(true)}>{tr("Contacter le support")} <Icon name="arrow" size={14} /></button></div>
          <button className="profile-card" onClick={() => {
            if (demoMode) return;
            alert(`${tr("Connecté en tant que")} ${account?.name ?? ""}.`);
          }}>
            <span className="avatar avatar-doctor">{getInitials(demoMode ? "Démo" : account?.name ?? "")}</span><span className="profile-text"><strong>{demoMode ? tr("Espace de démonstration") : account?.name}</strong><small>{tr(demoMode ? "Mode démonstration" : account?.role === "clinic_user" ? "Utilisateur clinique" : "Administrateur clinique")}</small></span><Icon name="more" size={17} />
          </button>
          <button className="nav-link" onClick={demoMode ? () => { setWorkspaceEntered(false); setAccessMode("login"); } : handleLogout}><Icon name="logout" size={18} /><span>{tr(demoMode ? "Se connecter" : "Se déconnecter")}</span></button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <button className="mobile-menu-button" aria-label={tr("Ouvrir le menu")} onClick={() => setMobileMenuOpen(true)}><span /><span /><span /></button>
          <div className="breadcrumb"><span>Hospelyvia</span><Icon name="chevron" size={14} /><strong>{pageTitle}</strong></div>
          <div className="topbar-actions">
            {canBrowsePatients && <label className="global-search"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Rechercher un patient...")} aria-label={tr("Rechercher un patient")} /><kbd>⌘ K</kbd></label>}
            <LanguageSelect language={language} onChange={setLanguage} compact />
            <div className="notification-menu">
              <button
                className={`notification-button${hasPendingVitalsAlert && !vitalsAlertAcknowledged ? " notification-button-alarm" : ""}`}
                aria-label={tr(hasPendingVitalsAlert ? "Alerte de prélèvement — ouvrir les notifications" : "Notifications")}
                aria-expanded={notificationsOpen}
                aria-haspopup="true"
                onClick={() => setNotificationsOpen((open) => { const next = !open; if (next && hasPendingVitalsAlert) setVitalsAlertAcknowledged(true); return next; })}
              >
                <Icon name="bell" size={19} />
                {notificationTotal > 0 && <i />}
                {notificationTotal > 0 && <span className="notification-count">{notificationTotal}</span>}
              </button>
              {notificationsOpen && <section className="notification-panel" aria-label={tr("Tâches à effectuer")}>
                <div className="notification-panel-heading">
                  <strong>{tr("Tâches à effectuer")}</strong>
                  {notificationTotal > 0 && <span>{notificationTotal}</span>}
                </div>
                {subscriptionIsNearEnd && <button className="notification-task" onClick={() => { setNotificationsOpen(false); chooseView("subscription"); }}><span className="notification-task-count">!</span><span><strong>{tr("Abonnement à renouveler")}</strong><small>{tr("Fin de validité")} : {subscription?.endsOn.split("-").reverse().join("/")}</small></span><Icon name="chevron" size={15} /></button>}
                {notificationsError
                  ? <p className="notification-empty">{tr("Impossible de charger les tâches. Réessayez.")}</p>
                  : notificationTasks.length === 0
                    ? !subscriptionIsNearEnd && <p className="notification-empty">{tr("Aucune tâche en attente.")}</p>
                    : <div className="notification-task-list">{notificationTasks.map((task) => {
                      const title = task.kind === "consultation" ? "Consultation en attente"
                        : task.kind === "appointment" ? "Rendez-vous à traiter" : task.kind === "vitals" ? "Prélèvements à effectuer" : task.kind === "pharmacy" ? "Médicaments à délivrer" : "Invitations à suivre";
                      const description = task.kind === "consultation"
                        ? `${task.time ?? ""} · ${task.patientName ?? ""}${task.reason ? ` — ${task.reason}` : ""}`
                        : task.kind === "appointment"
                          ? `${task.count} ${tr("rendez-vous aujourd’hui")} · ${tr("Prochain")} ${task.time ?? ""}`
                          : task.kind === "vitals" ? `${task.count} ${tr("demande(s) de constantes à traiter")}` : task.kind === "pharmacy" ? `${task.count} ${tr("ligne(s) de prescription à servir")}` : `${task.count} ${tr("invitation(s) en attente d’acceptation")}`;
                      return <button
                        key={task.id}
                        className={`notification-task${task.kind === "vitals" ? " notification-task-urgent" : ""}`}
                        onClick={() => {
                          setNotificationsOpen(false);
                          if (task.view === "appointments") setAppointmentDate(getLocalDateString());
                          chooseView(task.view);
                        }}
                      >
                        <span className="notification-task-count">{task.count}</span>
                        <span><strong>{tr(title)}</strong><small>{description}</small></span>
                        <Icon name="chevron" size={15} />
                      </button>;
                    })}</div>}
              </section>}
            </div>
            <span className="topbar-divider" />
            <button className="topbar-user" onClick={() => alert(`${tr("Connecté en tant que")} ${account?.name ?? "Dr. Claire Moreau"}.`)}><span className="avatar avatar-doctor">{getInitials(account?.name ?? "Claire Moreau")}</span><span><strong>{account?.name ?? "Dr. Moreau"}</strong><small>{tr(account?.role === "clinic_user" ? "Utilisateur clinique" : "Administrateur clinique")}</small></span><span className="user-caret">⌄</span></button>
          </div>
        </header>

        <main className="main-content" ref={mainContentRef} tabIndex={-1} aria-busy={false}>
          {account?.role === "clinic_admin" && !demoMode && <ClinicSubscriptionWarning subscription={subscription} language={language} onOpen={() => chooseView("subscription")} />}
          {selectedPatient ? <section className="patient-file-page">
            <header className="patient-file-heading no-print"><div><span>{tr("DOSSIER MÉDICAL COMPLET")}</span><h1>{selectedPatient.name}</h1><p>{tr("Patient · Dossier #")}{selectedPatient.id} · {tr(selectedPatient.status)}</p></div><div><button type="button" className="secondary-button" onClick={() => setSelectedPatient(null)}>← {tr("Retour au répertoire")}</button><button type="button" className="primary-button" onClick={() => window.print()}><Icon name="file" size={16} />{tr("Imprimer la fiche")}</button></div></header>
            <div className="patient-file-paper-heading"><strong>{clinicName}</strong><span>{tr("Fiche complète du patient")}</span><small>{tr("Générée le")} {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date())}</small></div>
            <section className="panel patient-file-identity"><div className="patient-file-identity-title"><span className={`avatar avatar-large avatar-${selectedPatient.color}`}>{getInitials(selectedPatient.name)}</span><div><h2>{selectedPatient.name}</h2><p>{tr("Dossier patient")} #{selectedPatient.id} · {selectedPatient.gender} · {selectedPatient.entityName ?? tr("Privé")}</p></div><span className={`status-badge status-${selectedPatient.status === "À revoir" ? "review" : selectedPatient.status === "Nouveau" ? "new" : "follow"}`}><i />{tr(selectedPatient.status)}</span></div><div className="patient-file-facts"><div><small>{tr("Date de naissance")}</small><strong>{selectedPatient.birthDate ? formatPatientDate(language, selectedPatient.birthDate) : tr("Non renseignée")}</strong></div><div><small>{tr("Téléphone")}</small><strong>{selectedPatient.phone || tr("Non renseigné")}</strong></div><div><small>{tr("Adresse")}</small><strong>{selectedPatient.address || tr("Non renseignée")}</strong></div><div><small>{tr("Profession · État civil")}</small><strong>{[selectedPatient.profession, selectedPatient.maritalStatus].filter(Boolean).join(" · ") || tr("Non renseignés")}</strong></div><div><small>{tr("Relations familiales")}</small><strong>{selectedPatient.relationships?.map((relation) => `${relation.name} (${tr(relation.type === "parent" ? "Parent" : relation.type === "child" ? "Enfant" : "Conjoint(e)")})`).join(", ") || tr("Aucune relation renseignée")}</strong></div><div><small>{tr("Empreinte digitale")}</small><strong>{selectedPatient.hasFingerprint ? tr("Gabarit enregistré") : tr("Aucune empreinte")}</strong></div></div><p className="journey-antecedent"><b>{tr("Antécédents")} :</b> {selectedPatient.antecedent || tr("Aucun antécédent renseigné")}</p></section>
            <Suspense fallback={<div className="journey-panel">{tr("Chargement du parcours patient…")}</div>}><PatientJourneyPanel patientId={selectedPatient.id} language={language} demoMode={demoMode} /></Suspense>
            {(canAccess("patients", "delete") || canAccess("patients", "update")) && <div className="detail-actions no-print">{canAccess("patients", "delete") && <button className="cancel-button" onClick={() => removePatient(selectedPatient)}><Icon name="trash" size={16} />{tr("Supprimer")}</button>}{canAccess("patients", "update") && <button className="primary-button" onClick={() => openEditPatient(selectedPatient)}><Icon name="edit" size={16} />{tr("Modifier le dossier")}</button>}</div>}
          </section> : <>
          {notificationTasks.some((task) => task.kind === "vitals") && canAccess("vitalsIntake", "read") && <button type="button" className="vitals-urgent-banner" role="alert" onClick={() => chooseView("vitalsIntake")}><span className="vitals-urgent-pulse"><Icon name="pulse" size={19} /></span><span><strong>{tr("ALERTE — constantes à prélever")}</strong><small>{notificationTasks.find((task) => task.kind === "vitals")?.count} {tr("demande(s) médecin en attente · ouvrir la file maintenant")}</small></span><span className="vitals-urgent-open">{tr("Traiter l’alerte")} →</span></button>}
          {view === "dashboard" && (
            <>
              <section className="welcome-row">
                <div><div className="date-label"><span className="date-dot" />{todayLabel}</div><h1>{tr("Bonjour")}{dashboardGreetingName ? `, ${dashboardGreetingName}` : ""} <span>👋</span></h1><p>{tr("Voici ce qui se passe dans votre clinique aujourd’hui.")}</p></div>
                {canAccess("patients", "create") && <button className="primary-button" onClick={openNewPatient}><Icon name="plus" size={18} />{tr("Nouveau patient")}</button>}
              </section>

              {!demoMode&&canAccess("invoicePayment","read")&&<Suspense fallback={<div className="panel consultation-loading" role="status">{tr("Chargement de la situation des entreprises…")}</div>}><CompanyFinancialDashboard language={language} onManage={()=>{setInvoiceSection("companies");chooseView("invoicePayment");}}/></Suspense>}

              {canAccess("appointments", "read") && <section className="panel performance-panel">
                <div className="panel-heading performance-heading"><div><span className="hospital-section-kicker">{tr("SUIVI D’ACTIVITÉ")}</span><h2>{tr("Performance des rendez-vous")}</h2><p>{tr("Indicateurs calculés sur la période sélectionnée.")}</p></div><div className="performance-filters"><button type="button" className="secondary-button" onClick={() => { const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 6); setPerformanceFrom(getLocalDateString(from)); setPerformanceTo(getLocalDateString(to)); }}>{tr("7 derniers jours")}</button><button type="button" className="secondary-button" onClick={() => { const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 29); setPerformanceFrom(getLocalDateString(from)); setPerformanceTo(getLocalDateString(to)); }}>{tr("30 derniers jours")}</button><label>{tr("Du")}<input type="date" value={performanceFrom} max={performanceTo} onChange={(event) => setPerformanceFrom(event.target.value)} /></label><label>{tr("Au")}<input type="date" value={performanceTo} min={performanceFrom} onChange={(event) => setPerformanceTo(event.target.value)} /></label></div></div>
                {performanceNotice && <p className="access-notice" role="alert">{tr(performanceNotice)}</p>}
                <div className="performance-metrics" aria-live="polite">
                  <article><small>{tr("RENDEZ-VOUS")}</small><strong>{performanceLoading ? "—" : performanceTotals.total}</strong><span>{tr("Programmés sur la période")}</span></article>
                  <article><small>{tr("RÉALISÉS")}</small><strong>{performanceLoading ? "—" : performanceTotals.completed}</strong><span>{performanceRate}% {tr("de réalisation hors annulations")}</span></article>
                  <article><small>{tr("À VENIR")}</small><strong>{performanceLoading ? "—" : performanceTotals.pending}</strong><span>{tr("Planifiés ou confirmés")}</span></article>
                  <article><small>{tr("ABSENCES / ANNULATIONS")}</small><strong>{performanceLoading ? "—" : performanceTotals.noShow + performanceTotals.cancelled}</strong><span>{performanceTotals.noShow} {tr("absent(s)")} · {performanceTotals.cancelled} {tr("annulé(s)")}</span></article>
                </div>
              </section>}

              <section className="metric-grid" aria-label={tr("Indicateurs de la clinique")}>
                {canBrowsePatients && <article className="metric-card"><div className="metric-top"><span>{tr("Patients affectés")}</span><span className="metric-icon metric-blue"><Icon name="users" size={19} /></span></div><div className="metric-number">{patients.length}</div><div className="metric-foot"><span>{tr("Dossiers accessibles")}</span><span className="sparkline spark-blue">▂▃▂▅▄▆▅█</span></div></article>}
                {canAccess("appointments", "read") && <article className="metric-card"><div className="metric-top"><span>{tr("Rendez-vous aujourd’hui")}</span><span className="metric-icon metric-cyan"><Icon name="calendar" size={19} /></span></div><div className="metric-number">{String(appointments.length).padStart(2, "0")}</div><div className="metric-foot"><span>{appointments.filter((appointment) => appointment.status === "scheduled" || appointment.status === "confirmed").length} {tr("à venir")}</span><span className="sparkline spark-cyan">▂▄▃▅▆▄▇█</span></div></article>}
                {canAccess("appointments", "read") && <article className="metric-card"><div className="metric-top"><span>{tr("Consultations réalisées")}</span><span className="metric-icon metric-violet"><Icon name="pulse" size={19} /></span></div><div className="metric-number">{appointments.filter((appointment) => appointment.status === "completed").length}</div><div className="metric-foot"><span>{tr("Cette semaine")}</span><span className="sparkline spark-violet">▂▃▅▄▆▅▇█</span></div></article>}
                {canBrowsePatients && <article className="metric-card"><div className="metric-top"><span>{tr("À suivre")}</span><span className="metric-icon metric-orange"><Icon name="heart" size={19} /></span></div><div className="metric-number">{patients.filter((patient) => patient.status === "À revoir").length}<span className="metric-alert">{tr("Nécessitent une attention")}</span></div><div className="metric-foot"><span>{tr("Patients en attente de suivi")}</span><span className="sparkline spark-orange">▅▃▅▂▄▆▅█</span></div></article>}
                {canAccess("hospitalization", "read") && <button type="button" className="metric-card hospitalization-metric" onClick={() => chooseView("hospitalization")}><div className="metric-top"><span>{tr("Séjours en cours")}</span><span className="metric-icon metric-violet"><Icon name="bed" size={19} /></span></div><div className="metric-number">{activeHospitalizationCount === null ? "—" : String(activeHospitalizationCount).padStart(2, "0")}</div><div className="metric-foot"><span>{tr("Voir les hospitalisations")}</span><span className="sparkline spark-violet">▂▄▃▅▆▄▇█</span></div></button>}
              </section>

              {canAccess("appointments", "read") && <section className="dashboard-grid">
                <article className="panel activity-panel">
                  <div className="panel-heading"><div><h2>{tr("Activité des rendez-vous")}</h2><p>{formatPatientDate(language, performanceFrom)} — {formatPatientDate(language, performanceTo)}</p></div></div>
                  {performanceLoading ? <p className="consultation-muted">{tr("Chargement des indicateurs…")}</p> : !appointmentPerformance?.days.length ? <div className="appointment-empty">{tr("Aucune donnée sur cette période.")}</div> : <div className="performance-chart" role="img" aria-label={tr("Rendez-vous réalisés par jour sur la période filtrée")}>{appointmentPerformance.days.map((day) => <div className="performance-chart-day" key={day.date} title={`${day.completed} / ${day.total}`}><div className="performance-chart-bars"><span className="performance-bar-total" style={{ height: `${Math.max(5, day.total / Math.max(1, ...appointmentPerformance.days.map((item) => item.total)) * 100)}%` }} /><span className="performance-bar-done" style={{ height: `${Math.max(0, day.completed / Math.max(1, ...appointmentPerformance.days.map((item) => item.total)) * 100)}%` }} /></div><strong>{day.completed}</strong><small>{formatPatientDate(language, day.date)}</small></div>)}</div>}
                </article>

                <article className="panel appointments-panel">
                  <div className="panel-heading"><div><h2>{tr("Prochains rendez-vous")}</h2><p>{tr("Votre programme du jour")}</p></div><button className="icon-quiet" aria-label={tr("Plus d’options")}><Icon name="more" size={19} /></button></div>
                  <div className="appointment-list">
                    {appointments.filter((appointment) => appointment.status === "scheduled" || appointment.status === "confirmed").slice(0, 4).map((appointment) => {
                      const patient = patients.find((entry) => entry.id === appointment.patientId);
                      return <button className="appointment-item" key={appointment.id} onClick={() => patient && setSelectedPatient(patient)}>
                        <span className="appointment-time">{appointment.time}<small>{tr(appointment.status === "confirmed" ? "Confirmé" : "Planifié")}</small></span>
                        <span className={`avatar avatar-${patient?.color ?? "cyan"}`}>{getInitials(appointment.patientName)}</span>
                        <span className="appointment-info"><strong>{appointment.patientName}</strong><small>{appointment.specialty}</small></span>
                        <Icon name="chevron" size={15} />
                      </button>;
                    })}
                    {!appointments.length && <div className="appointment-empty">{tr("Aucun rendez-vous pour cette date.")}</div>}
                  </div>
                  <button className="panel-link" onClick={() => chooseView("appointments")}>{tr("Voir tous les rendez-vous")} <Icon name="arrow" size={15} /></button>
                </article>
              </section>}

              {canBrowsePatients && <section className="panel patients-panel">
                <div className="panel-heading patients-panel-heading"><div><h2>{tr("Patients affectés")}</h2><p>{tr("Les dossiers auxquels votre compte peut accéder.")}</p></div><button className="secondary-button" onClick={() => chooseView("patients")}>{tr("Voir tous les patients")} <Icon name="arrow" size={15} /></button></div>
                <PatientTable language={language} patients={filteredPatients.slice(0, 5)} onSelect={openPatientFile} onEdit={openEditPatient} onDelete={removePatient} canEdit={canAccess("patients", "update")} canDelete={canAccess("patients", "delete")} />
              </section>}
            </>
          )}

          {view === "patients" && (
            <>
              <section className="welcome-row page-welcome">
                <div><div className="date-label"><span className="date-dot" />{tr("ESPACE PATIENTS")}</div><h1>{tr("Gestion des patients")}</h1><p>{tr("Consultez les patients qui vous sont affectés et leurs dossiers.")}</p></div>
                <div className="patient-page-actions">{(canAccess("patients", "create") || canAccess("patients", "update") || canAccess("patients", "delete")) && <button className="secondary-button" onClick={() => setManageEntities((open) => !open)}>{tr("Gérer les entités")}</button>}{canAccess("patients", "create") && <button className="primary-button" onClick={openNewPatient}><Icon name="plus" size={18} />{tr("Ajouter un patient")}</button>}</div>
              </section>
              {patientNotice && <div className="access-notice" role="alert">{tr(patientNotice)}</div>}
              {manageEntities && <section className="panel entity-manager">
                <div className="panel-heading"><div><h2>{tr("Entités d’affiliation")}</h2><p>{tr("Associez les patients à leur entreprise. L’entité Privé est obligatoire.")}</p></div></div>
                {canAccess("patients", "create") && <form className="entity-add-form" onSubmit={addEntity}><input aria-label={tr("Nom de l’entité")} value={entityName} onChange={(event) => setEntityName(event.target.value)} placeholder={tr("Nom de l’entreprise (ex. OCC, DGI)")} required maxLength={160} /><button className="secondary-button" type="submit">{tr("Ajouter")}</button></form>}
                {entityNotice && <div className="access-notice" role="alert">{tr(entityNotice)}</div>}
                <div className="entity-list">{entities.map((entity) => <div className="entity-row" key={entity.code}><span><strong>{entity.name}</strong><small>{tr("Code")} : {entity.code}{entity.isDefault ? ` · ${tr("Par défaut")}` : ""}</small></span><div>{!entity.isDefault && <>{canAccess("patients", "update") && <button className="cancel-button" onClick={() => renameEntity(entity)}>{tr("Renommer")}</button>}{canAccess("patients", "delete") && <button className="cancel-button" onClick={() => removeEntity(entity)}>{tr("Supprimer")}</button>}</>}</div></div>)}</div>
              </section>}
              <section className="patient-summary">
                <div><strong>{patients.length}</strong><span>{tr("Patients au total")}</span></div><div><strong>{patients.filter((patient) => patient.status === "Suivi").length}</strong><span>{tr("En suivi régulier")}</span></div><div><strong>{patients.filter((patient) => patient.status === "Nouveau").length}</strong><span>{tr("Nouveaux dossiers")}</span></div>
              </section>
              <section className="panel patients-panel full-patients-panel">
                <div className="panel-heading patients-panel-heading"><div><h2>{tr("Répertoire des patients")}</h2><p>{tr("Consultez les informations et l’historique de vos patients.")}</p></div><label className="table-search"><Icon name="search" size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Nom, e-mail ou téléphone")} /></label></div>
                {FINGERPRINT_SEARCH_ENABLED && (!account || account.role !== "clinic_user" || account.doctorId === null) && <form className="fingerprint-search" onSubmit={submitFingerprintSearch}><label>{tr("Recherche par empreinte (gabarit Base64 fourni par le SDK)")}<input value={fingerprintQuery} onChange={(event) => setFingerprintQuery(event.target.value)} placeholder={tr("Gabarit du lecteur d’empreintes")} /></label><button className="secondary-button" type="submit" disabled={fingerprintSearching || !fingerprintQuery.trim()}>{fingerprintSearching ? tr("Recherche…") : tr("Rechercher par empreinte")}</button><p>{tr("Comparaison exacte du gabarit du SDK ; la capture physique nécessite un lecteur et son SDK compatibles.")}</p></form>}
                <div className="filter-row">{["Tous", "Suivi", "Nouveau", "À revoir"].map((status) => <button key={status} className={`filter-chip${statusFilter === status ? " selected" : ""}`} onClick={() => setStatusFilter(status)}>{tr(status)}{status === "Tous" && <span>{patients.length}</span>}</button>)}</div>
                <PatientTable language={language} patients={latestPatients.slice(0, 20)} onSelect={openPatientFile} onEdit={openEditPatient} onDelete={removePatient} canEdit={canAccess("patients", "update")} canDelete={canAccess("patients", "delete")} />
                <div className="table-footer"><span>{tr("Affichage des")} <strong>{Math.min(latestPatients.length, 20)}</strong> {tr("plus récents")} · {tr("sur")} <strong>{latestPatients.length}</strong></span></div>
              </section>
            </>
          )}

          {view === "appointments" && (
            <>
              <section className="welcome-row page-welcome"><div><div className="date-label"><span className="date-dot" />{formatPatientDate(language, appointmentFrom)} — {formatPatientDate(language, appointmentTo)}</div><h1>{tr("Rendez-vous")}</h1><p>{tr("Le planning des consultations de votre clinique.")}</p></div>{canAccess("appointments", "create") && <button className="primary-button" onClick={openNewAppointment} disabled={loadingAppointmentDoctors || !appointmentDoctors.length}><Icon name="plus" size={18} /><span>{tr("Nouveau rendez-vous")}</span></button>}</section>
              <section className="panel schedule-panel"><div className="panel-heading"><div><h2>{tr("Rendez-vous sur la période")}</h2><p>{appointments.length} {tr("rendez-vous")} · {appointments.filter((appointment) => appointment.status === "scheduled" || appointment.status === "confirmed").length} {tr("à venir")}</p></div><div className="appointment-period-filters"><label>{tr("Période")}<select value={appointmentPeriod} onChange={(event) => chooseAppointmentPeriod(event.target.value as AppointmentPeriod)}><option value="day">{tr("Aujourd’hui")}</option><option value="week">{tr("Semaine en cours")}</option><option value="month">{tr("Mois en cours")}</option><option value="quarter">{tr("Trimestre en cours")}</option><option value="year">{tr("Année en cours")}</option><option value="custom">{tr("Personnalisée")}</option></select></label><label>{tr("Du")}<input type="date" value={appointmentFrom} max={appointmentTo} onChange={(event) => { setAppointmentPeriod("custom"); setAppointmentFrom(event.target.value); }} /></label><label>{tr("Au")}<input type="date" value={appointmentTo} min={appointmentFrom} onChange={(event) => { setAppointmentPeriod("custom"); setAppointmentTo(event.target.value); }} /></label></div></div>
                <nav className="appointment-tabs" role="tablist" aria-label={tr("Filtrer les rendez-vous")}><button type="button" role="tab" aria-selected={appointmentTab === "pending"} className={appointmentTab === "pending" ? "is-active" : ""} onClick={() => setAppointmentTab("pending")}>{tr("Rendez-vous non réalisés")} <span>{pendingAppointments.length}</span></button><button type="button" role="tab" aria-selected={appointmentTab === "completed"} className={appointmentTab === "completed" ? "is-active" : ""} onClick={() => setAppointmentTab("completed")}>{tr("Rendez-vous réalisés")} <span>{completedAppointments.length}</span></button></nav>
                {appointmentDoctorNotice && <div className="access-notice" role="alert">{tr(appointmentDoctorNotice)}</div>}
                {!appointmentDoctorNotice && !loadingAppointmentDoctors && !appointmentDoctors.length && <div className="access-notice" role="alert">{tr("Aucun médecin n’est associé à une spécialité. Ajoutez d’abord le répertoire médical.")}</div>}
                {appointmentNotice && <div className="access-notice" role="alert">{tr(appointmentNotice)}</div>}
                {appointmentLoading && <div className="appointment-empty">{tr("Chargement…")}</div>}
                {!appointmentLoading && !appointments.length && <div className="empty-state"><span><Icon name="calendar" size={24} /></span><strong>{tr("Aucun rendez-vous sur cette période.")}</strong><p>{tr("Créez un rendez-vous pour organiser les consultations.")}</p></div>}
                {!appointmentLoading && appointments.length > 0 && !(appointmentTab === "completed" ? completedAppointments : pendingAppointments).length && <div className="appointment-empty">{tr(appointmentTab === "completed" ? "Aucun rendez-vous réalisé sur cette période." : "Aucun rendez-vous non réalisé sur cette période.")}</div>}
                {!appointmentLoading && (appointmentTab === "completed" ? completedAppointments : pendingAppointments).map((appointment) => {
                  const patient = patients.find((entry) => entry.id === appointment.patientId);
                  const statusLabel = appointment.status === "scheduled" ? "Planifié"
                    : appointment.status === "confirmed" ? "Confirmé"
                      : appointment.status === "completed" ? "Réalisé"
                        : appointment.status === "cancelled" ? "Annulé" : "Absent";
                  const statusClass = appointment.status === "completed" ? "status-done"
                    : appointment.status === "confirmed" ? "status-follow"
                      : appointment.status === "scheduled" ? "status-new" : "status-review";
                  const statusIsFinal = appointment.status === "completed" || appointment.status === "cancelled" || appointment.status === "no_show";
                  return <div key={appointment.id} className="schedule-item schedule-item-row">
                    <span className="schedule-time">{appointment.time}<small>#{appointment.id}</small></span>
                    <span className={`avatar avatar-${patient?.color ?? "cyan"}`}>{getInitials(appointment.patientName)}</span>
                    <span className="schedule-info"><button className="schedule-patient" onClick={() => patient && setSelectedPatient(patient)}><strong>{appointment.patientName}</strong></button><small>{formatPatientDate(language, appointment.date)} · {appointment.time}</small><small>{appointment.specialty} · {appointment.doctor}</small><small>{appointment.reason}</small>{appointment.rescheduledFromId && <small>{tr("Report du rendez-vous")} #{appointment.rescheduledFromId}</small>}{appointment.realizedAt && <small>{tr("Réalisé le")} {appointment.realizedAt.replace("T", " ").slice(0, 16)}</small>}</span>
                    {statusIsFinal || !canAccess("appointments", "update")
                      ? <span className={`status-badge ${statusClass}`}>{tr(statusLabel)}</span>
                      : <select className={`appointment-status ${statusClass}`} aria-label={tr("Statut")} value={appointment.status} disabled={appointmentBusyId === appointment.id} onChange={(event) => {
                          const nextStatus = event.target.value;
                          if (nextStatus === "scheduled" || nextStatus === "confirmed" || nextStatus === "completed" || nextStatus === "cancelled" || nextStatus === "no_show") {
                            void changeAppointmentStatus(appointment, nextStatus);
                          }
                        }}>
                          <option value="scheduled">{tr("Planifié")}</option><option value="confirmed">{tr("Confirmé")}</option><option value="completed">{tr("Réalisé")}</option><option value="cancelled">{tr("Annulé")}</option><option value="no_show">{tr("Absent")}</option>
                        </select>}
                    {!statusIsFinal && canAccess("appointments", "update") && <button className="appointment-edit" aria-label={`${tr("Modifier")} ${appointment.patientName}`} onClick={() => openEditAppointment(appointment)}><Icon name="edit" size={16} /></button>}
                    {!statusIsFinal && canAccess("appointments", "read") && <button type="button" className="appointment-reminder-button" onClick={() => { setAppointmentReminder(appointment); setAppointmentReminderNotice(""); }}><Icon name="bell" size={15} />{tr("Rappel")}</button>}
                    {appointment.status === "no_show" && canAccess("appointments", "update") && <button type="button" className="appointment-reschedule-button" onClick={() => openRescheduleAppointment(appointment)}>{tr("Reporter")}</button>}
                    {canAccess("vitalsIntake", "read") && canAccess("vitalsIntake", "create") && <button type="button" className="vitals-direct-button" onClick={() => { setVitalsTargetPatient({ id: appointment.patientId, name: appointment.patientName, appointmentId: appointment.id }); chooseView("vitalsIntake"); }}><Icon name="pulse" size={15} />{tr("Prélever les signes vitaux")}</button>}
                  </div>;
                })}
              </section>
            </>
          )}

          {view === "records" && (
            <>
              <section className="welcome-row page-welcome"><div><div className="date-label"><span className="date-dot" />{tr("DOSSIERS CONFIDENTIELS")}</div><h1>{tr("Dossiers médicaux")}</h1><p>{tr("Accédez rapidement aux informations de suivi de vos patients.")}</p></div><button className="primary-button" onClick={() => chooseView("patients")}><Icon name="users" size={18} />{tr("Parcourir les patients")}</button></section>
              <section className="record-grid">{patients.slice(0, 6).map((patient) => <button className="record-card" key={patient.id} onClick={() => setSelectedPatient(patient)}><div className="record-card-top"><span className={`avatar avatar-${patient.color}`}>{getInitials(patient.name)}</span><span className="record-doc"><Icon name="file" size={18} /></span></div><strong>{patient.name}</strong><span className="record-reason">{tr(patient.reason)}</span><div className="record-meta"><span>{tr("Dossier #")}{patient.id}</span><span>{formatPatientDate(language, patient.lastVisit)}</span></div></button>)}</section>
            </>
          )}

          {view === "settings" && account?.role === "clinic_admin" && <WorkspaceModuleBoundary onBack={()=>chooseView("dashboard")} retryLabel={tr("Impossible d’afficher les paramètres.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status">{tr("Chargement des paramètres…")}</div>}><ClinicSettingsPage language={language} onOpenProfile={()=>setClinicProfileOpen(true)} onEntitiesChanged={rows=>{setEntities(rows);setPatients(current=>current.map(patient=>({...patient,entityName:rows.find(entity=>entity.code===patient.entityCode)?.name??patient.entityName})));}}/></Suspense></WorkspaceModuleBoundary>}
          {view === "subscription" && account?.role === "clinic_admin" && <ClinicSubscriptionPage language={language} />}
          {view === "users" && account?.role === "clinic_admin" && <ClinicUsersPage language={language} />}

          {selectedWorkflowModule?.id === "consultation" && account
            ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement de la consultation…")}</div>}><ConsultationPage
                language={language}
                doctorId={account?.doctorId ?? null}
                canCreate={canAccess("consultation", "create")}
                canUpdateAntecedent={canAccess("consultation", "update")}
                canRecommendExams={canAccess("examRecommendation", "create")}
                canPrescribe={canAccess("prescription", "create")}
                canReadResults={canAccess("examResults", "read")}
                canRequestVitals={canAccess("consultation", "read") && (account.doctorId !== null || account.role === "clinic_admin")}
              /></Suspense></WorkspaceModuleBoundary>
            : (selectedWorkflowModule?.id === "prescription" || selectedWorkflowModule?.id === "examRecommendation") && account
              ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement des soins…")}</div>}><ConsultationPage
                  language={language} doctorId={account?.doctorId ?? null} canCreate={canAccess("consultation", "create")}
                  canUpdateAntecedent={canAccess("consultation", "update")} canRecommendExams={selectedWorkflowModule.id === "examRecommendation" && canAccess("examRecommendation", "create")}
                  canPrescribe={selectedWorkflowModule.id === "prescription" && canAccess("prescription", "create")} canReadResults={canAccess("examResults", "read")}
                  canRequestVitals={canAccess("consultation", "read") && (account.doctorId !== null || account.role === "clinic_admin")} focusCare={selectedWorkflowModule.id}
                /></Suspense></WorkspaceModuleBoundary>
            : selectedWorkflowModule?.id === "hospitalization" && account
              ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement des hospitalisations…")}</div>}><HospitalizationPage language={language} canCreate={canAccess("hospitalization", "create")} canUpdate={canAccess("hospitalization", "update")} canPrescribe={canAccess("prescription", "create")} onOpenDashboard={() => chooseView("dashboard")} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule?.id === "hospitalRooms" && account
                ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement des chambres…")}</div>}><HospitalRoomsPage language={language} canCreate={canAccess("hospitalization", "create")} onBack={() => chooseView("dashboard")} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule?.id === "pharmacyDelivery" && account
                ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement de la pharmacie…")}</div>}><PharmacyDeliveryPage language={language} canUpdate={canAccess("pharmacyDelivery", "update")} onBack={() => chooseView("dashboard")} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule?.id === "vitalsIntake"
              ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement de la file de prélèvement…")}</div>}><VitalsIntakePage language={language} initialPatient={vitalsTargetPatient} onTargetConsumed={() => setVitalsTargetPatient(null)} onBack={() => chooseView("dashboard")} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule?.id === "examResults" && account
                ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement des résultats de laboratoire…")}</div>}><ExamResultsPage language={language} canUpdate={canAccess("examResults", "update")} onBack={() => chooseView("dashboard")} /></Suspense></WorkspaceModuleBoundary>
              : (selectedWorkflowModule?.id === "maternity" || selectedWorkflowModule?.id === "vitalsMonitoring" || selectedWorkflowModule?.id === "invoicePayment")
                ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement du module…")}</div>}><RemainingModulesPage language={language} module={selectedWorkflowModule.id} invoiceSection={invoiceSection} isClinicAdmin={account?.role==="clinic_admin"} onBillingDirectoryChanged={()=>{void refreshClinicData();}} onInvoiceCreated={()=>setInvoiceSection("list")} canCreate={canAccess("invoicePayment","create")} canUpdate={canAccess("invoicePayment","update")} canDelete={canAccess("invoicePayment","delete")} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule?.id === "consultationReport"
                ? <WorkspaceModuleBoundary key={view} onBack={() => chooseView("dashboard")} retryLabel={tr("Le module n’a pas pu s’afficher. Réessayez ou revenez au tableau de bord.")} backLabel={tr("Retour au tableau de bord")}><Suspense fallback={<div className="panel consultation-loading" role="status" aria-live="polite">{tr("Chargement des rapports…")}</div>}><ConsultationReportPage language={language} patients={patients} demoMode={demoMode} clinicName={clinicName} userName={account?.name ?? "Utilisateur"} availableSections={[
                    ...(canAccess("appointments", "read") ? ["appointments"] : []),
                    ...(canAccess("consultation", "read") ? ["consultations"] : []),
                    ...(canAccess("vitalsMonitoring", "read") || canAccess("vitalsIntake", "read") ? ["vitals"] : []),
                    ...(canAccess("examResults", "read") ? ["exams"] : []),
                    ...(canAccess("prescription", "read") ? ["prescriptions"] : []),
                    ...(canAccess("pharmacyDelivery", "read") ? ["pharmacy"] : []),
                    ...(canAccess("hospitalization", "read") ? ["hospitalizations"] : []),
                    ...(canAccess("maternity", "read") ? ["maternity"] : []),
                    ...(canAccess("invoicePayment", "read") ? ["invoices"] : []),
                  ]} /></Suspense></WorkspaceModuleBoundary>
              : selectedWorkflowModule && <WorkflowModulePage language={language} module={selectedWorkflowModule} onBack={() => chooseView("dashboard")} />}

          </>}
          <footer className="app-footer no-print"><span>© {CURRENT_YEAR} {tr("Hospelyvia — Gestion médicale simplifiée")}</span><span><i /> {tr(demoMode ? "Données de démonstration · Interface sécurisée" : "Données cliniques de votre établissement")}</span></footer>
        </main>
      </div>

      {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}><section className="modal-card patient-modal" role="dialog" aria-modal="true" aria-labelledby="patient-modal-title">
        <div className="modal-heading"><div><span className="modal-kicker">{tr("DOSSIER PATIENT")}</span><h2 id="patient-modal-title">{editing ? tr("Modifier le patient") : tr("Ajouter un patient")}</h2><p>{tr("Renseignez les informations administratives et familiales.")}</p></div><button className="modal-close" aria-label={tr("Fermer")} onClick={() => setFormOpen(false)}><Icon name="close" size={19} /></button></div>
        <form className="patient-form" onSubmit={savePatient}>
          {patientNotice && <div className="access-notice" role="alert">{tr(patientNotice)}</div>}
          <label>{tr("Nom complet")}<input autoFocus required maxLength={180} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={tr("Ex. : Marie Dupont")} /></label>
          <div className="form-row"><label>{tr("Sexe")}<select value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })}><option value="Femme">{tr("Femme")}</option><option value="Homme">{tr("Homme")}</option><option value="Autre">{tr("Autre")}</option><option value="Non renseigné">{tr("Non renseigné")}</option></select></label><label>{tr("Date de naissance")}<input type="date" value={form.birthDate} onChange={(event) => setForm({ ...form, birthDate: event.target.value })} /></label></div>
          <div className="form-row"><label>{tr("Téléphone")}<input type="tel" maxLength={40} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label><label>{tr("Adresse")}<input maxLength={255} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label></div>
          <label>{tr("Adresse e-mail (facultative)")}<input type="email" maxLength={254} autoComplete="email" value={form.email} onChange={event=>setForm({...form,email:event.target.value})}/></label>
          <div className="form-row"><label>{tr("Catégorie")}<select value={form.category} onChange={event=>setForm({...form,category:event.target.value})}><option value="">Sélectionner une catégorie</option>{form.category&&!PATIENT_CATEGORIES.some(([label])=>label===form.category)&&<option value={form.category}>{form.category} (ancienne catégorie)</option>}{PATIENT_CATEGORIES.map(([label,description])=><option key={label} value={label}>{label} — {description}</option>)}</select></label><label>{tr("Lieu de naissance")}<input maxLength={160} value={form.birthPlace} onChange={(event) => setForm({ ...form, birthPlace: event.target.value })} /></label></div>
          <div className="form-row"><label>{tr("Entité d’affiliation")}<select required value={form.entityCode} onChange={(event) => setForm({ ...form, entityCode: Number(event.target.value) })}>{entities.map((entity) => <option key={entity.code} value={entity.code}>{entity.name}</option>)}</select></label><label>{tr("Profession")}<input maxLength={140} value={form.profession} onChange={(event) => setForm({ ...form, profession: event.target.value })} /></label></div>
          <label>{tr("État civil")}<input maxLength={60} value={form.maritalStatus} onChange={(event) => setForm({ ...form, maritalStatus: event.target.value })} placeholder={tr("Célibataire, marié(e), etc.")} /></label>
          <label>{tr("Antécédents")}<textarea rows={3} maxLength={20_000} value={form.antecedent} onChange={(event) => setForm({ ...form, antecedent: event.target.value })} /></label>
          <fieldset className="patient-relations"><legend>{tr("Relations familiales")}</legend><div className="form-row"><label>{tr("Patient lié")}<SuggestionInput type="search" value={relationSearch} placeholder="Nom ou N° dossier" onValueChange={(value) =>{setRelationSearch(value);const match=patients.find(p=>p.id!==editing?.id&&(value===String(p.id)||value===p.name+' · #'+p.id));setRelationPatientId(match?String(match.id):'');}}>{patients.filter(p=>p.id!==editing?.id&&(!relationSearch|| (p.name+' #'+p.id).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(relationSearch.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()))).slice(0,30).map(p=><option key={p.id} value={p.name+' · #'+p.id}/>)}</SuggestionInput></label><label>{tr("Lien")}<select value={relationType} onChange={(event) => setRelationType(event.target.value as PatientRelation["type"])}><option value="parent">{tr("Parent")}</option><option value="child">{tr("Enfant")}</option><option value="spouse">{tr("Conjoint(e)")}</option></select></label></div><button type="button" className="secondary-button" onClick={addPatientRelation} disabled={!relationPatientId}>{tr("Ajouter la relation")}</button>{form.relationships.map((relation) => <div className="relation-row" key={relation.patientId}><span>{patients.find((patient) => patient.id === relation.patientId)?.name ?? `#${relation.patientId}`} · {tr(relation.type === "parent" ? "Parent" : relation.type === "child" ? "Enfant" : "Conjoint(e)")}</span><button type="button" className="cancel-button" onClick={() => setForm((current) => ({ ...current, relationships: current.relationships.filter((entry) => entry.patientId !== relation.patientId) }))}>{tr("Retirer")}</button></div>)}</fieldset>
          {FINGERPRINT_SEARCH_ENABLED&&<fieldset className="fingerprint-field"><legend>{tr("Empreinte digitale")}</legend>
            <p className="profile-help">{tr("La capture utilise le connecteur SDK du lecteur. Le gabarit est chiffré sur le serveur ; aucune image brute n’est conservée.")}</p>
            {editing?.hasFingerprint && <label className="checkbox-label"><input type="checkbox" checked={form.removeFingerprint} onChange={(event) => setForm({ ...form, removeFingerprint: event.target.checked, fingerprintTemplate: "" })} />{tr("Supprimer l’empreinte enregistrée")}</label>}
            {!form.removeFingerprint && <>
              <div className="fingerprint-capture-actions"><button type="button" className="secondary-button" disabled={fingerprintCapturing} onClick={() => void capturePatientFingerprint()}>{fingerprintCapturing ? tr("Capture en cours…") : tr("Capturer avec le lecteur")}</button><span className={typeof window !== "undefined" && window.eClinicFingerprint ? "fingerprint-reader-ready" : "fingerprint-reader-missing"}>{typeof window !== "undefined" && window.eClinicFingerprint ? tr("Connecteur SDK connecté") : typeof window !== "undefined" && window.isSecureContext && "PublicKeyCredential" in window ? tr("Windows Hello confirme l’utilisateur, sans exposer son gabarit") : tr("Connecteur SDK requis")}</span></div>
              {fingerprintCaptureNotice && <p className="fingerprint-capture-notice" role="status">{tr(fingerprintCaptureNotice)}</p>}
              <label>{tr("Gabarit du SDK (saisie manuelle)")}<textarea rows={2} autoComplete="off" value={form.fingerprintTemplate} onChange={(event) => setForm({ ...form, fingerprintTemplate: event.target.value })} placeholder={editing?.hasFingerprint ? tr("Gabarit enregistré ; laissez vide pour le conserver") : tr("Gabarit Base64")} /></label>
              {form.fingerprintTemplate.trim() && <label className="checkbox-label"><input type="checkbox" checked={form.fingerprintConsent} onChange={(event) => setForm({ ...form, fingerprintConsent: event.target.checked })} />{tr("Le patient consent à l’enregistrement de son gabarit biométrique.")}</label>}
            </>}
          </fieldset>}
          <div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setFormOpen(false)}>{tr("Annuler")}</button><button type="submit" className="primary-button">{editing ? tr("Enregistrer") : tr("Créer le dossier")}<Icon name="arrow" size={16} /></button></div>
        </form></section></div>}

      {appointmentFormOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !appointmentSaving) setAppointmentFormOpen(false); }}><section className="modal-card appointment-modal" role="dialog" aria-modal="true" aria-labelledby="appointment-modal-title">
        <div className="modal-heading"><div><span className="modal-kicker">{tr("PLANNING CLINIQUE")}</span><h2 id="appointment-modal-title">{appointmentRescheduling ? tr("Reporter le rendez-vous") : appointmentEditing ? tr("Modifier le rendez-vous") : tr("Nouveau rendez-vous")}</h2><p>{appointmentRescheduling ? `${tr("Le rendez-vous absent")} #${appointmentRescheduling.id} ${tr("sera conservé dans l’historique ; saisissez la nouvelle date et l’heure.")}` : tr("Associez un patient et un médecin ; sa spécialité est reprise automatiquement.")}</p></div><button className="modal-close" aria-label={tr("Fermer")} onClick={() => setAppointmentFormOpen(false)}><Icon name="close" size={19} /></button></div>
        <form className="patient-form" onSubmit={saveAppointment}>
          {appointmentNotice && <div className="access-notice" role="alert">{tr(appointmentNotice)}</div>}
          {appointmentDoctorNotice && <div className="access-notice" role="alert">{tr(appointmentDoctorNotice)}</div>}
          <label>{tr("Patient")}<div className="appointment-patient-search" onBlur={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setAppointmentPatientSearchOpen(false);
          }}>
            <input
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={appointmentPatientSearchOpen}
              aria-controls="appointment-patient-options"
              autoComplete="off"
              required
              value={appointmentPatientQuery}
              placeholder={tr("Rechercher par nom ou numéro de dossier")}
              onFocus={() => setAppointmentPatientSearchOpen(true)}
              onChange={(event) => {
                setAppointmentPatientQuery(event.target.value);
                setAppointmentForm((current) => ({ ...current, patientId: "" }));
                setAppointmentPatientSearchOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setAppointmentPatientSearchOpen(false);
                if (event.key === "Enter" && appointmentPatientSearchOpen && appointmentPatientMatches.length) {
                  event.preventDefault();
                  const patient = appointmentPatientMatches[0];
                  setAppointmentForm((current) => ({ ...current, patientId: String(patient.id) }));
                  setAppointmentPatientQuery(`${patient.name} · #${patient.id}`);
                  setAppointmentPatientSearchOpen(false);
                }
              }}
            />
            {appointmentPatientSearchOpen && <div className="appointment-patient-options" id="appointment-patient-options" role="listbox">
              {appointmentPatientMatches.length ? appointmentPatientMatches.map((patient) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={appointmentForm.patientId === String(patient.id)}
                  key={patient.id}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setAppointmentForm((current) => ({ ...current, patientId: String(patient.id) }));
                    setAppointmentPatientQuery(`${patient.name} · #${patient.id}`);
                    setAppointmentPatientSearchOpen(false);
                  }}
                >{patient.name}<small>#{patient.id}</small></button>
              )) : <p>{tr("Aucun patient ne correspond à cette recherche.")}</p>}
            </div>}
          </div></label>
          <div className="form-row"><label>{tr("Date")}<input type="date" required value={appointmentForm.date} onChange={(event) => setAppointmentForm({ ...appointmentForm, date: event.target.value })} /></label><label>{tr("Heure")}<input type="time" required value={appointmentForm.time} onChange={(event) => setAppointmentForm({ ...appointmentForm, time: event.target.value })} /></label></div>
          <label>{tr("Service / spécialité")}<select required value={selectedAppointmentDoctor?appointmentServiceKey(selectedAppointmentDoctor):""} onChange={event=>{const service=appointmentServices.find(item=>item.key===event.target.value);const doctor=service?.doctors.find(item=>String(item.id)===appointmentForm.doctorId)??service?.doctors[0];setAppointmentForm({...appointmentForm,doctorId:doctor?String(doctor.id):""});}} disabled={loadingAppointmentDoctors || !appointmentServices.length}><option value="">{tr(loadingAppointmentDoctors ? "Chargement des services…" : "Sélectionner un service")}</option>{appointmentServices.map(service=><option key={service.key} value={service.key}>{service.name}</option>)}</select><small>{tr("Le rendez-vous est affecté à un médecin du service sélectionné.")}</small></label>
          <label>{tr("Motif de consultation")}<textarea required rows={3} maxLength={500} value={appointmentForm.reason} onChange={(event) => setAppointmentForm({ ...appointmentForm, reason: event.target.value })} /></label>
          <div className="modal-actions"><button type="button" className="cancel-button" onClick={() => { setAppointmentFormOpen(false); setAppointmentRescheduling(null); }} disabled={appointmentSaving}>{tr("Annuler")}</button><button type="submit" className="primary-button" disabled={appointmentSaving || loadingAppointmentDoctors || !patients.length || !appointmentDoctors.length}>{appointmentSaving ? tr("Enregistrement…") : appointmentRescheduling ? tr("Confirmer le report") : appointmentEditing ? tr("Enregistrer") : tr("Créer le rendez-vous")}<Icon name="arrow" size={16} /></button></div>
        </form></section></div>}

      {appointmentReminder && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAppointmentReminder(null); }}><section className="modal-card appointment-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="appointment-reminder-title"><div className="modal-heading"><div><span className="modal-kicker">{tr("RAPPEL DE RENDEZ-VOUS")}</span><h2 id="appointment-reminder-title">{tr("Préparer un rappel")}</h2><p>{appointmentReminder.patientName} · {formatPatientDate(language, appointmentReminder.date)} · {appointmentReminder.time}</p></div><button className="modal-close" aria-label={tr("Fermer")} onClick={() => setAppointmentReminder(null)}><Icon name="close" size={19} /></button></div><label className="appointment-reminder-message">{tr("Texte à vérifier par l’équipe")}<textarea readOnly rows={4} value={appointmentReminderText} /></label><p className="appointment-reminder-help">{tr("Copiez le brouillon puis vérifiez le destinataire et le canal dans l’outil de votre établissement.")}</p>{appointmentReminderNotice && <div className="access-notice" role="status">{appointmentReminderNotice}</div>}<div className="modal-actions appointment-reminder-actions"><button type="button" className="primary-button" onClick={() => { void navigator.clipboard?.writeText(appointmentReminderText).then(() => setAppointmentReminderNotice(tr("Brouillon copié."))).catch(() => setAppointmentReminderNotice(tr("Copiez le texte manuellement."))); }}>{tr("Copier le brouillon")}</button><button type="button" className="cancel-button" onClick={() => setAppointmentReminder(null)}>{tr("Fermer")}</button></div></section></div>}

      {supportOpen && <SupportPanel onClose={()=>setSupportOpen(false)}/>}
      {clinicProfileOpen && <ClinicProfileDialog language={language} profile={clinicProfile} onClose={() => setClinicProfileOpen(false)} onSaved={(profile) => { setClinicProfile(profile); setClinicName(profile.name); setClinicProfileOpen(false); }} />}

    </div>
  );
}

function PatientTable({ patients, language, onSelect, onEdit, onDelete, canEdit, canDelete }: { patients: Patient[]; language: Language; onSelect: (patient: Patient) => void; onEdit: (patient: Patient) => void; onDelete: (patient: Patient) => void; canEdit: boolean; canDelete: boolean }) {
  const tr = (source: string) => translate(language, source);
  if (!patients.length) return <div className="empty-state"><span><Icon name="users" size={24} /></span><strong>{tr("Aucun patient trouvé")}</strong><p>{tr("Modifiez votre recherche ou ajoutez un nouveau dossier patient.")}</p></div>;
  return (
    <div className="table-scroll"><table className="patient-table" data-mobile-cards="true"><colgroup><col className="patient-col-name" /><col className="patient-col-id" /><col className="patient-col-entity" /><col className="patient-col-age" /><col className="patient-col-reason" /><col className="patient-col-visit" /><col className="patient-col-status" /><col className="patient-col-record" /><col className="patient-col-actions" /></colgroup><thead><tr><th>{tr("Patient")}</th><th>{tr("N° dossier")}</th><th>{tr("Entité")}</th><th>{tr("Âge")}</th><th>{tr("Motif de consultation")}</th><th>{tr("Dernière visite")}</th><th>{tr("Statut")}</th><th>{tr("Fiche patient")}</th><th aria-label={tr("Actions")} /></tr></thead><tbody>
      {patients.map((patient) => <tr key={patient.id}><td data-label={tr("Patient")}><button className="patient-cell" onClick={() => onSelect(patient)}><span className={`avatar avatar-${patient.color}`}>{getInitials(patient.name)}</span><span><strong>{patient.name}</strong><small>{patient.email || tr("E-mail non renseigné")}</small></span></button></td><td data-label={tr("N° dossier")}><span className="patient-id">#{patient.id}</span></td><td data-label={tr("Entité")}>{patient.entityName ?? tr("Privé")}</td><td data-label={tr("Âge")}>{formatPatientAge(language, patient.birthDate)}</td><td className="patient-reason-cell" data-label={tr("Motif de consultation")}><span className="reason-cell">{patient.reason === "—" ? "—" : tr(patient.reason)}</span></td><td data-label={tr("Dernière visite")}><span className="visit-cell">{formatPatientDate(language, patient.lastVisit)}</span></td><td data-label={tr("Statut")}><span className={`status-badge status-${patient.status === "À revoir" ? "review" : patient.status === "Nouveau" ? "new" : "follow"}`}><i />{tr(patient.status)}</span></td><td data-label={tr("Fiche patient")}><button type="button" className="patient-record-button" onClick={() => onSelect(patient)} aria-label={`${tr("Afficher la fiche de")} ${patient.name}`}><Icon name="file" size={14} />{tr("Fiche")}</button></td><td data-label={tr("Actions")}><div className="row-actions">{canEdit && <button type="button" className="patient-action-button patient-action-edit" title={tr("Modifier")} aria-label={`${tr("Modifier")} ${patient.name}`} onClick={() => onEdit(patient)}><Icon name="edit" size={16} /></button>}{canDelete && <button type="button" className="patient-action-button patient-action-delete" title={tr("Supprimer")} aria-label={`${tr("Supprimer")} ${patient.name}`} onClick={() => onDelete(patient)}><Icon name="trash" size={16} /></button>}</div></td></tr>)}
    </tbody></table></div>
  );
}


function getPublicFeatureSlug(title: string): string {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function WorkflowModulePage({ language, module, onBack }: { language: Language; module: (typeof workflowSections)[number]["modules"][number]; onBack: () => void }) {
  const tr = (source: string) => translate(language, source);
  const section = workflowSections.find((workflow) => workflow.modules.some((entry) => entry.id === module.id));

  return (
    <>
      <section className="welcome-row page-welcome workflow-welcome">
        <div><div className="date-label"><span className="date-dot" />{tr(section?.label ?? "PARCOURS DE SOINS")}</div><h1>{tr(module.label)}</h1><p>{tr(module.description)}</p></div>
      </section>
      <section className="workflow-module-panel">
        <span className="workflow-module-icon"><Icon name={module.icon} size={26} /></span>
        <div className="workflow-module-copy">
          <span className="public-section-kicker">{tr("ÉTAPE DU PARCOURS DE SOINS")}</span>
          <h2>{tr("Maquette de démonstration")}</h2>
          <p>{tr("Les opérations de ce module ne sont pas encore connectées à un service actif.")}</p>
        </div>
        <button className="secondary-button workflow-return" onClick={onBack}>{tr("Retour au tableau de bord")} <Icon name="arrow" size={15} /></button>
      </section>
      {section && <section className="workflow-context">
        <h2>{tr("Dans le parcours")}</h2>
        <div className="workflow-context-steps">
          {section.modules.map((step, index) => <div className={`workflow-context-step${step.id === module.id ? " current" : ""}`} key={step.id}>
            <span>{index + 1}</span><strong>{tr(step.label)}</strong>
          </div>)}
        </div>
      </section>}
    </>
  );
}

export function PublicHome({ initialFeatureSlug, language, onLanguageChange, onOpenAuth, onOpenSuperAdmin, onDemo, workspaceActive = false, onReturnToWorkspace }: { initialFeatureSlug?: string | null; language: Language; onLanguageChange: (language: Language) => void; onOpenAuth: (mode: AccessMode,plan?:SubscriptionPlan) => void; onOpenSuperAdmin: () => void; onDemo: () => void; workspaceActive?: boolean; onReturnToWorkspace?: () => void }) {
  const tr = (source: string) => translate(language, source);
  const groups = publicFeatureGroups;
  const [featureSlug, setFeatureSlug] = useState(() => {
    return initialFeatureSlug ?? (typeof window === "undefined" ? null : readPublicFeatureSlug());
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const featureOrigin = useRef<{ hash: string; scrollY: number } | null>(null);
  const selectedFeature = publicFeatures.find((feature) => getPublicFeatureSlug(feature.title) === featureSlug);
  useEffect(() => { updatePublicMetadata(selectedFeature); }, [selectedFeature]);

  useEffect(() => {
    function syncFeatureRoute() {
      const slug = readPublicFeatureSlug();
      setFeatureSlug(slug);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (slug) window.scrollTo({ top: 0 });
        else document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
      }));
    }
    window.addEventListener("hashchange", syncFeatureRoute);
    window.addEventListener("popstate", syncFeatureRoute);
    return () => {window.removeEventListener("hashchange", syncFeatureRoute);window.removeEventListener("popstate", syncFeatureRoute);};
  }, []);

  function navigateFeatureRoute(slug: string | null) {
    if (slug) featureOrigin.current = { hash: "/" + (window.location.hash || "#fonctionnalites"), scrollY: window.scrollY };
    const hash = slug ? featurePath(slug) : "/#fonctionnalites";
    window.history.pushState(null, "", hash);
    setFeatureSlug(slug);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
  }

  function backFromFeature() {
    const origin = featureOrigin.current;
    const hash = origin?.hash ?? "/#fonctionnalites";
    window.history.pushState(null, "", hash);
    setFeatureSlug(null);
    requestAnimationFrame(() => { if(origin) window.scrollTo({ top: origin.scrollY, behavior: "smooth" }); else document.getElementById("fonctionnalites")?.scrollIntoView({block:"start"}); });
  }

  function navigatePublicSection(section: "accueil" | "fonctionnalites" | "parcours" | "securite" | "offres" | "contact") {
    setMenuOpen(false);
    if (featureSlug) {
      window.history.pushState(null, "", `/#${section}`);
      setFeatureSlug(null);
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" })));
      return;
    }
    document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (window.location.hash !== `#${section}`) window.history.replaceState(null, "", `/#${section}`);
  }

  function openFeature(feature: (typeof publicFeatures)[number]) {
    navigateFeatureRoute(getPublicFeatureSlug(feature.title));
  }

  return (
    <div className="public-site">
      <header className="public-header">
        <a className="public-brand" href="/#accueil" aria-label={`Hospelyvia, ${tr("Accueil")}`}><span className="public-brand-mark"><Icon name="medical" size={23} /></span><span>Hospe<span>lyvia</span><small>{tr("Le parcours de soins connecté")}</small></span></a>
        <button className="public-menu-toggle" aria-expanded={menuOpen} aria-label={tr("Ouvrir le menu")} onClick={() => setMenuOpen((open) => !open)}><span/><span/><span/></button>
        <nav className={`public-nav${menuOpen ? " public-nav-open" : ""}`} aria-label={tr("Navigation du site")}><a href="/#accueil" onClick={(event) => { event.preventDefault(); navigatePublicSection("accueil"); }}>{tr("Accueil")}</a><a href="/#fonctionnalites" onClick={(event) => { event.preventDefault(); navigatePublicSection("fonctionnalites"); }}>{tr("Fonctionnalités")}</a><a href="/#parcours" onClick={(event) => { event.preventDefault(); navigatePublicSection("parcours"); }}>{tr("Votre clinique")}</a><a href="/#offres" onClick={(event) => { event.preventDefault(); navigatePublicSection("offres"); }}>{tr("Nos offres")}</a><a href="/#contact" onClick={(event) => { event.preventDefault(); navigatePublicSection("contact"); }}>{tr("Contact")}</a></nav>
        <div className="public-header-actions"><LanguageSelect language={language} onChange={onLanguageChange} />{workspaceActive && <button className="public-login-link" onClick={onReturnToWorkspace}>{tr("Retour à l’espace de travail")}</button>}<button className="public-login-link" onClick={() => onOpenAuth("login")}>{tr("Se connecter")}</button><button className="public-cta public-cta-small" onClick={() => onOpenAuth("register")}>{tr("Créer un compte")} <Icon name="arrow" size={15} /></button></div>
      </header>

      {selectedFeature ? <main className="public-feature-detail-page">
        <section className="public-feature-detail">
          <button className="feature-detail-back" onClick={backFromFeature}><Icon name="arrow" size={16} />{tr("Retour aux fonctionnalités")}</button>
          <span className="public-feature-icon"><Icon name={selectedFeature.icon} size={24} /></span>
          <span className="public-section-kicker">{tr(selectedFeature.group)} · {tr("DÉTAIL DE LA FONCTIONNALITÉ")}</span>
          <h1>{tr(selectedFeature.title)}</h1>
          <p className="feature-detail-intro">{tr(selectedFeature.text)}</p>
          <div className="feature-detail-copy"><h2>{tr("Comment cette fonctionnalité vous accompagne")}</h2><p>{tr(selectedFeature.details)}</p></div>
          <p className="feature-audience"><strong>{tr("Pour qui ?")}</strong> {tr(selectedFeature.audience)}</p>
          <section className="feature-workflow" aria-labelledby="feature-workflow-title"><h2 id="feature-workflow-title">{tr("Le parcours, étape par étape")}</h2><ol>{selectedFeature.workflow.map((step,index)=><li key={step}><span aria-hidden="true">{String(index+1).padStart(2,"0")}</span><p>{tr(step)}</p></li>)}</ol></section>
          <div className="feature-outcome"><strong>{tr("À l’arrivée")}</strong><p>{tr(selectedFeature.outcome)}</p></div>
          <p className="feature-availability">{tr("Les modules et actions disponibles dépendent de l’offre de la clinique et des droits de votre compte.")}</p>
          <button className="public-cta" onClick={() => onOpenAuth("register")}>{tr("Créer mon espace")} <Icon name="arrow" size={16} /></button>
        </section>
      </main> : <main>
        <section className="public-hero" id="accueil">
          <div className="public-hero-glow" />
          <div className="public-hero-inner">
            <div className="public-hero-copy">
              <span className="public-eyebrow"><i /> {tr("SANTÉ NUMÉRIQUE · GESTION HOSPITALIÈRE ET CLINIQUE")}</span>
              <h1>{tr("Tous vos soins.")}<br /><em>{tr("Un seul espace.")}</em></h1>
              <p>{tr("Patients, consultations, examens, pharmacie et hospitalisation : Hospelyvia simplifie la gestion de votre établissement et accompagne chaque étape du parcours de soins.")}</p>
              <div className="public-hero-actions"><button className="public-cta" onClick={() => onOpenAuth("register")}>{tr("Créer mon espace")} <Icon name="arrow" size={17} /></button><button className="public-demo-link" onClick={onDemo}><span className="play-icon">▶</span> {tr("Découvrir la démo")}</button></div>
              <div className="public-proof"><span className="proof-symbol"><Icon name="shield" size={17} /></span><span><strong>{tr("Une gestion claire et coordonnée")}</strong><small>{tr("Du premier rendez-vous au suivi après les soins.")}</small></span></div>
            </div>
            <div className="public-hero-visual" aria-label={tr("Aperçu de l’espace Hospelyvia")}>
              <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
              <div className="hero-dashboard-card">
                <div className="preview-topbar"><span className="preview-brand-mark"><Icon name="medical" size={13} /></span><strong>Hospelyvia</strong><span className="preview-top-date">{new Intl.DateTimeFormat(intlLocales[language], { month: "short", day: "numeric" }).format(new Date())}</span><span className="preview-avatar">CM</span></div>
                <div className="preview-body"><aside className="preview-sidebar"><i className="selected"><Icon name="grid" size={12} /> {tr("Vue d’ensemble")}</i><i><Icon name="users" size={12} /> {tr("Patients")}</i><i><Icon name="calendar" size={12} /> {tr("Rendez-vous")}</i><i><Icon name="file" size={12} /> {tr("Dossiers médicaux")}</i></aside>
                <div className="preview-content"><strong>{tr("Bonjour, Dr. Moreau")} 👋</strong><small>{tr("Voici le résumé de votre clinique.")}</small><div className="preview-metrics"><span><small>{tr("Patients")}</small><b>1 248</b><i>+12,8%</i></span><span><small>{tr("Rendez-vous")}</small><b>08</b><i>3 {tr("à venir")}</i></span><span><small>{tr("Consultations")}</small><b>36</b><i>{tr("Cette semaine")}</i></span></div>
                  <div className="preview-lower"><div className="preview-chart"><strong>{tr("Activité de la clinique")}</strong><div><i /><i /><i /><i /><i /><svg viewBox="0 0 220 70" preserveAspectRatio="none"><path d="M0 56 C24 52 28 29 55 37 S83 50 108 31 S137 37 160 19 S190 30 220 9" fill="none" stroke="#55a875" strokeWidth="3" /></svg></div></div><div className="preview-next"><strong>{tr("À venir")}</strong><span><i>09:00</i> {tr("Consultations")}</span><span><i>10:30</i> {tr("Suivi")}</span></div></div>
                  </div>
                </div>
              </div>
              <div className="floating-care-card"><span><Icon name="heart" size={17} /></span><div><strong>{tr("Parcours coordonné")}</strong><small>{tr("Chaque étape, au bon endroit")}</small></div><i>✓</i></div>
              <div className="floating-live"><i /> {tr("Espace de soins unifié")}</div>
            </div>
          </div>
          <div className="hero-bottom-glow" />
        </section>

        <section className="public-trust-strip" aria-label={tr("Points forts Hospelyvia")}><div><span className="trust-icon"><Icon name="users" size={20} /></span><span><strong>{tr("Patients au centre")}</strong><small>{tr("Un dossier pour chaque parcours")}</small></span></div><div><span className="trust-icon"><Icon name="pulse" size={20} /></span><span><strong>{tr("Équipes coordonnées")}</strong><small>{tr("Les bonnes informations partagées")}</small></span></div><div><span className="trust-icon"><Icon name="shield" size={20} /></span><span><strong>{tr("Données protégées")}</strong><small>{tr("Confidentialité et accès maîtrisés")}</small></span></div><div><span className="trust-icon"><Icon name="medical" size={20} /></span><span><strong>{tr("Une vue d’ensemble")}</strong><small>{tr("Du soin à la gestion quotidienne")}</small></span></div></section>

        <section className="public-features-section" id="fonctionnalites">
          <div className="public-section-heading"><span className="public-section-kicker">{tr("UNE CLINIQUE, TOUT UN PARCOURS")}</span><h2>{tr("Toutes les fonctionnalités")}<br />{tr("pour mieux prendre soin.")}</h2><p>{tr("Une plateforme pensée pour relier les équipes, les services et les étapes de prise en charge.")}</p></div>
          <p className="feature-directory-intro">{tr("Explorez chaque module pour découvrir les utilisateurs concernés, les étapes du parcours et le résultat obtenu. Les accès dépendent de votre offre et des droits attribués.")}</p>
          <nav className="feature-group-nav" aria-label={tr("Explorer les fonctionnalités")}>{groups.map((group,index)=><a href={`#modules-${index}`} key={group}>{tr(group)}</a>)}</nav>
          {groups.map((group, groupIndex) => (
            <div className="feature-group" id={`modules-${groupIndex}`} key={group}>
              <div className="feature-group-heading"><span className="group-index">0{groupIndex + 1}</span><h3>{tr(group)}</h3><span className="group-line" /><span className="group-count">{publicFeatures.filter((feature) => feature.group === group).length} {tr("fonctionnalités")}</span></div>
              <div className="public-feature-grid">{publicFeatures.filter((feature) => feature.group === group).map((feature) => (
                <article className="public-feature-card" key={feature.title}>
                  <a className="feature-card-toggle" href={featurePath(getPublicFeatureSlug(feature.title))} onClick={(event) => { if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();openFeature(feature);} }}>
                    <span className="public-feature-icon"><Icon name={feature.icon} size={21} /></span><h4>{tr(feature.title)}</h4><p>{tr(feature.text)}</p><span className="feature-workflow-link">{tr("Voir le parcours")} <Icon name="arrow" size={14} /></span><span className="feature-card-arrow"><Icon name="arrow" size={15} /></span>
                  </a>
                </article>
              ))}</div>
            </div>
          ))}
        </section>

        <section className="public-clinic-section" id="parcours" aria-label={tr("Votre clinique et la sécurité")}><div className="care-journey">
          <div className="journey-copy"><span className="public-section-kicker">{tr("Du premier contact au suivi")}</span><h2>{tr("Un parcours plus fluide,")}<br />{tr("à chaque étape.")}</h2><p>{tr("Hospelyvia rassemble les informations utiles pour aider chaque membre de l’équipe à intervenir au bon moment, avec une meilleure continuité de prise en charge.")}</p><button className="public-cta" onClick={() => onDemo()}>{tr("Explorer l’espace de démo")} <Icon name="arrow" size={16} /></button></div>
          <div className="journey-steps"><div className="journey-line" /><article><span className="journey-step-icon"><Icon name="calendar" size={19} /></span><div><small>01 · {tr("ACCUEIL")}</small><strong>{tr("Le patient est accueilli")}</strong><p>{tr("Son dossier et son rendez-vous sont retrouvés par l’équipe.")}</p></div></article><article><span className="journey-step-icon"><Icon name="pulse" size={19} /></span><div><small>02 · {tr("PRISE EN CHARGE")}</small><strong>{tr("Les soins sont coordonnés")}</strong><p>{tr("Constantes, consultation, prescriptions et examens se suivent.")}</p></div></article><article><span className="journey-step-icon"><Icon name="heart" size={19} /></span><div><small>03 · {tr("CONTINUITÉ")}</small><strong>{tr("Le suivi se poursuit")}</strong><p>{tr("Résultats, traitements, hospitalisation ou maternité restent liés.")}</p></div></article></div>
        </div>
        <section className="public-security" id="securite"><span className="security-badge"><Icon name="shield" size={22} /></span><div><span className="public-section-kicker">{tr("CONFIDENTIALITÉ & RESPONSABILITÉ")}</span><h2>{tr("Les données de santé méritent une attention particulière.")}</h2><p>{tr("Hospelyvia est conçu pour organiser les accès et protéger les informations. Les règles de sécurité, d’hébergement et de conformité doivent être configurées et validées pour votre établissement avant toute utilisation réelle.")}</p></div><button className="security-link" onClick={() => onOpenAuth("register")}>{tr("Découvrir Hospelyvia")} <Icon name="arrow" size={16} /></button></section>
        </section>

        <PublicSubscriptionOffers language={language} onCreate={plan => onOpenAuth("register",plan)} />



        <section className="public-final-cta"><div className="final-cta-mark"><Icon name="medical" size={26} /></div><div><span>{tr("PRÊT À SIMPLIFIER LA GESTION DE VOTRE CLINIQUE ?")}</span><h2>{tr("Votre équipe mérite un espace plus clair.")}</h2><p>{tr("Découvrez comment Hospelyvia peut réunir vos services et votre parcours de soins.")}</p></div><div className="final-cta-actions"><button className="public-cta public-cta-white" onClick={() => onOpenAuth("register")}>{tr("Créer un compte")} <Icon name="arrow" size={16} /></button><button className="public-demo-light" onClick={onDemo}>{tr("Voir la démo")}</button></div></section>
        <PublicContact />
      </main>}

      <footer className="public-footer"><a className="public-brand footer-public-brand" href="/#accueil"><span className="public-brand-mark"><Icon name="medical" size={21} /></span><span>Hospe<span>lyvia</span><small>{tr("Le parcours de soins connecté")}</small></span></a><span>© {CURRENT_YEAR} {tr("Hospelyvia — Gestion médicale simplifiée")} · {tr("Développé par")} <strong className="footer-developer">Homni Services</strong></span><nav><a href="/#fonctionnalites">{tr("Fonctionnalités")}</a><a href="/#offres">{tr("Nos offres")}</a><a href="/#securite">{tr("Confidentialité")}</a><a href="/#contact">{tr("Contact")}</a><button onClick={() => onOpenAuth("login")}>{tr("Connexion")}</button><button onClick={onOpenSuperAdmin}>{tr("Administration")}</button></nav></footer>
    </div>
  );
}

function ClinicProfileDialog({ language, profile, onClose, onSaved }: { language: Language; profile: ClinicProfile; onClose: () => void; onSaved: (profile: ClinicProfile) => void }) {
  const tr = (source: string) => translate(language, source);
  const [nationalId, setNationalId] = useState(profile.nationalId ?? "");
  const [rccm, setRccm] = useState(profile.rccm ?? "");
  const [taxNumber, setTaxNumber] = useState(profile.taxNumber ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [address, setAddress] = useState(profile.address ?? "");
  const [logoData, setLogoData] = useState(profile.logoData);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  function chooseLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1_000_000) {
      setNotice(tr("Format non pris en charge ou image supérieure à 1 Mo."));
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoData(reader.result);
        setNotice("");
      }
    };
    reader.onerror = () => setNotice(tr("Format non pris en charge ou image supérieure à 1 Mo."));
    reader.readAsDataURL(file);
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const saved = await updateClinicProfile({ nationalId, rccm, taxNumber, phone, address, logoData });
      onSaved(saved);
    } catch (error) {
      const message = error instanceof AuthApiError && error.code === "invalid_input"
        ? "Format non pris en charge ou image supérieure à 1 Mo."
        : "Impossible d’enregistrer le profil. Vérifiez votre connexion et réessayez.";
      setNotice(tr(message));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal-card clinic-profile-modal" role="dialog" aria-modal="true" aria-labelledby="clinic-profile-title">
        <div className="modal-heading"><div><span className="modal-kicker">{tr("PARAMÈTRES")}</span><h2 id="clinic-profile-title">{tr("En-tête de l’établissement")}</h2><p>{tr("Complétez les informations qui figureront sur les rapports de votre établissement.")}</p></div><button type="button" className="modal-close" aria-label={tr("Fermer")} onClick={onClose}><Icon name="close" size={19} /></button></div>
        <form className="patient-form" onSubmit={saveProfile}>
          <label>{tr("Logo de l’établissement")}<span className="clinic-logo-picker">{logoData && <img src={logoData} alt={tr("Logo de l’établissement")} />}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} /><span>{tr("Choisir une image")}</span></span><small className="profile-help">{tr("PNG, JPEG ou WebP, 1 Mo maximum.")}</small>{logoData && <button type="button" className="cancel-button profile-remove-logo" onClick={() => setLogoData(null)}>{tr("Supprimer le logo")}</button>}</label>
          <div className="form-row"><label>{tr("ID NAT")}<input maxLength={80} value={nationalId} onChange={(event) => setNationalId(event.target.value)} /></label><label>{tr("N° RCCM")}<input maxLength={80} value={rccm} onChange={(event) => setRccm(event.target.value)} /></label></div>
          <div className="form-row"><label>{tr("N° impôt")}<input maxLength={80} value={taxNumber} onChange={(event) => setTaxNumber(event.target.value)} /></label><label>{tr("Téléphone de l’établissement")}<input type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} /></label></div>
          <label>{tr("Adresse de l’établissement")}<textarea rows={2} maxLength={255} value={address} onChange={(event) => setAddress(event.target.value)} /></label>
          <p className="profile-help">{tr("Ces informations pourront être reprises dans les en-têtes des rapports.")}</p>
          {notice && <div className="access-notice" role="alert">{notice}</div>}
          <div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>{tr("Annuler")}</button><button type="submit" className="primary-button" disabled={saving}>{saving ? tr("En cours…") : tr("Enregistrer les informations")}<Icon name="arrow" size={16} /></button></div>
        </form>
      </section>
    </div>
  );
}

function SuperAdminPage({ language, onLanguageChange, onExit }: { language: Language; onLanguageChange: (language: Language) => void; onExit: () => void }) {
  const tr = (source: string) => translate(language, source);
  const [adminEmail, setAdminEmail] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [clinics, setClinics] = useState<SuperAdminClinic[]>([]);
  const [allClinics, setAllClinics] = useState<SuperAdminClinic[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanConfig[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  async function refreshClinics() {
    const [results, configs, all] = await Promise.all([getSuperAdminClinics(searchQuery), getSubscriptionPlans(), searchQuery ? getSuperAdminClinics() : Promise.resolve(null)]);
    setClinics(results); setAllClinics(all ?? results); setPlans(configs);
  }

  useEffect(() => {
    let active = true;
    getSuperAdminSession()
      .then(async (sessionEmail) => {
        if (!active) return;
        setAdminEmail(sessionEmail);
        const [results, configs] = await Promise.all([getSuperAdminClinics(), getSubscriptionPlans()]);
        if (active) { setClinics(results); setAllClinics(results); setPlans(configs); }
      })
      .catch((error: unknown) => {
        if (active && (!(error instanceof AuthApiError) || error.code !== "unauthenticated")) {
          setNotice(translate(language, "Impossible de charger les demandes. Vérifiez la connexion au serveur."));
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [language]);

  useEffect(() => {
    if (!adminEmail) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      getSuperAdminClinics(searchQuery).then(results => { if (active) setClinics(results); })
        .catch(() => { if (active) setNotice(translate(language, "La recherche a échoué. Réessayez.")); })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [searchQuery, adminEmail, language]);

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setNotice("");
    try {
      await loginSuperAdmin({ email, password });
      setAdminEmail(await getSuperAdminSession());
      const [results, configs] = await Promise.all([getSuperAdminClinics(), getSubscriptionPlans()]);
      setClinics(results); setAllClinics(results); setPlans(configs);
      setPassword("");
    } catch (error) {
      const message = error instanceof AuthApiError
        ? ({
          admin_not_configured: "Accès super administrateur non configuré. Exécutez npm run admin:setup.",
          invalid_credentials: "Identifiants super administrateur incorrects.",
          api_unavailable: "Le service Hospelyvia est indisponible. Démarrez le serveur et réessayez.",
        }[error.code] ?? "Impossible de se connecter. Réessayez.")
        : "Impossible de se connecter. Réessayez.";
      setNotice(tr(message));
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus(clinic: SuperAdminClinic, status: "active" | "suspended") {
    if (status === "suspended" && !window.confirm(`${tr("Suspendre l’espace de")} ${clinic.name} ?`)) return;
    setUpdatingId(clinic.id);
    setNotice("");
    try {
      await setSuperAdminClinicStatus(clinic.id, status);
      await refreshClinics();
    } catch (error) {
      console.error("La mise à jour du statut de l’établissement a échoué.", error);
      setNotice(tr(error instanceof AuthApiError&&error.code==="registration_subscription_required"?"Configurez un abonnement actif correspondant à l’offre demandée avant de valider cet espace.":error instanceof AuthApiError&&error.code==="email_confirmation_required"?"Le titulaire doit d’abord confirmer son adresse e-mail pour activer l’évaluation.":"La mise à jour a échoué. Vérifiez la connexion et réessayez."));
    } finally {
      setUpdatingId(null);
    }
  }

  async function signOut() {
    try {
      await logoutSuperAdmin();
      setAdminEmail("");
      setClinics([]); setAllClinics([]); setPlans([]); setSearchQuery("");
    } catch (error) {
      console.error("La déconnexion super administrateur a échoué.", error);
      setNotice(tr("La déconnexion a échoué. Vérifiez votre connexion et réessayez."));
    }
  }

  if (adminEmail) return <SuperAdminWorkspace language={language} languageControl={<LanguageSelect language={language} onChange={onLanguageChange} />} adminEmail={adminEmail}
    clinics={clinics} allClinics={allClinics} plans={plans} searchQuery={searchQuery} searching={searching} onSearch={setSearchQuery}
    notice={notice} updatingId={updatingId} onChangeStatus={changeStatus} onRefresh={refreshClinics}
    onPlansSaved={async () => { await refreshClinics(); setNotice(tr("Configuration de l’offre enregistrée.")); }}
    onExit={onExit} onSignOut={signOut} />;

  return (
    <main className="super-admin-page" lang={language}>
      <header className="super-admin-header">
        <a className="public-brand" href="#" onClick={(event) => { event.preventDefault(); onExit(); }}><span className="public-brand-mark"><Icon name="medical" size={22} /></span><span>Hospe<span>lyvia</span><small>{tr("ADMINISTRATION")}</small></span></a>
        <div><LanguageSelect language={language} onChange={onLanguageChange} /><button className="cancel-button" onClick={adminEmail ? signOut : onExit}>{adminEmail ? tr("Se déconnecter") : tr("Retour au site")}</button></div>
      </header>
      {loading ? <div className="super-admin-loading">{tr("Chargement…")}</div> : !adminEmail ? (
        <section className="super-admin-login access-card">
          <span className="public-section-kicker">{tr("ESPACE RÉSERVÉ")}</span><h1>{tr("Super administration")}</h1>
          <p>{tr("Connectez-vous pour examiner et valider les demandes d’ouverture d’espace.")}</p>
          <form className="access-form" onSubmit={signIn}>
            <label>{tr("Adresse e-mail administrateur")}<input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>{tr("Mot de passe")}<input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button className="public-cta access-submit" type="submit" disabled={submitting}>{submitting ? tr("En cours…") : tr("Se connecter")} <Icon name="arrow" size={16} /></button>
          </form>
          {notice && <div className="access-notice" role="alert">{notice}</div>}
        </section>
      ) : null}
    </main>
  );
}

function AccessPage({ initialPlan, language, onLanguageChange, mode, onModeChange, onBack, onDemo, onAuthenticated, onSuperAdminAuthenticated, initialNotice }: { initialPlan:SubscriptionPlan; language: Language; onLanguageChange: (language: Language) => void; mode: AccessMode; onModeChange: (mode: AccessMode) => void; onBack: () => void; onDemo: () => void; onAuthenticated: (session: AuthSession, showProfile?: boolean) => void; onSuperAdminAuthenticated: () => void; initialNotice: string }) {
  const tr = (source: string) => translate(language, source);
  const [notice, setNotice] = useState(initialNotice);
  const [submitting, setSubmitting] = useState(false);
  const [clinicName, setClinicName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupContactConsent, setSetupContactConsent] = useState(false);
  const [plan,setPlan]=useState<SubscriptionPlan>(initialPlan);
  const [receipt,setReceipt]=useState<RegistrationReceipt|null>(()=>window.location.pathname==="/inscription-reussie"?readRegistrationReceipt():null);
  const registering = mode === "register";
  async function submitAccess(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setSubmitting(true);
    try {
      if (registering) {
        const result = await registerClinic({ clinicName, adminName, email, password, setupContactConsent,plan });
        if (!("user" in result)) {
          setPassword("");setReceipt(result);try{sessionStorage.setItem("hospelyvia-registration",JSON.stringify(result));}catch{/* La réussite reste affichée si le navigateur refuse le stockage. */}window.history.pushState(null,"","/inscription-reussie");window.scrollTo({top:0});
          return;
        }
        onAuthenticated(result, true);
      } else {
        const session = await loginClinic({ email, password });
        if ("role" in session && session.role === "super_admin") {
          onSuperAdminAuthenticated();
        } else if ("user" in session) {
          onAuthenticated(session);
        }
      }
    } catch (error) {
      const message = error instanceof AuthApiError
        ? ({
          api_unavailable: "Le service Hospelyvia est indisponible. Démarrez le serveur et réessayez.",
          email_confirmation_required: "Confirmez votre adresse e-mail avec le lien reçu pour activer votre évaluation.",
          email_exists: "Cette adresse e-mail est déjà associée à un établissement.",
          invalid_input: "Vérifiez les informations saisies et réessayez.",
          invalid_credentials: "Adresse e-mail ou mot de passe incorrect.",
          subscription_required: "Aucun abonnement n’est configuré. Contactez le super administrateur.",
          subscription_expired: "L’abonnement de votre clinique a expiré. Contactez le super administrateur pour le renouveler.",
          subscription_scheduled: "L’abonnement de votre clinique n’a pas encore commencé.",
          subscription_suspended: "L’abonnement de votre clinique est suspendu. Contactez le super administrateur.",
          account_pending: "Votre espace est en attente de validation par le super administrateur.",
          account_suspended: "L’accès à cet espace a été suspendu. Contactez l’administrateur.",
          server_error: "Une erreur est survenue. Réessayez dans quelques instants.",
        }[error.code] ?? "Une erreur est survenue. Réessayez dans quelques instants.")
        : "Une erreur est survenue. Réessayez dans quelques instants.";
      setNotice(tr(message));
    } finally {
      setSubmitting(false);
    }
  }
  if(receipt&&registering)return <RegistrationSuccessPage receipt={receipt} onLogin={()=>{setReceipt(null);sessionStorage.removeItem("hospelyvia-registration");window.history.replaceState(null,"","/");onModeChange("login");}} onBack={()=>{setReceipt(null);sessionStorage.removeItem("hospelyvia-registration");window.history.replaceState(null,"","/");onBack();}}/>;
  return (
    <main className="access-page" lang={language}>
      <header className="access-header"><button className="access-back" onClick={onBack}>← <span>{tr("Retour au site")}</span></button><a className="public-brand" href="#" onClick={(event) => { event.preventDefault(); onBack(); }}><span className="public-brand-mark"><Icon name="medical" size={22} /></span><span>Hospe<span>lyvia</span><small>{tr("Le parcours de soins connecté")}</small></span></a><LanguageSelect language={language} onChange={onLanguageChange} /><span className="access-secure"><Icon name="shield" size={15} /> {tr("Accès sécurisé")}</span></header>
      <div className="access-layout"><section className="access-card"><span className="public-section-kicker">{registering ? tr("VOTRE CLINIQUE, UN NOUVEL ESPACE") : tr("BON RETOUR SUR HOSPELYVIA")}</span><h1>{registering ? tr("Créez votre espace.") : tr("Connectez-vous.")}</h1><p>{registering ? tr("Préparez votre établissement à une gestion plus fluide.") : tr("Retrouvez l’espace de gestion de votre établissement.")}</p>
        <div className="access-tabs"><button type="button" className={!registering ? "active" : ""} onClick={() => { onModeChange("login"); setNotice(""); }}>{tr("Se connecter")}</button><button type="button" className={registering ? "active" : ""} onClick={() => { onModeChange("register"); setNotice(""); }}>{tr("Créer un compte")}</button></div>
        <form className="access-form" onSubmit={submitAccess}>
          {registering&&<label>{tr("Offre choisie")}<select value={plan} onChange={event=>setPlan(event.target.value as SubscriptionPlan)}>{subscriptionPlans.map(option=><option key={option.id} value={option.id}>{tr(option.label)}</option>)}</select><small>{tr(plan==="trial"?"Gratuit pendant 30 jours après confirmation de votre adresse e-mail.":"Activation après configuration de l’abonnement et validation par le super administrateur.")}</small></label>}
          {registering && <>
            <label>{tr("Nom de l’établissement")}<input required maxLength={160} autoComplete="organization" value={clinicName} onChange={(event) => setClinicName(event.target.value)} placeholder={tr("Ex. : Clinique Saint-Cœur")} /></label>
            <label>{tr("Nom du responsable")}<input required maxLength={140} autoComplete="name" value={adminName} onChange={(event) => setAdminName(event.target.value)} placeholder={tr("Ex. : Marie Dupont")} /></label>
          </>}
          <label>{tr("Adresse e-mail professionnelle")}<input type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@clinic.com" /></label>
          <label>{tr("Mot de passe")}<input type="password" required minLength={8} maxLength={72} autoComplete={registering ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={tr("8 caractères minimum")} /></label>
          {registering && <label className="access-consent"><input type="checkbox" checked={setupContactConsent} onChange={(event) => setSetupContactConsent(event.target.checked)} /> <span>{tr("J’accepte d’être contacté au sujet de la configuration de mon espace.")}</span></label>}
          <button className="public-cta access-submit" type="submit" disabled={submitting}>{submitting ? tr("En cours…") : registering ? tr("Créer mon espace") : tr("Se connecter")} <Icon name="arrow" size={16} /></button>
        </form>
        {notice && <div className="access-notice" role="alert">{notice}</div>}
        {!registering && <button className="forgot-password" onClick={() => setNotice(tr("La réinitialisation du mot de passe sera disponible après la connexion du service d’authentification."))}>{tr("Mot de passe oublié ?")}</button>}
        <div className="access-demo-divider"><span />{tr("ou")}<span /></div><button className="access-demo-button" onClick={onDemo}>{tr("Découvrir l’espace de démonstration")} <Icon name="arrow" size={15} /></button><p className="access-prototype-note">{tr("Chaque établissement dispose de son espace. Le mot de passe est enregistré de manière sécurisée.")}</p>
      </section><aside className="access-side"><div className="access-side-icon"><Icon name="medical" size={24} /></div><span className="public-section-kicker">{tr("HOSPELYVIA EN UN SEUL REGARD")}</span><h2>{tr("Votre établissement.")}<br />{tr("Un parcours connecté.")}</h2><ul>{["Dossiers patients centralisés", "Consultations et prescriptions", "Examens et résultats", "Pharmacie, maternité et hospitalisation", "Facturation et suivi des paiements"].map((item) => <li key={item}><span>✓</span>{tr(item)}</li>)}</ul><button onClick={onBack}>{tr("Revoir toutes les fonctionnalités")} <Icon name="arrow" size={14} /></button></aside></div>
    </main>
  );
}
