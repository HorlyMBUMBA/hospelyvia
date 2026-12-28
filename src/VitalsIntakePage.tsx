import { useEffect, useState } from "react";
import { AuthApiError, getPatientVitalsHistory, getVitalsIntakeQueue, recordPatientVitals, recordVitalsIntake, type VitalsIntakeRequest, type VitalsRecord } from "./authApi";
import { translate, type Language } from "./i18n";

const fields = [
  ["temperature", "Température (°C)"], ["weight", "Poids (kg)"], ["height", "Taille (cm)"], ["pt", "PT"],
  ["systolic", "TA systolique"], ["diastolic", "TA diastolique"], ["pulse", "Pouls (bpm)"],
] as const;

type VitalsSelection = { id: number; patientId: number; patientName: string; createdAt: string; isRequest: boolean; appointmentId: number | null; appointmentDate?: string | null; appointmentTime?: string | null };

export function VitalsIntakePage({ language, initialPatient, onTargetConsumed, onBack }: { language: Language; initialPatient: { id: number; name: string; appointmentId: number } | null; onTargetConsumed: () => void; onBack: () => void }) {
  const tr = (value: string) => translate(language, value);
  const [requests, setRequests] = useState<VitalsIntakeRequest[]>([]);
  const [selected, setSelected] = useState<VitalsSelection | null>(initialPatient ? { id: initialPatient.id, patientId: initialPatient.id, patientName: initialPatient.name, createdAt: "", isRequest: false, appointmentId: initialPatient.appointmentId } : null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<VitalsRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  async function refresh() {
    try { setRequests(await getVitalsIntakeQueue()); }
    catch (error) { setNotice(error instanceof AuthApiError && error.code === "permission_denied" ? "Votre compte n’a pas accès à cette file." : "Impossible de charger la file de prélèvement."); }
  }

  async function refreshHistory(patientId: number) {
    setHistoryLoading(true);
    try { setHistory(await getPatientVitalsHistory(patientId)); }
    catch { setHistory([]); setNotice("Impossible de charger l’historique des prélèvements."); }
    finally { setHistoryLoading(false); }
  }

  useEffect(() => { void refresh(); const timer = window.setInterval(() => void refresh(), 20000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!initialPatient) return;
    setSelected({ id: initialPatient.id, patientId: initialPatient.id, patientName: initialPatient.name, createdAt: "", isRequest: false, appointmentId: initialPatient.appointmentId });
    setValues({});
  }, [initialPatient?.id, initialPatient?.name, initialPatient?.appointmentId]);
  useEffect(() => {
    if (selected) void refreshHistory(selected.patientId);
    else setHistory([]);
  }, [selected?.patientId]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setNotice("");
    try {
      if (selected.isRequest) await recordVitalsIntake(selected.id, values);
      else await recordPatientVitals(selected.patientId, values, selected.appointmentId);
      setValues({});
      setSelected((current) => current ? { ...current, isRequest: false } : null);
      onTargetConsumed();
      setNotice("Constantes enregistrées. Elles sont maintenant disponibles dans le dossier médical.");
      await Promise.all([refresh(), refreshHistory(selected.patientId)]);
    } catch {
      setNotice("L’enregistrement a échoué. Vérifiez les valeurs et réessayez.");
    } finally { setSaving(false); }
  }

  function selectRequest(request: VitalsIntakeRequest) {
    setSelected({ ...request, isRequest: true });
    setValues({});
  }

  const valueFor = (record: VitalsRecord, key: typeof fields[number][0]) => {
    if (key === "temperature") return record.temperature;
    if (key === "weight") return record.weight;
    if (key === "height") return record.height;
    if (key === "systolic") return record.systolic;
    if (key === "diastolic") return record.diastolic;
    if (key === "pulse") return record.pulse;
    return record.pt;
  };

  return <section className="consultation-workspace vitals-intake-workspace">
    <header className="welcome-row page-welcome">
      <div><div className="date-label"><span className="date-dot" />{tr("ACCUEIL & TRIAGE")}</div><h1>{tr("Prélèvement des signes vitaux")}</h1><p>{tr("Enregistrez directement les constantes depuis le rendez-vous affecté ou traitez les alertes médicales.")}</p></div>
      <button className="secondary-button" onClick={onBack}>{tr("Retour au tableau de bord")}</button>
    </header>
    {notice && <div className="access-notice" role="status">{tr(notice)}</div>}
    {requests.length > 0 && <div className="vitals-request-alert" role="alert"><span className="vitals-urgent-pulse">!</span><span><strong>{tr("ALERTE PRIORITAIRE — demande du médecin")}</strong><small>{requests.length} {tr("patient(s) attendent une prise des constantes. Ouvrez une demande pour la traiter sans délai.")}</small></span></div>}

    <div className="vitals-intake-layout">
      <section className="panel consultation-queue vitals-alerts-panel">
        <div className="panel-heading"><div><h2>{tr("Alertes médicales à traiter")}</h2><p>{requests.length} {tr("demande(s) urgente(s)")}</p></div></div>
        {!requests.length ? <p className="consultation-muted">{tr("Aucune alerte médicale. Pour un prélèvement programmé, ouvrez le rendez-vous depuis le planning.")}</p> : requests.map((request) => <button type="button" key={request.id} className={`consultation-queue-item${selected?.isRequest && selected.id === request.id ? " selected" : ""}`} onClick={() => selectRequest(request)}><span className="consultation-queue-time">#{request.patientId}</span><span className="consultation-queue-details"><strong>{request.patientName}</strong><small>{request.appointmentId ? `${tr("Rendez-vous")} #${request.appointmentId} · ${request.appointmentDate ?? ""} ${request.appointmentTime ?? ""}` : tr("Demande directe · sans rendez-vous")}</small><small>{tr("Demande du médecin ·")} {request.createdAt}</small><small className="vitals-alert-label">{tr("À traiter en priorité")}</small></span></button>)}
      </section>

      <section className="panel consultation-detail vitals-entry-panel">
        {selected ? <>
          <form className="vitals-record-form" onSubmit={(event) => void submit(event)}>
            <div className="panel-heading"><div><span className="modal-kicker">{tr(selected.isRequest ? "ALERTE MÉDICALE" : "PRÉLÈVEMENT DIRECT")}</span><h2>{tr("Constantes du patient")}</h2><p>{selected.patientName} · IDPat #{selected.patientId}{selected.appointmentId ? ` · ${tr("Rendez-vous")} #${selected.appointmentId}` : ` · ${tr("Sans rendez-vous")}`}</p></div></div>
            <div className="vitals-entry-fields">{fields.map(([key, label]) => <label key={key}>{tr(label)}<input type="number" step="any" min="0" value={values[key] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} /></label>)}</div>
            <button className="primary-button" type="submit" disabled={saving || !Object.values(values).some(Boolean)}>{tr(saving ? "Enregistrement…" : "Enregistrer les constantes")}</button>
          </form>

          <section className="vitals-history-grid">
            <div className="panel-heading"><div><h2>{tr("Historique des prélèvements")}</h2><p>{tr("Mesures précédemment enregistrées pour ce patient.")}</p></div><span className="vitals-history-count">{history.length}</span></div>
            {historyLoading ? <p className="consultation-muted">{tr("Chargement de l’historique…")}</p> : history.length === 0 ? <p className="consultation-muted">{tr("Aucun prélèvement antérieur pour ce patient.")}</p> : <div className="vitals-history-table-wrap"><table className="vitals-history-table"><thead><tr><th>{tr("Date")}</th><th>{tr("Heure")}</th><th>{tr("Temp. °C")}</th><th>{tr("Poids kg")}</th><th>{tr("Taille cm")}</th><th>{tr("PT")}</th><th>{tr("TA mmHg")}</th><th>{tr("Pouls")}</th></tr></thead><tbody>{history.map((record) => <tr key={record.id}><td>{record.date}</td><td>{record.time}</td><td>{valueFor(record, "temperature") ?? "—"}</td><td>{valueFor(record, "weight") ?? "—"}</td><td>{valueFor(record, "height") ?? "—"}</td><td>{valueFor(record, "pt") ?? "—"}</td><td>{record.systolic ?? "—"}/{record.diastolic ?? "—"}</td><td>{record.pulse ?? "—"}</td></tr>)}</tbody></table></div>}
          </section>
        </> : <div className="vitals-empty-panel"><span className="vitals-empty-icon">♡</span><h2>{tr("Prêt pour un prélèvement")}</h2><p>{tr("Ouvrez un rendez-vous affecté pour prendre directement les constantes, ou sélectionnez une alerte médicale à gauche.")}</p></div>}
      </section>
    </div>
  </section>;
}
