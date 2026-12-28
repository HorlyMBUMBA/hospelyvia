import {ConsultedPatientsTab} from './ConsultedPatientsTab';
import {StructuredDiagnosticsPanel} from './StructuredDiagnosticsPanel';
import {currentDiagnosticConsultation} from '../shared/clinical-diagnoses';
import {PatientCriticalLabAlerts} from './PatientCriticalLabAlerts';
import "./doctor-services.css";
import { useEffect, useRef, useState } from "react";
import {
  AuthApiError,
  getConsultationQueue,
  getDoctorServiceScope,
  getPatientConsultationHistory,
  getPatientVitals,
  requestVitalsIntake,
  searchConsultationPatients,
  saveConsultation,
  updateConsultationPatientAntecedent,
  type AppointmentRecord,
  type ConsultationPatientSearchResult,
  type ConsultationQueueItem,
  type PatientConsultationHistory,
} from "./authApi";
import { translate, type Language } from "./i18n";
import { formatClinicalDate, formatPatientAge } from "./patientFormatting";
import { ConsultationCarePanel } from "./ConsultationCarePanel";
import { DateRangeFilter } from "./DateRangeFilter";
import { periodRange, type DateRange } from "./dateRange";

type Props = {
  language: Language;
  doctorId: number | null;
  canCreate: boolean;
  canUpdateAntecedent: boolean;
  canRecommendExams: boolean;
  canPrescribe: boolean;
  canReadResults: boolean;
  canRequestVitals: boolean;
  focusCare?: "prescription" | "examRecommendation";
};

type ConsultationSelection = {
  patientId: number;
  patientName: string;
  birthDate: string | null;
  entityName: string;
  antecedent: string | null;
  appointment: AppointmentRecord | null;
};

