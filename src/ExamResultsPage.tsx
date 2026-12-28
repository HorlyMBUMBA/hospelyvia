import {LabResultFlags} from './LabResultFlags';
import {ExamReferenceSelector} from "./ExamReferenceSelector";
import {LabReferenceConfiguration} from "./LabReferenceConfiguration";
import { ExternalExamResult } from "./ExamReferralControls";
import { referralLabel } from "../shared/exam-referrals.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthApiError, getExamResults, markExamPerformed, saveExamResult, type ExamResultRecord } from "./authApi";
import { translate, type Language } from "./i18n";
import { formatPatientAge, formatClinicalDate } from "./patientFormatting";
import { DateRangeFilter } from "./DateRangeFilter";
import { periodRange, type DateRange } from "./dateRange";

type ResultFilter = "all" | "pending" | "completed";
type ConsultationResultGroup = { id: number; patientId: number; patientName: string; patientGender: string; patientBirthDate: string | null; doctorName: string | null; exams: ExamResultRecord[] };

function isExamPerformed(exam: ExamResultRecord): boolean {
  return exam.executionLocation === "external" ? exam.referralStatus === "result_received" : /réalisé|realise|effectué|effectue|terminé|termine/i.test(exam.status);
}

function currentDateTime() {
  const now = new Date();
  return {
    date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
    time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
  };
}

