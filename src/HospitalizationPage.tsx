import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AuthApiError,
  createHospitalization,
  createHospitalizationRoom,
  dischargeHospitalization,
  getHospitalizations,
  getHospitalizationFollowup,
  getHospitalizationProductCatalog,
  getPatientConsultationOptions,
  saveHospitalizationPrescription,
  saveHospitalizationTreatment,
  saveHospitalizationVital,
  transferHospitalization,
  type ConsultationCareProduct,
  type HospitalizationFollowup,
  type HospitalizationData,
  type HospitalizationStay,
  type PatientConsultationOption,
} from "./authApi";
import { translate, type Language } from "./i18n";
import { formatClinicalDate } from "./patientFormatting";
import { DateRangeFilter } from "./DateRangeFilter";
import type { DateRange } from "./dateRange";

function localDate(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localTime(): string {
  const date = new Date();
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatDate(language: Language, date: string, time?: string | null) {
  return formatClinicalDate(language, `${date}T${time || "00:00"}:00`);
}

export function HospitalizationPage({
  language,
  canCreate,
  canUpdate,
  canPrescribe,
  onOpenDashboard,
}: {
  language: Language;
  canCreate: boolean;
  canUpdate: boolean;
  canPrescribe: boolean;
  onOpenDashboard: () => void;
}) {
  const tr = (value: string) => translate(language, value);
  const [data, setData] = useState<HospitalizationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageNotice, setPageNotice] = useState("");
  const [savingAdmission, setSavingAdmission] = useState(false);
  const [admissionNotice, setAdmissionNotice] = useState("");
  const [patientQuery, setPatientQuery] = useState("");
  const [patientId, setPatientId] = useState("");
  const [patientSearchOpen, setPatientSearchOpen] = useState(false);
  const [patientActiveIndex, setPatientActiveIndex] = useState(0);
  const [consultationOptions, setConsultationOptions] = useState<PatientConsultationOption[]>([]);
  const [consultationsLoading, setConsultationsLoading] = useState(false);
  const [form, setForm] = useState({
    doctorId: "", roomId: "", consultationId: "", admissionDate: localDate(), admissionTime: localTime(),
    admissionType: "", admissionReason: "", companionName: "", companionRelation: "",
  });
  const [stayTab, setStayTab] = useState<"active" | "completed">("active");
  const [stayRange, setStayRange] = useState<DateRange | null>(null);

  const refresh = useCallback(async () => {
    setPageNotice("");
    setLoading(true);
    try {
      setData(await getHospitalizations(stayRange?.from, stayRange?.to));
    } catch (error) {
      console.error("Impossible de charger les hospitalisations.", error);
      setPageNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas le droit de consulter les hospitalisations."
        : "Impossible de charger les séjours. Vérifiez que le serveur et la base de données sont disponibles.");
    } finally { setLoading(false); }
  }, [stayRange?.from, stayRange?.to]);

  useEffect(() => {
    const id = Number(patientId);
    if (!Number.isSafeInteger(id) || id <= 0) { setConsultationOptions([]); setForm((current) => ({ ...current, consultationId: "" })); return; }
    let active = true;
    setConsultationsLoading(true);
    void getPatientConsultationOptions(id).then((items) => { if (active) setConsultationOptions(items); }).catch(() => { if (active) setConsultationOptions([]); }).finally(() => { if (active) setConsultationsLoading(false); });
    return () => { active = false; };
  }, [patientId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const patientMatches = useMemo(() => {
    const query = patientQuery.trim().toLocaleLowerCase(language);
    if (!query || !data) return [];
    return data.patients.filter((patient) => `${patient.name} ${patient.id}`.toLocaleLowerCase(language).includes(query)).slice(0, 8);
  }, [data, language, patientQuery]);

  function choosePatient(patient: HospitalizationData["patients"][number]) {
    setPatientId(String(patient.id));
    setPatientQuery(`${patient.name} · IDPat ${patient.id}`);
    setPatientSearchOpen(false);
    setPatientActiveIndex(0);
  }

  function handlePatientSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && patientMatches.length) {
      event.preventDefault(); setPatientSearchOpen(true);
      setPatientActiveIndex((index) => Math.min(index + 1, patientMatches.length - 1));
    } else if (event.key === "ArrowUp" && patientMatches.length) {
      event.preventDefault(); setPatientActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && patientSearchOpen && patientMatches[patientActiveIndex]) {
      event.preventDefault(); choosePatient(patientMatches[patientActiveIndex]);
    } else if (event.key === "Escape") {
      setPatientSearchOpen(false); setPatientActiveIndex(0);
    }
  }

  async function submitAdmission(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingAdmission(true);
    setAdmissionNotice("");
    try {
      await createHospitalization({ patientId: Number(patientId), ...form, consultationId: form.consultationId ? Number(form.consultationId) : null, doctorId: Number(form.doctorId), roomId: Number(form.roomId) });
      setAdmissionNotice("Admission enregistrée. Les champs de sortie restent vides jusqu’à la sortie du patient.");
      setPatientQuery("");
      setPatientId("");
      setForm({ doctorId: "", roomId: "", consultationId: "", admissionDate: localDate(), admissionTime: localTime(), admissionType: "", admissionReason: "", companionName: "", companionRelation: "" });
      await refresh();
    } catch (error) {
      console.error("L’admission n’a pas été enregistrée.", error);
      const code = error instanceof AuthApiError ? error.code : "";
      setAdmissionNotice(code === "room_full" ? "Cette chambre est complète. Choisissez-en une autre."
        : code === "patient_already_hospitalized" ? "Ce patient a déjà un séjour en cours."
          : code === "permission_denied" ? "Votre compte n’a pas le droit d’enregistrer une admission."
            : "L’admission n’a pas pu être enregistrée. Vérifiez les champs puis réessayez.");
    } finally {
      setSavingAdmission(false);
    }
  }

  const activeStays = data?.active ?? [];
  const recentStays = data?.recent ?? [];

  return <section className="hospital-page">
    <header className="welcome-row page-welcome hospital-page-heading">
      <div><div className="date-label"><span className="date-dot" />{tr("SÉJOURS HOSPITALIERS")}</div><h1>{tr("Hospitalisations")}</h1><p>{tr("Enregistrez les admissions et complétez les informations à la sortie du patient.")}</p></div>
      <button type="button" className="secondary-button" onClick={onOpenDashboard}>{tr("Retour au tableau de bord")}</button>
    </header>
    <section className="hospital-summary-banner"><div><span>{tr("ADMISSION ET SUIVI")}</span><h2>{tr("Prise en charge en hospitalisation")}</h2><p>{tr("Les champs de sortie restent vides à l’admission et sont renseignés à la clôture du séjour.")}</p></div><div className="hospital-summary-count"><strong>{loading ? "—" : activeStays.length}</strong><small>{tr("séjours en cours")}</small></div></section>
    {pageNotice && <div className="access-notice" role="alert">{tr(pageNotice)}</div>}

    {canCreate && <section className="panel hospital-admission-panel" id="hospital-admission">
      <div className="panel-heading"><div><span className="hospital-section-kicker">{tr("NOUVEAU SÉJOUR")}</span><h2>{tr("Enregistrer une admission")}</h2><p>{tr("Choisissez le patient, son médecin responsable et une chambre disponible.")}</p></div></div>
      {admissionNotice && <p className="hospital-notice" role="status">{tr(admissionNotice)}</p>}
      <form className="hospital-form" onSubmit={(event) => void submitAdmission(event)}>
        <div className="hospital-form-grid">
          <label className="hospital-patient-field">{tr("Patient")}<input role="combobox" aria-autocomplete="list" aria-expanded={patientSearchOpen && patientMatches.length > 0} aria-controls="hospital-patient-options" aria-activedescendant={patientSearchOpen && patientMatches[patientActiveIndex] ? `hospital-patient-option-${patientMatches[patientActiveIndex].id}` : undefined} autoComplete="off" required value={patientQuery} onFocus={() => setPatientSearchOpen(true)} onKeyDown={handlePatientSearchKeyDown} onChange={(event) => { setPatientQuery(event.target.value); setPatientId(""); setPatientActiveIndex(0); setPatientSearchOpen(true); }} placeholder={tr("Rechercher par nom ou ID patient")} />{patientSearchOpen && patientMatches.length > 0 && <div className="hospital-patient-matches" id="hospital-patient-options" role="listbox">{patientMatches.map((patient, index) => <button type="button" role="option" id={`hospital-patient-option-${patient.id}`} aria-selected={index === patientActiveIndex} key={patient.id} onMouseDown={(event) => event.preventDefault()} onClick={() => choosePatient(patient)}>{patient.name}<small>IDPat #{patient.id}</small></button>)}</div>}</label>
          <label>{tr("Médecin responsable")}<select required value={form.doctorId} onChange={(event) => setForm((current) => ({ ...current, doctorId: event.target.value }))}><option value="">{tr("Sélectionner un médecin")}</option>{data?.doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name} · {doctor.specialty}</option>)}</select></label>
          <label className="hospital-field-wide">{tr("Consultation à l’origine de l’admission (facultatif)")}<select value={form.consultationId} disabled={!patientId || consultationsLoading} onChange={(event) => setForm((current) => ({ ...current, consultationId: event.target.value }))}><option value="">{tr(consultationsLoading ? "Chargement des consultations…" : consultationOptions.length ? "Aucune consultation liée" : "Aucune consultation antérieure disponible")}</option>{consultationOptions.map((item) => <option key={item.id} value={item.id}>#{item.id}{item.appointmentId ? ` · RDV #${item.appointmentId}` : ` · ${tr("Consultation directe")}`} · {formatDate(language, item.date, item.time)} · {item.doctor} · {item.reason.slice(0, 70)}</option>)}</select></label>
          <label>{tr("Chambre")}<select required value={form.roomId} onChange={(event) => setForm((current) => ({ ...current, roomId: event.target.value }))}><option value="">{tr("Sélectionner une chambre")}</option>{data?.rooms.map((room) => <option key={room.id} value={room.id} disabled={room.free < 1}>{room.name} · {room.free} {tr("place(s) libre(s)")}</option>)}</select></label>
          <label>{tr("Date d’admission")}<input type="date" required value={form.admissionDate} onChange={(event) => setForm((current) => ({ ...current, admissionDate: event.target.value }))} /></label>
          <label>{tr("Heure d’admission")}<input type="time" required value={form.admissionTime} onChange={(event) => setForm((current) => ({ ...current, admissionTime: event.target.value }))} /></label>
          <label>{tr("Type d’admission")}<select required value={form.admissionType} onChange={(event) => setForm((current) => ({ ...current, admissionType: event.target.value }))}><option value="">{tr("Choisir le type d’admission")}</option>{["Programmée", "Urgence", "Consultation externe", "Référence externe", "Transfert externe", "Transfert interne", "Admission directe"].map((type) => <option key={type} value={type}>{tr(type)}</option>)}</select></label>
          <label className="hospital-field-wide">{tr("Motif d’admission")}<textarea required maxLength={255} rows={2} value={form.admissionReason} onChange={(event) => setForm((current) => ({ ...current, admissionReason: event.target.value }))} placeholder={tr("Décrire le motif de l’admission")} /></label>
          <label>{tr("Nom de l’accompagnant")}<input maxLength={100} value={form.companionName} onChange={(event) => setForm((current) => ({ ...current, companionName: event.target.value }))} /></label>
          <label>{tr("Lien avec le patient")}<input maxLength={50} value={form.companionRelation} onChange={(event) => setForm((current) => ({ ...current, companionRelation: event.target.value }))} placeholder={tr("Parent, conjoint…")} /></label>
        </div>
        <div className="hospital-form-footer"><span>{tr("Les informations de sortie sont laissées vides à l’admission.")}</span><button className="primary-button" type="submit" disabled={savingAdmission || !patientId || !data?.rooms.some((room) => room.free > 0)}>{tr(savingAdmission ? "Enregistrement…" : "Enregistrer l’admission")}</button></div>
      </form>
    </section>}

    <section className="panel hospital-list-panel">
      <div className="hospital-range-row"><div><strong>{tr("Filtrer les séjours")}</strong><small>{tr("La période porte sur la date d’admission.")}</small></div><DateRangeFilter language={language} value={stayRange} onChange={setStayRange} /></div>
      <nav className="hospital-tabs" role="tablist" aria-label={tr("Séjours hospitaliers")}>
        <button type="button" role="tab" aria-selected={stayTab === "active"} className={stayTab === "active" ? "is-active" : ""} onClick={() => setStayTab("active")}>{tr("Patients hospitalisés")} <span>{activeStays.length}</span></button>
        <button type="button" role="tab" aria-selected={stayTab === "completed"} className={stayTab === "completed" ? "is-active" : ""} onClick={() => setStayTab("completed")}>{tr("Hospitalisations terminées")} <span>{recentStays.length}</span></button>
      </nav>
      {stayTab === "active" && <div role="tabpanel"><div className="panel-heading"><div><span className="hospital-section-kicker">{tr("SÉJOURS EN COURS")}</span><h2>{tr("Patients hospitalisés")}</h2><p>{tr("La sortie clôture le séjour et libère une place dans la chambre.")}</p></div><span className="hospital-list-count">{activeStays.length} {tr("en cours")}</span></div>
      {loading ? <p className="consultation-muted">{tr("Chargement des séjours…")}</p> : !activeStays.length ? <div className="hospital-empty"><span>✓</span><strong>{tr("Aucune hospitalisation en cours.")}</strong></div> : <div className="hospital-stay-list">{activeStays.map((stay) => <ActiveStayCard key={stay.id} stay={stay} language={language} canUpdate={canUpdate} canPrescribe={canPrescribe} rooms={data?.rooms ?? []} doctors={data?.doctors ?? []} onDischarged={refresh} />)}</div>}
      </div>}

    {stayTab === "completed" && <section className="hospital-history-panel">
      <div className="panel-heading"><div><span className="hospital-section-kicker">{tr("HISTORIQUE")}</span><h2>{tr("Hospitalisations terminées")}</h2><p>{tr(stayRange ? "Séjours filtrés selon la date d’admission." : "Les 30 sorties les plus récentes.")}</p></div><span className="hospital-list-count">{recentStays.length} {tr("séjour(s)")}</span></div>
      {loading ? <p className="consultation-muted">{tr("Chargement de l’historique…")}</p> : !recentStays.length ? <div className="hospital-empty"><span>◷</span><strong>{tr("Aucune hospitalisation terminée n’est enregistrée.")}</strong></div> : <div className="hospital-table-wrap"><table className="hospital-table"><thead><tr><th>{tr("Patient")}</th><th>{tr("Admission")}</th><th>{tr("Sortie")}</th><th>{tr("Chambre")}</th><th>{tr("Lien clinique")}</th><th>{tr("Motif de sortie")}</th><th>{tr("Destination externe")}</th><th>{tr("Observation")}</th></tr></thead><tbody>{recentStays.map((stay) => <tr key={stay.id}><td><strong>{stay.patientName}</strong><small>{tr("Séjour")} #{stay.id} · IDPat #{stay.patientId}</small></td><td>{formatDate(language, stay.admissionDate, stay.admissionTime)}</td><td>{stay.dischargeDate ? formatDate(language, stay.dischargeDate, stay.dischargeTime) : "—"}</td><td>{stay.roomName}</td><td>{stay.consultationId ? `${tr("Consultation")} #${stay.consultationId}${stay.appointmentId ? ` · ${tr("Rendez-vous")} #${stay.appointmentId}` : ` · ${tr("Consultation directe")}`}` : tr("Lien non renseigné")}</td><td><strong>{stay.dischargeType === "transfert_externe" ? tr("Transfert externe") : stay.dischargeReason || "—"}</strong>{stay.dischargeType === "transfert_externe" && stay.transferMedicalReason && <small>{stay.transferMedicalReason}</small>}</td><td>{stay.dischargeType === "transfert_externe" ? <>{stay.destinationFacility || "—"}{stay.destinationService ? ` · ${stay.destinationService}` : ""}{stay.transferDocuments && <small>{tr("Documents transmis")} : {stay.transferDocuments}</small>}</> : "—"}</td><td>{stay.observation || "—"}</td></tr>)}</tbody></table></div>}
    </section>}
    </section>
  </section>;
}

export function HospitalRoomsPage({ language, canCreate, onBack }: { language: Language; canCreate: boolean; onBack: () => void }) {
  const tr = (value: string) => translate(language, value);
  const [data, setData] = useState<HospitalizationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [roomName, setRoomName] = useState("");
  const [roomCapacity, setRoomCapacity] = useState("1");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { setData(await getHospitalizations()); }
    catch (error) { setNotice(error instanceof AuthApiError && error.code === "permission_denied" ? "Votre compte n’a pas le droit de consulter les hospitalisations." : "Impossible de charger les chambres."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      await createHospitalizationRoom({ name: roomName.trim(), capacity: Number(roomCapacity) });
      setRoomName(""); setRoomCapacity("1");
      await refresh();
      setNotice("Chambre ajoutée au service.");
    } catch (error) {
      setNotice(error instanceof AuthApiError && error.code === "room_name_exists" ? "Une chambre portant ce nom existe déjà." : "Impossible d’ajouter la chambre. Vérifiez le nom et la capacité.");
    } finally { setSaving(false); }
  }

  return <section className="hospital-page">
    <header className="welcome-row page-welcome hospital-page-heading"><div><div className="date-label"><span className="date-dot" />{tr("CAPACITÉ D’ACCUEIL")}</div><h1>{tr("Gérer les chambres")}</h1><p>{tr("Consultez la capacité de chaque chambre et les places actuellement disponibles.")}</p></div><button type="button" className="secondary-button" onClick={onBack}>{tr("Retour au tableau de bord")}</button></header>
    {notice && <div className="access-notice" role="status">{tr(notice)}</div>}
    {canCreate && <section className="panel hospital-admission-panel"><div className="panel-heading"><div><span className="hospital-section-kicker">{tr("NOUVELLE CHAMBRE")}</span><h2>{tr("Ajouter une chambre")}</h2></div></div><form className="hospital-room-add-form" onSubmit={(event) => void submit(event)}><label>{tr("Nom de la chambre")}<input required maxLength={100} value={roomName} onChange={(event) => setRoomName(event.target.value)} /></label><label>{tr("Capacité (places)")}<input required type="number" min="1" max="500" step="1" value={roomCapacity} onChange={(event) => setRoomCapacity(event.target.value)} /></label><button className="primary-button" type="submit" disabled={saving}>{tr(saving ? "Enregistrement…" : "Ajouter la chambre")}</button></form></section>}
    <section className="panel hospital-list-panel"><div className="panel-heading"><div><span className="hospital-section-kicker">{tr("CAPACITÉ ET OCCUPATION")}</span><h2>{tr("Chambres")}</h2><p>{tr("Les places occupées sont calculées à partir des hospitalisations en cours.")}</p></div><span className="hospital-list-count">{data?.rooms.length ?? 0} {tr("chambre(s)")}</span></div>
      {loading ? <p className="consultation-muted">{tr("Chargement des chambres…")}</p> : !data?.rooms.length ? <div className="hospital-empty"><span>＋</span><strong>{tr("Aucune chambre n’est enregistrée.")}</strong></div> : <div className="hospital-room-grid">{data.rooms.map((room) => <article className="hospital-room-card" key={room.id}><div><span className="hospital-room-icon">⌂</span><div><small>{tr("CHAMBRE")}</small><h3>{room.name}</h3></div></div><div className="hospital-room-capacity"><span><strong>{room.occupied}</strong> / {room.capacity} {tr("places occupées")}</span><strong className={room.free === 0 ? "is-full" : "is-free"}>{room.free} {tr("place(s) libre(s)")}</strong></div><div className="hospital-room-progress"><span style={{ width: `${Math.min(100, room.capacity ? room.occupied / room.capacity * 100 : 0)}%` }} /></div></article>)}</div>}
    </section>
  </section>;
}

function ActiveStayCard({ stay, language, canUpdate, canPrescribe, rooms, doctors, onDischarged }: { stay: HospitalizationStay; language: Language; canUpdate: boolean; canPrescribe: boolean; rooms: HospitalizationData["rooms"]; doctors: HospitalizationData["doctors"]; onDischarged: () => Promise<void> }) {
  const tr = (value: string) => translate(language, value);
  const [expanded, setExpanded] = useState(false);
  const [careMode, setCareMode] = useState<"prescription" | "vitals" | "treatment" | "transfer" | null>(null);
  const [followup, setFollowup] = useState<HospitalizationFollowup | null>(null);
  const [products, setProducts] = useState<ConsultationCareProduct[]>([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [instructions, setInstructions] = useState("");
  const [prescriptionCart, setPrescriptionCart] = useState<Array<{ productId: number; name: string; packaging: string | null; quantity: number; instructions: string }>>([]);
  const [savingCare, setSavingCare] = useState(false);
  const [careNotice, setCareNotice] = useState("");
  const [vitalForm, setVitalForm] = useState({ date: localDate(), time: localTime(), temperature: "", pulse: "", respiration: "", systolic: "", diastolic: "", oxygenSaturation: "", weight: "", intervention: "", observation: "" });
  const [treatmentForm, setTreatmentForm] = useState({ date: localDate(), time: localTime(), treatment: stay.doctorRecommendation ?? "" });
  const [date, setDate] = useState(localDate);
  const [time, setTime] = useState(localTime);
  const [reason, setReason] = useState("");
  const [observation, setObservation] = useState("");
  const [dischargeType, setDischargeType] = useState<"standard" | "transfert_externe">("standard");
  const [externalTransfer, setExternalTransfer] = useState({ facility: "", service: "", medicalReason: "", documents: "" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [transferForm, setTransferForm] = useState({ roomId: "", doctorId: "", date: localDate(), time: localTime(), reason: "", observation: "" });
  const [savingTransfer, setSavingTransfer] = useState(false);
  const selectedProduct = products.find((product) => product.id === Number(selectedProductId));

  async function openCare(mode: "prescription" | "vitals" | "treatment" | "transfer") {
    setCareMode((current) => current === mode ? null : mode);
    setCareNotice("");
    try {
      const [history, catalog] = await Promise.all([getHospitalizationFollowup(stay.id), mode === "prescription" ? getHospitalizationProductCatalog() : Promise.resolve(products)]);
      setFollowup(history);
      if (mode === "transfer") setTransferForm((current) => ({ ...current, roomId: "", doctorId: "", date: localDate(), time: localTime(), reason: "", observation: "" }));
      if (mode === "prescription") setProducts(catalog);
      if (mode === "prescription") { setSelectedProductId(""); setProductQuery(""); setPrescriptionCart([]); setQuantity("1"); setInstructions(""); }
    } catch { setCareNotice("Impossible de charger le suivi du séjour."); }
  }

  async function submitTransfer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingTransfer(true); setCareNotice("");
    try {
      await transferHospitalization(stay.id, { roomId: Number(transferForm.roomId), doctorId: Number(transferForm.doctorId), date: transferForm.date, time: transferForm.time, reason: transferForm.reason.trim(), observation: transferForm.observation.trim() });
      setCareNotice("Transfert interne enregistré. Le séjour conserve le même numéro d’admission.");
      setFollowup(await getHospitalizationFollowup(stay.id));
      await onDischarged();
      setTransferForm((current) => ({ ...current, roomId: "", doctorId: "", date: localDate(), time: localTime(), reason: "", observation: "" }));
    } catch (error) {
      const code = error instanceof AuthApiError ? error.code : "";
      setCareNotice(code === "room_full" ? "Cette chambre est complète. Choisissez-en une autre." : code === "transfer_before_admission" ? "La date du transfert ne peut pas précéder l’admission." : code === "transfer_destination_unchanged" ? "Choisissez une autre chambre ou un autre médecin." : "Impossible d’enregistrer le transfert. Vérifiez la chambre, le médecin et le motif.");
    } finally { setSavingTransfer(false); }
  }

  async function saveVitals(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingCare(true); setCareNotice("");
    const numberOrNull = (value: string) => value.trim() ? Number(value) : null;
    try {
      await saveHospitalizationVital(stay.id, { date: vitalForm.date, time: vitalForm.time, temperature: numberOrNull(vitalForm.temperature), pulse: numberOrNull(vitalForm.pulse), respiration: numberOrNull(vitalForm.respiration), systolic: numberOrNull(vitalForm.systolic), diastolic: numberOrNull(vitalForm.diastolic), oxygenSaturation: numberOrNull(vitalForm.oxygenSaturation), weight: numberOrNull(vitalForm.weight), intervention: vitalForm.intervention, observation: vitalForm.observation });
      setFollowup(await getHospitalizationFollowup(stay.id)); setCareNotice("Constantes enregistrées.");
    } catch { setCareNotice("Impossible d’enregistrer les constantes. Vérifiez les valeurs saisies."); }
    finally { setSavingCare(false); }
  }

  async function saveTreatment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingCare(true); setCareNotice("");
    const day = new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : undefined, { weekday: "long" }).format(new Date(`${treatmentForm.date}T12:00:00`));
    try {
      await saveHospitalizationTreatment(stay.id, { ...treatmentForm, day });
      setFollowup(await getHospitalizationFollowup(stay.id)); setCareNotice("Traitement enregistré dans le suivi.");
      setTreatmentForm((current) => ({ ...current, date: localDate(), time: localTime(), treatment: stay.doctorRecommendation ?? "" }));
    } catch { setCareNotice("Impossible d’enregistrer le traitement."); }
    finally { setSavingCare(false); }
  }

  async function savePrescription(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0) return;
    setPrescriptionCart((current) => [...current, { productId: selectedProduct.id, name: selectedProduct.name, packaging: selectedProduct.packaging, quantity: Number(quantity), instructions: instructions.trim() }]);
    setSelectedProductId(""); setProductQuery(""); setQuantity("1"); setInstructions(""); setCareNotice("");
  }

  async function submitPrescription() {
    if (!prescriptionCart.length) return;
    setSavingCare(true); setCareNotice("");
    try {
      await saveHospitalizationPrescription(stay.id, prescriptionCart.map(({ productId, quantity: count, instructions: usage }) => ({ productId, quantity: count, instructions: usage })));
      setFollowup(await getHospitalizationFollowup(stay.id)); setCareNotice("Prescription enregistrée et transmise à la file de pharmacie.");
      setPrescriptionCart([]);
    } catch { setCareNotice("Impossible d’enregistrer la prescription. Vérifiez le médicament et la quantité."); }
    finally { setSavingCare(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      await dischargeHospitalization(stay.id, { dischargeDate: date, dischargeTime: time, dischargeReason: dischargeType === "transfert_externe" ? "Transfert externe" : reason.trim(), observation: observation.trim(), dischargeType, ...(dischargeType === "transfert_externe" ? { destinationFacility: externalTransfer.facility.trim(), destinationService: externalTransfer.service.trim(), transferMedicalReason: externalTransfer.medicalReason.trim(), transferDocuments: externalTransfer.documents.trim() } : {}) });
      await onDischarged();
    } catch (error) {
      setNotice(error instanceof AuthApiError && error.code === "discharge_before_admission"
        ? "La sortie ne peut pas précéder la date et l’heure d’admission."
        : "Impossible d’enregistrer la sortie. Vérifiez les champs puis réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return <article className="hospital-stay-card">
    <div className="hospital-stay-top"><div className="hospital-patient-summary"><span className="hospital-patient-avatar">{stay.patientName.trim().charAt(0).toLocaleUpperCase()}</span><div><strong>{stay.patientName}</strong><small>{tr("Séjour")} #{stay.id} · IDPat #{stay.patientId}</small><small>{stay.consultationId ? `${tr("Consultation")} #${stay.consultationId}${stay.appointmentId ? ` · ${tr("Rendez-vous")} #${stay.appointmentId}` : ` · ${tr("Consultation directe")}`}` : tr("Lien clinique non renseigné")}</small></div></div><span className="hospital-status">● {tr("En cours")}</span></div>
    <div className="hospital-stay-details"><div><small>{tr("ADMISSION")}</small><strong>{formatDate(language, stay.admissionDate, stay.admissionTime)}</strong></div><div><small>{tr("CHAMBRE")}</small><strong>{stay.roomName}</strong></div><div><small>{tr("TYPE")}</small><strong>{stay.admissionType}</strong></div><div><small>{tr("MÉDECIN RESPONSABLE")}</small><strong>{stay.doctorName}</strong></div></div>
    <p className="hospital-stay-reason"><strong>{tr("Motif")} :</strong> {stay.admissionReason}{stay.companionName && <> · {tr("Accompagnant")} : {stay.companionName}{stay.companionRelation ? ` (${stay.companionRelation})` : ""}</>}</p>
    <section className="hospital-doctor-recommendation"><strong>{tr("Recommandation du médecin")}</strong><p>{stay.doctorRecommendation || tr("Aucune recommandation de consultation n’est liée à cette admission.")}</p></section>
    <div className="hospital-care-actions">{canPrescribe && <button type="button" className="secondary-button" onClick={() => void openCare("prescription")}>{tr("Prescription")}</button>}<button type="button" className="secondary-button" onClick={() => void openCare("vitals")}>{tr("Suivi des signes vitaux")}</button><button type="button" className="secondary-button" onClick={() => void openCare("treatment")}>{tr("Traitement")}</button>{canUpdate && <button type="button" className="secondary-button" onClick={() => void openCare("transfer")}>{tr("Transférer le patient")}</button>}</div>
    {careMode && <section className="hospital-followup-panel"><div className="panel-heading"><div><span className="hospital-section-kicker">{tr(careMode === "prescription" ? "ORDONNANCE DU SÉJOUR" : careMode === "vitals" ? "CONSTANTES HOSPITALIÈRES" : careMode === "treatment" ? "SUIVI THÉRAPEUTIQUE" : "TRANSFERT INTERNE")}</span><h3>{tr(careMode === "prescription" ? "Prescrire un médicament" : careMode === "vitals" ? "Enregistrer les signes vitaux" : careMode === "treatment" ? "Consigner un traitement" : "Transférer le patient vers un autre service")}</h3></div><button type="button" className="cancel-button" onClick={() => setCareMode(null)}>{tr("Fermer")}</button></div>
      {careNotice && <p className="hospital-notice" role="status">{tr(careNotice)}</p>}
      {careMode === "transfer" && <form className="hospital-followup-form hospital-transfer-form" onSubmit={(event) => void submitTransfer(event)}><p className="hospital-transfer-context">{tr("Situation actuelle")} : <strong>{stay.roomName}</strong> · {stay.doctorName} · {tr("Séjour")} #{stay.id}</p><label>{tr("Chambre / service d’arrivée")}<select required value={transferForm.roomId} onChange={(event) => setTransferForm((current) => ({ ...current, roomId: event.target.value }))}><option value="">{tr("Choisir une chambre")}</option>{rooms.filter((room) => room.id !== stay.roomId && room.free > 0).map((room) => <option key={room.id} value={room.id}>{room.name} · {room.free} {tr("place(s) libre(s)")}</option>)}</select></label><label>{tr("Médecin responsable à l’arrivée")}<select required value={transferForm.doctorId} onChange={(event) => setTransferForm((current) => ({ ...current, doctorId: event.target.value }))}><option value="">{tr("Choisir un médecin")}</option>{doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name} · {doctor.specialty}</option>)}</select></label><label>{tr("Date du transfert")}<input type="date" required value={transferForm.date} onChange={(event) => setTransferForm((current) => ({ ...current, date: event.target.value }))}/></label><label>{tr("Heure du transfert")}<input type="time" required value={transferForm.time} onChange={(event) => setTransferForm((current) => ({ ...current, time: event.target.value }))}/></label><label className="hospital-field-wide">{tr("Motif du transfert")}<textarea required maxLength={255} rows={2} value={transferForm.reason} onChange={(event) => setTransferForm((current) => ({ ...current, reason: event.target.value }))} placeholder={tr("Ex. transfert vers les soins intensifs")}/></label><label className="hospital-field-wide">{tr("Observations")}<textarea rows={2} maxLength={20000} value={transferForm.observation} onChange={(event) => setTransferForm((current) => ({ ...current, observation: event.target.value }))}/></label><button className="primary-button" disabled={savingTransfer || !rooms.some((room) => room.id === Number(transferForm.roomId) && room.free > 0)}>{tr(savingTransfer ? "Enregistrement…" : "Confirmer le transfert")}</button></form>}
      {careMode === "prescription" && <><form className="hospital-followup-form" onSubmit={(event) => void savePrescription(event)}><label className="hospital-field-wide">{tr("Médicament")}<input required autoComplete="off" list={`hospital-products-${stay.id}`} value={productQuery} onChange={(event) => { const query = event.target.value; setProductQuery(query); const exact = products.find((product) => `${product.name}${product.packaging ? ` — ${product.packaging}` : ""} · #${product.id}` === query); setSelectedProductId(exact ? String(exact.id) : ""); }} placeholder={tr("Saisir ou rechercher un médicament dans le catalogue")} /><datalist id={`hospital-products-${stay.id}`}>{products.map((product) => <option key={product.id} value={`${product.name}${product.packaging ? ` — ${product.packaging}` : ""} · #${product.id}`} />)}</datalist></label><label>{tr("Quantité")}<input type="number" min="0.001" step="0.001" required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label><label>{tr("Posologie / consignes")}<input maxLength={100} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder={tr("Ex. 1 comprimé matin et soir")}/></label><button className="secondary-button" type="submit" disabled={savingCare || !selectedProduct}>{tr("Ajouter au panier")}</button></form>{prescriptionCart.length > 0 && <div className="consultation-care-cart"><strong>{tr("Panier des médicaments")} · {prescriptionCart.length}</strong>{prescriptionCart.map((item,index) => <div className="consultation-care-cart-item" key={`${item.productId}-${index}`}><span><strong>{item.name}{item.packaging ? ` · ${item.packaging}` : ""}</strong><small>{tr("Quantité")} : {item.quantity}{item.instructions ? ` · ${item.instructions}` : ""}</small></span><button type="button" aria-label={tr("Retirer")} onClick={() => setPrescriptionCart((current) => current.filter((_,i) => i !== index))}>×</button></div>)}<button type="button" className="primary-button" disabled={savingCare} onClick={() => void submitPrescription()}>{tr(savingCare ? "Enregistrement…" : "Enregistrer la prescription")}</button></div>}</>}
      {careMode === "vitals" && (canUpdate ? <form className="hospital-followup-form" onSubmit={(event) => void saveVitals(event)}><label>{tr("Date")}<input type="date" required value={vitalForm.date} onChange={(event) => setVitalForm((current) => ({ ...current, date: event.target.value }))}/></label><label>{tr("Heure")}<input type="time" required value={vitalForm.time} onChange={(event) => setVitalForm((current) => ({ ...current, time: event.target.value }))}/></label>{([["temperature","Température (°C)","0.1","50"],["pulse","Pouls (bpm)","1","300"],["respiration","Respiration (/min)","1","100"],["systolic","TA systolique", "1","350"],["diastolic","TA diastolique","1","250"],["oxygenSaturation","SaO₂ (%)","0.1","100"],["weight","Poids (kg)","0.1","1000"]] as const).map(([key,label,step,max]) => <label key={key}>{tr(label)}<input type="number" min="0" max={max} step={step} value={vitalForm[key]} onChange={(event) => setVitalForm((current) => ({ ...current, [key]: event.target.value }))}/></label>)}<label>{tr("Intervention")}<input maxLength={255} value={vitalForm.intervention} onChange={(event) => setVitalForm((current) => ({ ...current, intervention: event.target.value }))}/></label><label className="hospital-field-wide">{tr("Observation")}<textarea rows={2} value={vitalForm.observation} onChange={(event) => setVitalForm((current) => ({ ...current, observation: event.target.value }))}/></label><button className="primary-button" disabled={savingCare}>{tr(savingCare ? "Enregistrement…" : "Enregistrer les constantes")}</button></form> : <p>{tr("Votre compte peut consulter les constantes, mais ne peut pas en ajouter.")}</p>)}
      {careMode === "treatment" && <><div className="hospital-recommendation-select"><label>{tr("Recommandation issue de la consultation")}<select disabled={!canUpdate} value={treatmentForm.treatment} onChange={(event) => setTreatmentForm((current) => ({ ...current, treatment: event.target.value }))}><option value="">{tr("Aucune recommandation liée")}</option>{stay.doctorRecommendation && <option value={stay.doctorRecommendation}>{stay.doctorRecommendation.slice(0, 180)}</option>}</select></label>{stay.doctorRecommendation && <p>{stay.doctorRecommendation}</p>}</div>{canUpdate ? <form className="hospital-followup-form" onSubmit={(event) => void saveTreatment(event)}><label>{tr("Date")}<input type="date" required value={treatmentForm.date} onChange={(event) => setTreatmentForm((current) => ({ ...current, date: event.target.value }))}/></label><label>{tr("Heure")}<input type="time" required value={treatmentForm.time} onChange={(event) => setTreatmentForm((current) => ({ ...current, time: event.target.value }))}/></label><label className="hospital-field-wide">{tr("Traitement réalisé / suivi")}<textarea required rows={3} value={treatmentForm.treatment} onChange={(event) => setTreatmentForm((current) => ({ ...current, treatment: event.target.value }))}/></label><button className="primary-button" disabled={savingCare || !treatmentForm.treatment.trim()}>{tr(savingCare ? "Enregistrement…" : "Enregistrer le traitement")}</button></form> : <p>{tr("Votre compte peut consulter le traitement, mais ne peut pas en ajouter.")}</p>}</>}
      <div className="hospital-followup-history"><h4>{tr(careMode === "transfer" ? "Historique des transferts" : "Historique du séjour")}</h4>{careMode === "transfer" && followup?.transfers.map((item) => <p className="hospital-transfer-history-row" key={item.id}><strong>{formatDate(language, item.date, item.time)}</strong><span>{item.fromRoomName} → {item.toRoomName}</span><span>{item.fromDoctorName || "—"} → {item.toDoctorName || "—"}</span><span>{tr("Motif")} : {item.reason}</span>{item.observation && <span>{tr("Observation")} : {item.observation}</span>}{item.transferredBy && <small>{tr("Enregistré par")} : {item.transferredBy}</small>}</p>)}{careMode === "vitals" && followup?.vitals.map((item) => <p key={item.id}><strong>{formatDate(language, item.date, item.time)}</strong> · {[[tr("Température"),item.temperature === null ? null : `${item.temperature} °C`],[tr("Pouls"),item.pulse],[tr("Respiration"),item.respiration],[tr("TA"),item.systolic === null && item.diastolic === null ? null : `${item.systolic ?? "—"}/${item.diastolic ?? "—"}`],["SaO₂",item.oxygenSaturation],[tr("Poids"),item.weight === null ? null : `${item.weight} kg`]].filter(([,value]) => value !== null).map(([label,value]) => `${label} ${value}`).join(" · ")}{item.observation ? ` · ${item.observation}` : ""}</p>)}{careMode === "treatment" && followup?.treatments.map((item) => <p key={item.id}><strong>{formatDate(language, item.date, item.time)}</strong> · {item.treatment}</p>)}{careMode === "prescription" && followup?.prescriptions.map((item,index) => <p key={`${item.orderNumber}-${index}`}><strong>{item.date}</strong> · {item.name} × {item.quantity}{item.instructions ? ` · ${item.instructions}` : ""}</p>)}{followup && !(careMode === "transfer" ? followup.transfers.length : careMode === "vitals" ? followup.vitals.length : careMode === "treatment" ? followup.treatments.length : followup.prescriptions.length) && <p>{tr("Aucun élément enregistré pour le moment.")}</p>}</div>
    </section>}
    {canUpdate && <details className="hospital-discharge" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}><summary>{tr("Enregistrer la sortie")}</summary><form onSubmit={(event) => void submit(event)}><div className="hospital-discharge-grid"><label className="hospital-field-wide">{tr("Type de sortie")}<select required value={dischargeType} onChange={(event) => setDischargeType(event.target.value as "standard" | "transfert_externe")}><option value="standard">{tr("Sortie standard")}</option><option value="transfert_externe">{tr("Transfert externe")}</option></select></label><label>{tr("Date de sortie")}<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>{tr("Heure de sortie")}<input required type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>{dischargeType === "standard" ? <label>{tr("Motif de sortie")}<input required maxLength={50} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={tr("Guéri, sortie contre avis…")} /></label> : <><label>{tr("Établissement destinataire")}<input required maxLength={180} value={externalTransfer.facility} onChange={(event) => setExternalTransfer((current) => ({ ...current, facility: event.target.value }))} /></label><label>{tr("Service destinataire")}<input required maxLength={120} value={externalTransfer.service} onChange={(event) => setExternalTransfer((current) => ({ ...current, service: event.target.value }))} /></label><label className="hospital-field-wide">{tr("Motif médical du transfert")}<textarea required rows={2} maxLength={20000} value={externalTransfer.medicalReason} onChange={(event) => setExternalTransfer((current) => ({ ...current, medicalReason: event.target.value }))}/></label><label className="hospital-field-wide">{tr("Documents / examens transmis")}<textarea rows={2} maxLength={20000} value={externalTransfer.documents} onChange={(event) => setExternalTransfer((current) => ({ ...current, documents: event.target.value }))} placeholder={tr("Ex. dossier médical, résultats laboratoire, imagerie…")}/></label></>}<label className="hospital-field-wide">{tr("Observation de sortie")}<textarea rows={2} maxLength={20000} value={observation} onChange={(event) => setObservation(event.target.value)} /></label></div>{notice && <p className="hospital-notice" role="alert">{tr(notice)}</p>}<div className="hospital-form-footer"><span>{tr(dischargeType === "transfert_externe" ? "Le séjour sera clôturé avec le statut Transfert externe et la chambre libérée." : "Cette action clôture le séjour et libère la place.")}</span><button className="primary-button" type="submit" disabled={saving}>{tr(saving ? "Enregistrement…" : dischargeType === "transfert_externe" ? "Confirmer le transfert externe" : "Confirmer la sortie")}</button></div></form></details>}
  </article>;
}