function localDateValue(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function errorNotice(error: unknown): string {
  if (!(error instanceof AuthApiError)) return "Une erreur est survenue. Vérifiez le serveur et réessayez.";
  if (error.code === "doctor_not_linked") return "Ce compte n’est associé à aucun médecin. Demandez à l’administrateur de l’associer dans Utilisateurs et accès.";
  if (error.code === "patient_not_assigned") return "L’historique n’est disponible que pour un patient affecté à votre compte.";
  if (error.code === "appointment_not_waiting") return "Ce rendez-vous n’est plus en attente de consultation.";
  if (error.code === "consultation_already_recorded") return "Une consultation est déjà enregistrée pour ce rendez-vous.";
  if (error.code === "vitals_record_not_attachable") return "Ces constantes ont déjà été rattachées ou ne correspondent pas à ce patient.";
  if (error.code === "invalid_input") return "Renseignez les observations, la conclusion et la conduite à tenir.";
  return "Une erreur est survenue. Vérifiez le serveur et réessayez.";
}

function ContentTextarea({
  value,
  onChange,
  rows = 2,
  maxLength = 20_000,
  required = true,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  required?: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={textareaRef}
      required={required}
      rows={rows}
      maxLength={maxLength}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ConsultationPage({ language, doctorId, canCreate, canUpdateAntecedent, canRecommendExams, canPrescribe, canReadResults, canRequestVitals, focusCare }: Props) {
  const tr = (value: string) => translate(language, value);
  const [queueRange, setQueueRange] = useState<DateRange | null>(() => periodRange("day"));
  const [queueMode, setQueueMode] = useState<"today" | "overdue" | "completed">("today");
  const [serviceId,setServiceId]=useState("");
  const [services,setServices]=useState<Array<{id:number;name:string;isPrimary:boolean}>>([]);
  const [queue, setQueue] = useState<ConsultationQueueItem[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueNotice, setQueueNotice] = useState("");
  const [selected, setSelected] = useState<ConsultationSelection | null>(null);
  const [patientQuery, setPatientQuery] = useState("");
  const [patientSearchResults, setPatientSearchResults] = useState<ConsultationPatientSearchResult[]>([]);
  const [patientSearchLoading, setPatientSearchLoading] = useState(false);
  const [patientSearchNotice, setPatientSearchNotice] = useState("");
  const [savedDiagnosisContext,setSavedDiagnosisContext]=useState<{patientId:number;appointmentId:number|null;id:number}|null>(null);
  const [history, setHistory] = useState<PatientConsultationHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyNotice, setHistoryNotice] = useState("");
  const [careEditorId, setCareEditorId] = useState<number | null>(null);
  const [antecedentDraft, setAntecedentDraft] = useState("");
  const [editingAntecedent, setEditingAntecedent] = useState(false);
  const [savingAntecedent, setSavingAntecedent] = useState(false);
  const [antecedentNotice, setAntecedentNotice] = useState("");
  const [form, setForm] = useState({
    plainte: "",
    examenClinique: "",
    diagnostic: "",
    traitSoins: "",
    hma: "",
    ca: "",
  });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [vitalsLoading,setVitalsLoading]=useState(false);
  const [vitalsError,setVitalsError]=useState(false);
  const [vitals, setVitals] = useState<import("./authApi").VitalsRecord | null>(null);
  const [attachVitalsToConsultation, setAttachVitalsToConsultation] = useState(false);
  const [vitalsNotice, setVitalsNotice] = useState("");
  const [requestingVitals, setRequestingVitals] = useState(false);

  const displayedQueue = doctorId === null ? [] : queue;
  const displayedQueueNotice = doctorId === null
    ? "Ce compte n’est associé à aucun médecin. Demandez à l’administrateur de l’associer dans Utilisateurs et accès."
    : queueNotice;
  const displayedHistory = selected?.appointment?.status === "completed"
    ? history.filter((entry) => entry.appointmentId === selected.appointment?.id).slice(0, 1)
    : history.slice(0, 1);

  useEffect(() => {
    if (focusCare && history.length) setCareEditorId(history[0].id);
  }, [focusCare, history]);

  useEffect(() => {
    if (doctorId === null) return;
    let active = true;
    const refreshQueue = () => {
      void getDoctorServiceScope().then(rows=>{if(active){setServices(rows);if(serviceId&&!rows.some(row=>String(row.id)===serviceId))setServiceId("");}}).catch(()=>{});
      if(queueMode==='completed'){setQueueLoading(false);return;}
      setQueueLoading(true);
      void getConsultationQueue(queueRange?.to ?? localDateValue(), "waiting", queueMode === "overdue" ? "past" : queueRange ? "range" : "all", queueRange?.from, queueRange?.to,serviceId?Number(serviceId):undefined)
        .then((items) => {
          if (active) {
            setQueue(items);
            setQueueNotice("");
          }
        })
        .catch((error: unknown) => {
          console.error("Impossible de charger la file de consultations.", error);
          if (active) setQueueNotice(errorNotice(error));
        })
        .finally(() => {
          if (active) setQueueLoading(false);
        });
    };
    refreshQueue();
    const refreshInterval = window.setInterval(refreshQueue, 30_000);
    window.addEventListener("focus", refreshQueue);
    return () => {
      active = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener("focus", refreshQueue);
    };
  }, [queueRange?.from, queueRange?.to, doctorId, queueMode,serviceId]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    const refresh = () => void getPatientVitals(selected.patientId,{appointmentId:selected.appointment?.id??null}).then((record) => { if (active){setVitals(record);setVitalsError(false);setVitalsLoading(false);} }).catch(() => {if(active){setVitalsError(true);setVitalsLoading(false);}});
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [selected?.patientId, selected?.appointment?.id]);

  async function selectPatient(patient: ConsultationSelection) {
    setSelected(patient);
    setSavedDiagnosisContext(null);
    setHistory([]);
    setHistoryNotice("");
    setCareEditorId(null);
    setAntecedentDraft(patient.antecedent ?? "");
    setEditingAntecedent(false);
    setAntecedentNotice("");
    setSavedNotice("");
    setVitals(null);
    setVitalsLoading(true);
    setVitalsError(false);
    setAttachVitalsToConsultation(false);
    setVitalsNotice("");

    setForm({
      plainte: patient.appointment?.reason ?? "",
      examenClinique: "",
      diagnostic: "",
      traitSoins: "",
      hma: "",
      ca: "",
    });
    setHistoryLoading(true);
    try {
      setHistory(await getPatientConsultationHistory(patient.patientId));
    } catch (error) {
      console.error("Impossible de charger le parcours clinique du patient.", error);
      setHistoryNotice(errorNotice(error));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function requestVitals() {
    if (!selected) return;
    setRequestingVitals(true);
    try { await requestVitalsIntake(selected.patientId, selected.appointment?.id ?? null); setVitalsNotice("Demande envoyée à la file de prélèvement."); }
    catch { setVitalsNotice("Impossible d’envoyer la demande de constantes."); }
    finally { setRequestingVitals(false); }
  }

  async function saveAntecedent() {
    if (!selected) return;
    setSavingAntecedent(true);
    setAntecedentNotice("");
    try {
      const antecedent = await updateConsultationPatientAntecedent(selected.patientId, antecedentDraft);
      setSelected((current) => current?.patientId === selected.patientId ? { ...current, antecedent } : current);
      setAntecedentDraft(antecedent ?? "");
      setEditingAntecedent(false);
      setAntecedentNotice("Antécédents mis à jour.");
    } catch (error) {
      console.error("La mise à jour des antécédents a échoué.", error);
      setAntecedentNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte ne dispose pas du droit de modifier les antécédents."
        : "Impossible d’enregistrer les antécédents. Vérifiez la connexion puis réessayez.");
    } finally {
      setSavingAntecedent(false);
    }
  }

  async function searchPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = patientQuery.trim();
    if (!query) return;
    setPatientSearchLoading(true);
    setPatientSearchNotice("");
    try {
      const results = await searchConsultationPatients(query);
      setPatientSearchResults(results);
      if (!results.length) setPatientSearchNotice("Aucun patient ne correspond à cette recherche.");
    } catch (error) {
      console.error("La recherche directe du patient a échoué.", error);
      setPatientSearchNotice(errorNotice(error));
    } finally {
      setPatientSearchLoading(false);
    }
  }

  async function submitConsultation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setSavedNotice("");
    setHistoryNotice("");
    try {
      const saved = await saveConsultation({
        appointmentId: selected.appointment?.id ?? null,
        patientId: selected.patientId,
        vitalsId: selected.appointment ? null : attachVitalsToConsultation ? vitals?.id ?? null : null,
        ...form,
      });
      setSavedDiagnosisContext({patientId:selected.patientId,appointmentId:selected.appointment?.id??null,id:saved.id});
      setHistory((current) => [saved, ...current.filter((entry) => entry.id !== saved.id)]);
      setCareEditorId(canRecommendExams || canPrescribe || canReadResults ? saved.id : null);
      if (selected.appointment) {
        setQueue((current) => current.filter((entry) => entry.appointment.id !== selected.appointment?.id));
      }
      setSavedNotice(selected.appointment
        ? "Consultation enregistrée. Le rendez-vous est marqué comme réalisé."
        : "Consultation directe enregistrée au dossier du patient.");
      setForm({
        plainte: "",
        examenClinique: "",
        diagnostic: "",
        traitSoins: "",
        hma: "",
        ca: "",
      });
    } catch (error) {
      console.error("L’enregistrement de la consultation a échoué.", error);
      setHistoryNotice(errorNotice(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="consultation-workspace">
      <header className="welcome-row page-welcome">
        <div>
          <div className="date-label"><span className="date-dot" />{tr("PARCOURS DE SOINS")}</div>
          <h1>{tr("File de consultation")}</h1>
          <p>{tr("Retrouvez vos patients affectés, leur dossier et les dernières consultations enregistrées.")}</p>
        </div>
        <div className="consultation-queue-controls">
        <DateRangeFilter language={language} value={queueRange} onChange={(range) => { setQueueLoading(true); setQueueNotice(""); setQueueRange(range); }} initialPeriod="day" />
          <div className="consultation-queue-tabs" role="tablist" aria-label={tr("Filtrer la file de consultation")}>
            <button type="button" role="tab" id="consultations-waiting-tab" aria-selected={queueMode==="today"} aria-controls="consultations-waiting-panel" className={`secondary-button${queueMode === "today" ? " active" : ""}`} onClick={() => { setQueueMode("today"); setQueueRange(periodRange("day")); setSelected(null); }}>{tr("À consulter")}</button>
            <button type="button" role="tab" id="consultations-overdue-tab" aria-selected={queueMode==="overdue"} aria-controls="consultations-waiting-panel" className={`secondary-button${queueMode === "overdue" ? " active" : ""}`} onClick={() => { setQueueMode("overdue"); setQueueRange(null); setSelected(null); }}>{tr("Passés non réalisés")}</button>
            <button type="button" role="tab" id="consultations-completed-tab" aria-selected={queueMode==="completed"} aria-controls="consultations-completed-panel" className={`secondary-button${queueMode === "completed" ? " active" : ""}`} onClick={() => { setQueueMode("completed"); setSelected(null); }}>{tr("Patients consultés")}</button>
          </div>
        </div>
      </header>
      {displayedQueueNotice && <div className="access-notice" role="alert">{tr(displayedQueueNotice)}</div>}
      <section className="panel consultation-direct-search">
        <div className="consultation-search-heading">
          <span className="consultation-search-icon" aria-hidden="true">⌕</span>
          <div className="panel-heading"><div><h2>{tr("Rechercher un patient")}</h2><p>{tr("Pour démarrer une consultation sans rendez-vous, recherchez le dossier par nom ou numéro IDPat.")}</p></div></div>
        </div>
        <form className="consultation-patient-search" onSubmit={(event) => void searchPatients(event)}>
          <label className="consultation-search-input-wrap">
            <span>{tr("Nom complet ou IDPat")}</span>
            <input autoComplete="off" aria-label={tr("Nom complet ou IDPat")} value={patientQuery} onChange={(event) => { setPatientQuery(event.target.value); if (!event.target.value) { setPatientSearchResults([]); setPatientSearchNotice(""); } }} placeholder={tr("Ex. : Marie Dupont ou 1024")} />
          </label>
          {patientQuery && <button type="button" className="consultation-search-clear" onClick={() => { setPatientQuery(""); setPatientSearchResults([]); setPatientSearchNotice(""); }}>{tr("Effacer")}</button>}
          <button type="submit" className="primary-button" disabled={patientSearchLoading || !patientQuery.trim()}>{patientSearchLoading ? <><span className="consultation-search-spinner" aria-hidden="true" />{tr("Recherche en cours…")}</> : tr("Rechercher")}</button>
        </form>
        {patientSearchNotice && <p className="consultation-search-notice" role="status">{tr(patientSearchNotice)}</p>}
        {patientSearchResults.length > 0 && <div className="consultation-search-results" aria-live="polite">
          <div className="consultation-search-results-heading"><strong>{tr("Patients trouvés")}</strong><span>{patientSearchResults.length} / 20</span></div>
          {patientSearchResults.map((patient) => (
            <button type="button" className="consultation-search-result" key={patient.id} onClick={() => void selectPatient({
              patientId: patient.id,
              patientName: patient.name,
              birthDate: patient.birthDate,
              entityName: patient.entityName,
              antecedent: patient.antecedent,
              appointment: null,
            })}>
              <span className="consultation-result-avatar" aria-hidden="true">{patient.name.trim().charAt(0).toLocaleUpperCase()}</span>
              <span className="consultation-result-copy"><strong>{patient.name}</strong><small>IDPat #{patient.id} · {patient.entityName}</small>{patient.antecedent && <small className="consultation-result-antecedent">{tr("Antécédents")} : {patient.antecedent}</small>}</span>
              <span className="consultation-result-action">{tr("Ouvrir le dossier")} <span aria-hidden="true">→</span></span>
            </button>
          ))}
        </div>}
      </section>
      {queueMode==='completed'&&<ConsultedPatientsTab key={`${queueRange?.from??'all'}:${queueRange?.to??'all'}:${serviceId}`} language={language} range={queueRange} serviceId={serviceId} services={services} onServiceChange={id=>{setServiceId(id);setSelected(null);}} canPrescribe={canPrescribe} canRecommendExams={canRecommendExams} canReadResults={canReadResults}/>}
      <div className={`consultation-layout${queueMode==='completed'?' consultation-layout-completed':''}`}>
        <section className="panel consultation-queue" id="consultations-waiting-panel" role="tabpanel" aria-labelledby={queueMode==="overdue"?"consultations-overdue-tab":"consultations-waiting-tab"} style={{display:queueMode==="completed"?"none":undefined}}>
          <div className="consultation-service-filter"><label>{tr("Patients des services autorisés")}<select value={serviceId} onChange={event=>{setServiceId(event.target.value);setSelected(null);}}><option value="">{tr("Tous mes services")}</option>{services.map(service=><option key={service.id} value={service.id}>{service.name}{service.isPrimary?` · ${tr("Principal")}`:""}</option>)}</select></label><p>{tr("La file inclut vos patients affectés et ceux de votre service principal ou des services autorisés par l’administrateur.")}</p></div>
          <div className="panel-heading"><div><h2>{tr(queueMode === "completed" ? "Consultations réalisées" : queueMode === "overdue" ? "Rendez-vous passés non réalisés" : "Patients en attente")}</h2><p>{displayedQueue.length} {tr("rendez-vous affecté(s)")}</p></div></div>
          {queueLoading && <p className="consultation-muted">{tr("Chargement de la file…")}</p>}
          {!queueLoading && !displayedQueue.length && !displayedQueueNotice && <div className="empty-state"><span>✓</span><strong>{tr(queueMode === "completed" ? "Aucune consultation réalisée pour cette période." : queueMode === "overdue" ? "Aucun rendez-vous non réalisé pour cette spécialité." : "Aucun patient en attente.")}</strong><p>{tr("Les rendez-vous de vos services autorisés apparaîtront ici.")}</p></div>}
          {!queueLoading && displayedQueue.map((item) => {
            const appointment = item.appointment;
            return (
              <button
                type="button"
                className={`consultation-queue-item${selected?.appointment?.id === appointment.id ? " selected" : ""}`}
                key={appointment.id}
                onClick={() => void selectPatient({
                  patientId: appointment.patientId,
                  patientName: appointment.patientName,
                  birthDate: item.patient.birthDate,
                  entityName: item.patient.entityName,
                  antecedent: item.patient.antecedent,
                  appointment,
                })}
              >
                <span className="consultation-queue-time">{appointment.time}</span>
                <span className="consultation-queue-details">
                  <strong>{appointment.patientName}</strong>
                  <small>{formatPatientAge(language, item.patient.birthDate)} · {item.patient.entityName}</small>
                  <small className="consultation-service-label">{appointment.specialty}</small>
                  <small>{appointment.doctor} · {formatClinicalDate(language, `${appointment.date}T${appointment.time}:00`)}</small>
                  <small>{appointment.reason}</small>
                  {appointment.status === "completed" && <small className="consultation-completed-badge">{tr("Consultation réalisée")} · {tr("Ouvrir le dossier clinique")}</small>}
                </span>
              </button>
            );
          })}
        </section>

        <section className="panel consultation-detail" style={{display:queueMode==="completed"&&!selected?"none":undefined}}>
          {!selected
            ? <div className="empty-state"><span><i className="icon-stethoscope" /></span><strong>{tr("Sélectionnez un patient")}</strong><p>{tr("Les antécédents et les consultations antérieures s’afficheront ici.")}</p></div>
            : <>
                <div className="consultation-patient-heading">
                  <div><span className="modal-kicker">{tr("DOSSIER PATIENT")} · IDPat #{selected.patientId}</span><h2>{selected.patientName}</h2><p>{formatPatientAge(language, selected.birthDate)} · {tr("Affiliation")} : <strong>{selected.entityName}</strong></p></div>
                  <span className="consultation-specialty">{selected.appointment?.specialty ?? tr("Consultation directe")}</span>
                </div>
                {canReadResults&&<PatientCriticalLabAlerts key={selected.patientId} patientId={selected.patientId}/>}
                <section className="consultation-antecedent consultation-antecedent-alert">
                  <div className="consultation-antecedent-heading"><span aria-hidden="true">!</span><div><strong>{tr("Antécédents du patient")}</strong><small>{tr("À vérifier et à actualiser si nécessaire")}</small></div>{canUpdateAntecedent && !editingAntecedent && <button type="button" className="consultation-antecedent-edit" onClick={() => { setAntecedentDraft(selected.antecedent ?? ""); setEditingAntecedent(true); setAntecedentNotice(""); }}>{tr("Mettre à jour")}</button>}</div>
                  {editingAntecedent ? <div className="consultation-antecedent-editor"><textarea autoFocus maxLength={20_000} rows={4} value={antecedentDraft} onChange={(event) => setAntecedentDraft(event.target.value)} placeholder={tr("Saisissez les antécédents connus du patient…")} /><div><button type="button" className="cancel-button" disabled={savingAntecedent} onClick={() => { setAntecedentDraft(selected.antecedent ?? ""); setEditingAntecedent(false); }}>{tr("Annuler")}</button><button type="button" className="primary-button" disabled={savingAntecedent} onClick={() => void saveAntecedent()}>{tr(savingAntecedent ? "Enregistrement…" : "Enregistrer les antécédents")}</button></div></div> : <p>{selected.antecedent || tr("Aucun antécédent renseigné.")}</p>}
                  {antecedentNotice && <small className={`consultation-antecedent-notice${antecedentNotice === "Antécédents mis à jour." ? " success" : ""}`} role="status">{tr(antecedentNotice)}</small>}
                </section>
                <dl className="consultation-facts">
                  {selected.appointment && <div><dt>{tr("Rendez-vous")}</dt><dd>{selected.appointment.date} · {selected.appointment.time}</dd></div>}
                  {selected.appointment && <div><dt>{tr("Médecin affecté")}</dt><dd>{selected.appointment.doctor}</dd></div>}
                  {selected.appointment && <div><dt>{tr("Motif")}</dt><dd>{selected.appointment.reason}</dd></div>}
                </dl>
                <section className="consultation-history">
                  <div className="panel-heading"><div><h3>{tr("Dernière consultation")}</h3><p>{tr("Consultation la plus récente enregistrée pour ce patient.")}</p></div></div>
                  {historyLoading && <p className="consultation-muted">{tr("Chargement de l’historique…")}</p>}
                  {historyNotice && <div className="access-notice" role="alert">{tr(historyNotice)}</div>}
                  {!historyLoading && !displayedHistory.length && !historyNotice && <p className="consultation-muted">{tr(selected.appointment?.status === "completed" ? "Aucune consultation clinique liée à ce rendez-vous." : "Aucune consultation antérieure enregistrée.")}</p>}
                  {displayedHistory.map((entry) => (
                    <article className="consultation-history-entry" key={entry.id}>
                      <div className="consultation-history-meta"><strong>{formatClinicalDate(language, entry.consultedAt)}</strong><span>{entry.doctor} · {entry.specialty}</span></div>
                      <p><strong>{tr("Plainte")} :</strong> {entry.plainte}</p>
                      <p><strong>{tr("Examen clinique")} :</strong> {entry.examenClinique}</p>
                      <p><strong>{tr("Diagnostic")} :</strong> {entry.diagnostic}</p>
                      <p><strong>{tr("Traitement / Recommandation")} :</strong> {entry.traitSoins}</p>
                      {entry.hma && <p><strong>{tr("HMA")} :</strong> {entry.hma}</p>}
                      {entry.ca && <p><strong>{tr("CA")} :</strong> {entry.ca}</p>}
                      {(canRecommendExams || canPrescribe || canReadResults) && <button type="button" className="consultation-care-toggle" aria-expanded={careEditorId === entry.id} onClick={() => setCareEditorId((current) => current === entry.id ? null : entry.id)}>{tr(careEditorId === entry.id ? "Masquer recommandations et prescriptions" : "Examens, résultats et prescriptions")}</button>}
                      {careEditorId === entry.id && <ConsultationCarePanel consultationId={entry.id} language={language} canRecommendExams={canRecommendExams} canPrescribe={canPrescribe} />}
                    </article>
                  ))}
                </section>
                <section className="consultation-vitals">
                    <div><strong>{tr("Dernières constantes")}</strong>{vitals && <small>{vitals.date} · {vitals.time} · {vitals.appointmentId != null ? `${tr("Rendez-vous")} #${vitals.appointmentId}${selected.appointment?.id === vitals.appointmentId ? ` · ${tr("ce rendez-vous")}` : ` · ${tr("autre rendez-vous")}`}` : vitals.consultationId != null ? `${tr("Consultation")} #${vitals.consultationId}` : tr("sans rattachement clinique")}</small>}</div>
                    {vitalsLoading ? <p role="status">{tr("Chargement des constantes du rendez-vous…")}</p> : vitalsError ? <p role="alert">{tr("Impossible de vérifier les constantes. Réessayez avant de conclure à une absence de prélèvement.")}</p> : vitals ? <p>{[["Température", vitals.temperature === null ? null : `${vitals.temperature} °C`], ["Poids", vitals.weight === null ? null : `${vitals.weight} kg`], ["Taille", vitals.height === null ? null : `${vitals.height} cm`], ["TA", vitals.systolic === null && vitals.diastolic === null ? null : `${vitals.systolic ?? "—"}/${vitals.diastolic ?? "—"}`], ["Pouls", vitals.pulse === null ? null : `${vitals.pulse} bpm`], ["PT", vitals.pt]].filter((item) => item[1] !== null).map(([label, value]) => <span key={String(label)}>{tr(String(label))} {String(value)}</span>)}</p> : <p className="consultation-vitals-pending" role="status"><strong>⚠ {tr("Patient non encore prélevé pour ce rendez-vous ou cette consultation.")}</strong> {tr("Demandez le prélèvement des constantes avant de poursuivre.")}</p>}
                    {vitalsNotice && <small role="status">{tr(vitalsNotice)}</small>}
                    {!selected.appointment && vitals && <label className="consultation-vitals-link"><input type="checkbox" checked={attachVitalsToConsultation} disabled={vitals.appointmentId != null || vitals.consultationId != null} onChange={(event) => setAttachVitalsToConsultation(event.target.checked)} /><span>{vitals.appointmentId != null ? `${tr("Ces constantes appartiennent au rendez-vous")} #${vitals.appointmentId}.` : vitals.consultationId != null ? `${tr("Ces constantes sont déjà rattachées à la consultation")} #${vitals.consultationId}.` : tr("Rattacher explicitement ces constantes à la consultation directe en cours")}</span></label>}
                    {canRequestVitals && <button type="button" className="secondary-button" disabled={requestingVitals} onClick={() => void requestVitals()}>{tr(requestingVitals ? "Envoi…" : "Demander la prise des constantes")}</button>}
                </section>
                {canCreate && selected.appointment?.status !== "completed" && (
                  <form className="consultation-note-form" onSubmit={(event) => void submitConsultation(event)}>
                    <div className="panel-heading"><div><h3>{tr("Consigner la consultation")}</h3><p>{tr(selected.appointment ? "L’enregistrement clôt le rendez-vous et ajoute cette consultation à l’historique du patient." : "Cette consultation directe sera ajoutée à l’historique du patient sans créer de rendez-vous.")}</p></div></div>
                    {savedNotice && <div className="consultation-success" role="status">{tr(savedNotice)}</div>}
                    <label>{tr("Plainte")}<ContentTextarea value={form.plainte} onChange={(plainte) => setForm((current) => ({ ...current, plainte }))} /></label>
                    <label>{tr("Examen clinique")}<ContentTextarea value={form.examenClinique} onChange={(examenClinique) => setForm((current) => ({ ...current, examenClinique }))} rows={3} /></label>
                    <label>{tr("Diagnostic")}<ContentTextarea value={form.diagnostic} onChange={(diagnostic) => setForm((current) => ({ ...current, diagnostic }))} /></label>
                    <label>{tr("Traitement / Recommandation")}<ContentTextarea value={form.traitSoins} onChange={(traitSoins) => setForm((current) => ({ ...current, traitSoins }))} rows={3} /></label>
                    <label>{tr("HMA")}<ContentTextarea value={form.hma} onChange={(hma) => setForm((current) => ({ ...current, hma }))} rows={3} required={false} /></label>
                    <label>{tr("CA")}<ContentTextarea value={form.ca} onChange={(ca) => setForm((current) => ({ ...current, ca }))} rows={3} required={false} /></label>
                    <button className="primary-button" type="submit" disabled={saving}>{tr(saving ? "Enregistrement…" : "Enregistrer la consultation")}</button>
                  </form>
                )}
                <StructuredDiagnosticsPanel key={selected.patientId} patientId={selected.patientId} consultationId={currentDiagnosticConsultation(selected.patientId,selected.appointment,savedDiagnosisContext,history)}/>
              </>}
        </section>
      </div>
    </section>
  );
}