export function ExamResultsPage({ language, canUpdate, onBack }: { language: Language; canUpdate: boolean; onBack: () => void }) {
  const [measurements,setMeasurements]=useState<Array<{referenceId:number;value:string;unit:string}>|undefined>();
  const [referenceIds,setReferenceIds]=useState<number[]|undefined>(),[referenceContext,setReferenceContext]=useState("general");
  const handleReferenceChange=useCallback((ids:number[]|undefined,context:string)=>{setReferenceIds(ids);setReferenceContext(context);},[]);
  const [configuringReferences,setConfiguringReferences]=useState(false);
  const tr = (value: string) => translate(language, value);
  const [records, setRecords] = useState<ExamResultRecord[]>([]);
  const [selectedConsultationId, setSelectedConsultationId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<ResultFilter>("pending");
  const [locationFilter, setLocationFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [dateRange, setDateRange] = useState<DateRange | null>(() => periodRange("day"));
  const [result, setResult] = useState("");
  const [resultDate, setResultDate] = useState(currentDateTime().date);
  const [resultTime, setResultTime] = useState(currentDateTime().time);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [markingPerformed, setMarkingPerformed] = useState(false);
  const [notice, setNotice] = useState("");
  const refreshSequence = useRef(0);

  async function refresh() {
    const requestSequence = ++refreshSequence.current;
    setLoading(true);
    try {
      const data = await getExamResults(dateRange?.from, dateRange?.to);
      if (requestSequence !== refreshSequence.current) return;
      setRecords(data);
      setNotice("");
    } catch (error) {
      if (requestSequence !== refreshSequence.current) return;
      console.error("Chargement des examens du laboratoire impossible.", error);
      setNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas accès aux résultats des examens."
        : "Impossible de charger les examens. Vérifiez le serveur puis actualisez la page.");
    } finally { if (requestSequence === refreshSequence.current) setLoading(false); }
  }

  useEffect(() => { void refresh(); }, [dateRange?.from, dateRange?.to]);

  const filteredRecords = useMemo(() => records.filter((exam) => {
    const hasResult = exam.result !== null;
    const matchesStatus = filter === "all" || (filter === "pending" ? !hasResult : hasResult);
    const searchable = `${exam.patientName} ${exam.patientId} ${exam.examName} ${exam.category ?? ""} ${exam.doctorName ?? ""} ${exam.externalProvider ?? ""}`.toLocaleLowerCase(language);
    const matchesQuery = searchable.includes(query.trim().toLocaleLowerCase(language));
    const matchesDate = !dateRange || (exam.date >= dateRange.from && exam.date <= dateRange.to) || (exam.resultDate !== null && exam.resultDate >= dateRange.from && exam.resultDate <= dateRange.to);
    return matchesStatus && matchesQuery && matchesDate && (locationFilter === "all" || exam.executionLocation === locationFilter);
  }), [records, filter, query, dateRange, language, locationFilter]);

  const consultationGroups = useMemo<ConsultationResultGroup[]>(() => {
    const grouped = new Map<number, ExamResultRecord[]>();
    for (const exam of filteredRecords) grouped.set(exam.consultationId, [...(grouped.get(exam.consultationId) ?? []), exam]);
    return [...grouped.entries()].map(([id, exams]) => ({
      id, patientId: exams[0].patientId, patientName: exams[0].patientName, patientGender: exams[0].patientGender,
      patientBirthDate: exams[0].patientBirthDate, doctorName: exams[0].doctorName, exams,
    })).sort((a, b) => a.patientName.localeCompare(b.patientName, language) || b.id - a.id);
  }, [filteredRecords, language]);

  const selectedGroup = consultationGroups.find((group) => group.id === selectedConsultationId) ?? consultationGroups[0] ?? null;
  const selected = selectedGroup?.exams.find((exam) => exam.id === selectedId) ?? selectedGroup?.exams[0] ?? null;

  useEffect(() => {
    if (!selected) {
      setSelectedConsultationId(null);
      setSelectedId(null);
      setResult("");
      setResultDate(currentDateTime().date);
      setResultTime(currentDateTime().time);
      return;
    }
    setSelectedConsultationId(selected.consultationId);
    setSelectedId(selected.id);
    setResult(selected.result ?? "");
    setResultDate(selected.resultDate ?? currentDateTime().date);
    setResultTime(selected.resultTime ?? currentDateTime().time);
  }, [selected?.id]);

  function selectConsultation(group: ConsultationResultGroup) {
    setSelectedConsultationId(group.id);
    setSelectedId(group.exams[0]?.id ?? null);
    const first = group.exams[0];
    setResult(first?.result ?? "");
    setResultDate(first?.resultDate ?? currentDateTime().date);
    setResultTime(first?.resultTime ?? currentDateTime().time);
    setNotice("");
  }

  function selectExam(exam: ExamResultRecord) {
    setSelectedId(exam.id);
    setResult(exam.result ?? "");
    setResultDate(exam.resultDate ?? currentDateTime().date);
    setResultTime(exam.resultTime ?? currentDateTime().time);
    setNotice("");
  }

  async function submitResult(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || (!result.trim()&&!measurements?.some(m=>m.value.trim())) || !resultDate || !resultTime) return;
    setSaving(true);
    setNotice("");
    try {
      await saveExamResult(selected.id, {measurements,referenceIds,referenceContext, result: result.trim() || "Mesures structurées enregistrées avec ce résultat.", date: resultDate, time: resultTime });
      await refresh();
      setSelectedId(selected.id);
      setNotice("Résultat enregistré. Le statut de l’examen est maintenant réalisé.");
    } catch (error) {
      console.error("Enregistrement du résultat impossible.", error);
      setNotice(error instanceof AuthApiError && ["reference_not_applicable","reference_date_changed"].includes(error.code)
        ? "Référence non applicable ou date modifiée : vérifiez la méthode, l’appareil, le contexte et resélectionnez les références pour ce patient."
        : error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas le droit d’enregistrer les résultats."
        : "Le résultat n’a pas pu être enregistré. Vérifiez les champs puis réessayez.");
    } finally { setSaving(false); }
  }

  async function markSelectedExamPerformed() {
    if (!selected || selected.executionLocation === "external" || isExamPerformed(selected) || markingPerformed) return;
    setMarkingPerformed(true);
    setNotice("");
    try {
      await markExamPerformed(selected.id);
      await refresh();
      setSelectedId(selected.id);
      setNotice("Examen marqué comme effectué. Le résultat peut être saisi ou complété ensuite.");
    } catch (error) {
      console.error("Mise à jour du statut de l’examen impossible.", error);
      setNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas le droit de modifier le statut de l’examen."
        : "Impossible de marquer cet examen comme effectué.");
    } finally { setMarkingPerformed(false); }
  }

  const pendingCount = records.filter((exam) => exam.result === null).length;
  const completedCount = records.length - pendingCount;

  if(configuringReferences)return <LabReferenceConfiguration canUpdate={canUpdate} onBack={()=>setConfiguringReferences(false)}/>;
  return <section className="consultation-workspace exam-results-workspace">
    {canUpdate&&<button className="secondary-button" onClick={()=>setConfiguringReferences(true)}>Configurer les références des examens</button>}
    <header className="welcome-row page-welcome"><div><div className="date-label"><span className="date-dot" />{tr("LABORATOIRE")}</div><h1>{tr("Résultats des examens")}</h1><p>{tr("Retrouvez les examens prescrits, saisissez les résultats et consultez les valeurs de référence.")}</p></div><button className="secondary-button" onClick={onBack}>{tr("Retour au tableau de bord")}</button></header>
    {notice && <div className="access-notice" role="status">{tr(notice)}</div>}
    <div className="exam-results-filters">
      <div className="exam-results-status-filters" role="tablist" aria-label={tr("Filtrer les examens par statut")}>
        {(["pending", "completed", "all"] as const).map((item) => <button type="button" role="tab" aria-selected={filter === item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)} key={item}>{tr(item === "pending" ? "À traiter" : item === "completed" ? "Résultats saisis" : "Tous")}<span>{item === "pending" ? pendingCount : item === "completed" ? completedCount : records.length}</span></button>)}
      </div>
      <div className="exam-results-filter-fields">
        <label>{tr("Patient, IdPat ou examen")}<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Rechercher...")} /></label>
        <label>{tr("Lieu de réalisation")}<select value={locationFilter} onChange={event=>setLocationFilter(event.target.value)}><option value="all">{tr("Tous les examens")}</option><option value="internal">{tr("Sur place")}</option><option value="external">{tr("Orientations externes")}</option></select></label>
        <DateRangeFilter language={language} value={dateRange} onChange={setDateRange} initialPeriod="day" />
        {(query || dateRange || filter !== "pending") && <button type="button" className="secondary-button" onClick={() => { setQuery(""); setDateRange(null); setFilter("pending"); }}>{tr("Réinitialiser")}</button>}
      </div>
    </div>

    <div className="exam-results-layout">
      <section className="panel exam-results-queue"><div className="panel-heading"><div><h2>{tr("File des examens")}</h2><p>{consultationGroups.length} {tr("consultation(s)")} · {filteredRecords.length} {tr("examen(s)")}</p></div><button type="button" className="secondary-button" disabled={loading} onClick={() => void refresh()}>{tr("Actualiser")}</button></div>
        {loading ? <p className="consultation-muted">{tr("Chargement des examens…")}</p> : consultationGroups.length === 0 ? <div className="vitals-empty-panel"><span className="vitals-empty-icon">✓</span><h2>{tr("Aucun examen à afficher")}</h2><p>{tr("Modifiez les filtres ou vérifiez les examens prescrits par les médecins.")}</p></div> : <div className="exam-results-queue-list">{consultationGroups.map((group) => {
          const pendingInGroup = group.exams.filter((exam) => exam.result === null).length;
          const performedInGroup = group.exams.filter((exam) => isExamPerformed(exam)).length;
          const groupStatus = performedInGroup === group.exams.length ? "completed" : performedInGroup > 0 ? "partial" : "pending";
          return <button type="button" key={group.id} className={`exam-results-queue-item exam-results-consultation-item${selectedGroup?.id === group.id ? " selected" : ""}`} aria-pressed={selectedGroup?.id === group.id} onClick={() => selectConsultation(group)}>
            <span className={`exam-results-queue-status ${groupStatus}`}>{tr(groupStatus === "completed" ? "Examens effectués" : groupStatus === "partial" ? "Partiellement effectué" : "À effectuer")}</span>
            <strong>{group.patientName}</strong><small>IdPat #{group.patientId} · {group.patientGender}{group.patientBirthDate ? ` · ${formatPatientAge(language, group.patientBirthDate)}` : ""}</small>
            <span>{tr("Consultation")} #IdCons {group.id}</span><small>{group.exams.length} {tr("examen(s)")} · {pendingInGroup} {tr("résultat(s) en attente")}</small>
            {group.doctorName && <small>{tr("Médecin prescripteur")} : {group.doctorName}</small>}
          </button>;
        })}</div>}
      </section>

      <section className="panel exam-results-editor">
        {!selectedGroup || !selected ? <div className="vitals-empty-panel"><span className="vitals-empty-icon">LAB</span><h2>{tr("Sélectionnez une consultation")}</h2><p>{tr("Les informations du patient et la liste de ses examens s’afficheront ici.")}</p></div> : <>
          <div className="exam-results-patient-card"><span className="modal-kicker">{tr("DOSSIER PATIENT")} · IdPat #{selectedGroup.patientId} · IdCons #{selectedGroup.id}</span><h2>{selectedGroup.patientName}</h2><p>{selectedGroup.patientGender}{selectedGroup.patientBirthDate ? ` · ${formatPatientAge(language, selectedGroup.patientBirthDate)}` : ""}</p><div><span className="exam-results-queue-status">{tr("Examens de cette consultation")} · {selectedGroup.exams.length}</span><small>{selectedGroup.doctorName ? `${tr("Médecin prescripteur")} : ${selectedGroup.doctorName}` : ""}</small></div></div>
          <section className="exam-results-consultation-exams"><h3>{tr("Examens de cette consultation")}</h3>{selectedGroup.exams.map((exam) => <button type="button" key={exam.id} className={`exam-results-exam-choice${selected.id === exam.id ? " active" : ""}`} onClick={() => selectExam(exam)}><span><strong>{exam.category ? `${exam.category} · ` : ""}{exam.examName}</strong><small>#{exam.id} · {tr("Désignation")} : {exam.examName} · {formatClinicalDate(language, `${exam.date}T${exam.time}:00`)}</small><small>{tr(exam.result === null ? "Résultat en attente" : "Résultat saisi")}</small></span><span className={`exam-results-queue-status ${isExamPerformed(exam) ? "completed" : "pending"}`}>{tr(exam.executionLocation === "external" ? referralLabel(exam.referralStatus) : isExamPerformed(exam) ? "Examen effectué" : "À effectuer")}</span></button>)}</section>
          <div className="exam-results-exam-heading"><small>{tr("CATÉGORIE")} · {selected.category ?? tr("Non catégorisé")}</small><h3>{selected.examName}</h3><p>{tr("Médecin prescripteur")} : {selected.doctorName ?? tr("Non renseigné")}</p><div className="exam-results-performed-control"><span className={`exam-results-queue-status ${isExamPerformed(selected) ? "completed" : "pending"}`}>{tr(selected.executionLocation === "external" ? referralLabel(selected.referralStatus) : isExamPerformed(selected) ? "Examen effectué" : "Examen non effectué")}</span>{canUpdate && selected.executionLocation !== "external" && !isExamPerformed(selected) && <button type="button" className="secondary-button" disabled={markingPerformed} onClick={() => void markSelectedExamPerformed()}>{tr(markingPerformed ? "Mise à jour…" : "Marquer comme effectué")}</button>}</div></div>
          {selected.executionLocation === "internal" && selected.result && <LabResultFlags assessments={selected.assessments}/>}
          {selected.executionLocation === "internal" && !selected.referenceValues && <div className="exam-results-reference" role="status"><strong>Références du laboratoire non validées</strong><span>Aucun intervalle applicable validé n’est disponible. Consulter le biologiste et les références de la méthode utilisée.</span></div>}
          {selected.executionLocation === "internal" && selected.referenceValues && <div className="exam-results-reference"><strong>{tr("Références enregistrées avec ce résultat")}</strong><span>{selected.referenceValues}</span></div>}
          {selected.executionLocation === "external" ? <ExternalExamResult key={selected.id} exam={selected} language={language} canUpdate={canUpdate} onSaved={refresh}/> : canUpdate ? <form className="exam-results-entry" onSubmit={(event) => void submitResult(event)}><ExamReferenceSelector key={selected.id} examId={selected.id} date={resultDate} existing={selected.referenceValues} existingAssessments={selected.assessments} onMeasurements={setMeasurements} onChange={handleReferenceChange}/><label>{tr("Compte rendu / observations (facultatifs si mesures numériques)")}<textarea required={!measurements?.some(m=>m.value.trim())} maxLength={20_000} rows={7} value={result} onChange={(event) => setResult(event.target.value)} placeholder={tr("Saisir le résultat, les mesures et les observations du laboratoire…")} /></label><div className="exam-results-date-fields"><label>{tr("Date du résultat")}<input type="date" required value={resultDate} onChange={(event) => setResultDate(event.target.value)} /></label><label>{tr("Heure du résultat")}<input type="time" required value={resultTime} onChange={(event) => setResultTime(event.target.value)} /></label></div><button type="submit" className="primary-button" disabled={saving || (!result.trim()&&!measurements?.some(m=>m.value.trim()))}>{tr(saving ? "Enregistrement…" : selected.result === null ? "Enregistrer le résultat" : "Mettre à jour le résultat")}</button></form> : selected.result ? <div className="exam-results-readonly"><h4>{tr("Résultat saisi")}</h4><p>{selected.result}</p><small>{selected.resultDate && formatClinicalDate(language, `${selected.resultDate}T${selected.resultTime ?? "00:00"}:00`)}</small></div> : <p className="consultation-result-pending">{tr("Résultat en attente")}</p>}
        </>}
      </section>
    </div>
  </section>;
}
