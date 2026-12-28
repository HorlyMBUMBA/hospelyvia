import {LabResultFlags} from './LabResultFlags';
import { ExamReferralControls } from "./ExamReferralControls";
import { referralLabel } from "../shared/exam-referrals.js";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AuthApiError,
  getConsultationCareCatalog,
  getConsultationRecordCare,
  saveConsultationCareExams,
  saveConsultationPrescription,
  updateExamReferral,
  type ConsultationCareExam,
  type ConsultationCareProduct,
  type ConsultationRecordCare,
} from "./authApi";
import { translate, type Language } from "./i18n";
import { formatClinicalDate } from "./patientFormatting";

type ExamCartItem = { catalogId: number; category: string; examName: string; designation: string; date: string; time: string; executionLocation: "internal" | "external"; externalProvider: string; externalContact: string };
type MedicineCartItem = { productId: number; name: string; packaging: string | null; quantity: number; instructions: string };

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function nowTime(): string {
  const date = new Date();
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function ConsultationCarePanel({
  consultationId,
  language,
  canRecommendExams,
  canPrescribe,
  focusSection,onSaved,onBusyChange,
}: {
  consultationId: number;
  language: Language;
  canRecommendExams: boolean;
  canPrescribe: boolean;
  focusSection?:"prescription"|"examRecommendation"|"results";
  onSaved?:()=>void;
  onBusyChange?:(busy:boolean)=>void;
}) {
  const tr = (value: string) => translate(language, value);
  const [products, setProducts] = useState<ConsultationCareProduct[]>([]);
  const [exams, setExams] = useState<ConsultationCareExam[]>([]);
  const [saved, setSaved] = useState<ConsultationRecordCare>({ exams: [], prescriptions: [] });
  const [loading, setLoading] = useState(true);
  const [catalogNotice, setCatalogNotice] = useState("");
  const [examCategory, setExamCategory] = useState("");
  const [examId, setExamId] = useState("");
  const [designation, setDesignation] = useState("");
  const [examDate, setExamDate] = useState(today);
  const [examTime, setExamTime] = useState(nowTime);
  const [executionLocation, setExecutionLocation] = useState<"internal" | "external">("internal");
  const [externalProvider, setExternalProvider] = useState("");
  const [externalContact, setExternalContact] = useState("");
  const [externalProviders, setExternalProviders] = useState<Array<{name:string;contact:string|null}>>([]);
  const [examCart, setExamCart] = useState<ExamCartItem[]>([]);
  const [productId, setProductId] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const medicineInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const instructionsInputRef = useRef<HTMLInputElement>(null);
  const addMedicineButtonRef = useRef<HTMLButtonElement>(null);
  const [quantity, setQuantity] = useState("1");
  const [instructions, setInstructions] = useState("");
  const [medicineCart, setMedicineCart] = useState<MedicineCartItem[]>([]);
  const [movingExamId, setMovingExamId] = useState<number | null>(null);
  const [savingExams, setSavingExams] = useState(false);
  const [savingPrescription, setSavingPrescription] = useState(false);
  const [refreshingSaved, setRefreshingSaved] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");

  useEffect(()=>{onBusyChange?.(savingPrescription||savingExams||movingExamId!==null);},[savingPrescription,savingExams,movingExamId,onBusyChange]);
  const categories = useMemo(() => [...new Set(exams.map((exam) => exam.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [exams]);
  const filteredExams = useMemo(() => exams.filter((exam) => exam.category === examCategory), [exams, examCategory]);
  const filteredDesignations = useMemo(() => [...new Set(filteredExams.map((exam) => exam.name))], [filteredExams]);
  const selectedProduct = products.find((product) => String(product.id) === productId);

  async function refreshSaved() {
    setRefreshingSaved(true);
    try { setSaved(await getConsultationRecordCare(consultationId)); }
    finally { setRefreshingSaved(false); }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([getConsultationCareCatalog(), getConsultationRecordCare(consultationId)])
      .then(([catalog, care]) => {
        if (!active) return;
        setProducts(catalog.products);
        setExams(catalog.exams);
        setExternalProviders(catalog.externalProviders);
        setSaved(care);
        setCatalogNotice("");
      })
      .catch((error: unknown) => {
        console.error("Impossible de charger les catalogues de soins.", error);
        if (active) setCatalogNotice(error instanceof AuthApiError && error.code === "permission_denied"
          ? "Votre compte n’a pas les droits nécessaires pour consulter les catalogues de soins."
          : "Impossible de charger les catalogues ou les soins déjà enregistrés.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [consultationId]);

  function addExam() {
    const selected = exams.find((exam) => String(exam.id) === examId && exam.category === examCategory);
    if (!selected || !designation.trim() || !examDate || !examTime) return;
    setExamCart((current) => [...current, {
      catalogId: selected.id,
      category: selected.category,
      examName: selected.name,
      designation: designation.trim(),
      date: examDate,
      time: examTime,
      executionLocation, externalProvider: executionLocation === "external" ? externalProvider.trim() : "", externalContact: executionLocation === "external" ? externalContact.trim() : "",
    }]);
    setExamId("");
    setDesignation("");
    setSaveNotice("");
  }

  function addMedicine() {
    const product = products.find((item) => String(item.id) === productId);
    const parsedQuantity = Number(quantity);
    if (!product || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0 || instructions.trim().length > 100) return;
    setMedicineCart((current) => [...current, {
      productId: product.id,
      name: product.name,
      packaging: product.packaging,
      quantity: parsedQuantity,
      instructions: instructions.trim(),
    }]);
    setProductId("");
    setProductQuery("");
    setQuantity("1");
    setInstructions("");
    setSaveNotice("");
    medicineInputRef.current?.focus();
  }

  async function orientExistingExam(id: number) {
    setMovingExamId(id); setSaveNotice("");
    try { await updateExamReferral(id, { provider: "", contact: "", action: "externalize" }); await refreshSaved(); }
    catch { setSaveNotice("Cet examen ne peut pas être orienté : vérifiez qu’il n’est ni réalisé ni facturé."); }
    finally { setMovingExamId(null); }
  }

  async function saveExams() {
    if (!examCart.length) return;
    setSavingExams(true);
    setSaveNotice("");
    try {
      await saveConsultationCareExams(consultationId, examCart.map(({ catalogId, designation: label, date, time, executionLocation, externalProvider, externalContact }) => ({ catalogId, designation: label, date, time, executionLocation, externalProvider, externalContact })));
      setExamCart([]);
      await refreshSaved();
      setSaveNotice("Examens enregistrés. Les résultats apparaîtront après leur saisie par le laboratoire.");onSaved?.();
    } catch (error) {
      console.error("L’enregistrement des examens a échoué.", error);
      setSaveNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas le droit de recommander des examens."
        : "Impossible d’enregistrer les examens. Vérifiez les données puis réessayez.");
    } finally {
      setSavingExams(false);
    }
  }

  async function savePrescription() {
    if (!medicineCart.length) return;
    setSavingPrescription(true);
    setSaveNotice("");
    try {
      await saveConsultationPrescription(consultationId, medicineCart.map(({ productId: id, quantity: count, instructions: usage }) => ({ productId: id, quantity: count, instructions: usage })));
      setMedicineCart([]);
      await refreshSaved();
      setSaveNotice("Ordonnance enregistrée.");onSaved?.();
    } catch (error) {
      console.error("L’enregistrement de l’ordonnance a échoué.", error);
      setSaveNotice(error instanceof AuthApiError && error.code === "permission_denied"
        ? "Votre compte n’a pas le droit de prescrire des médicaments."
        : "Impossible d’enregistrer l’ordonnance. Vérifiez les données puis réessayez.");
    } finally {
      setSavingPrescription(false);
    }
  }

  return <section className={`consultation-care-panel${focusSection?` care-focus-${focusSection}`:""}`}>
    <div className="consultation-care-panel-heading"><div><span>{tr("SOINS LIÉS À CETTE CONSULTATION")}</span><h3>{tr("Examens et prescriptions")}</h3><p>{tr("Préparez les examens et l’ordonnance, puis retrouvez leur suivi dans chaque colonne.")}</p></div></div>
    {loading && <p className="consultation-muted">{tr("Chargement des catalogues et des soins…")}</p>}
    {catalogNotice && <div className="consultation-search-notice" role="alert">{tr(catalogNotice)}</div>}
    {!loading && <div className="consultation-care-columns">
      <section className="consultation-care-card consultation-care-exams" aria-label={tr("Examens recommandés")}>
        <div className="consultation-care-card-heading"><span>01</span><div><h4>{tr("Examens recommandés")}</h4><p>{tr("Choisissez une catégorie puis un examen du catalogue.")}</p></div></div>
        {canRecommendExams && <div className="consultation-care-compose">{!exams.length ? <p className="consultation-muted">{tr("Aucun examen n’est disponible dans le catalogue.")}</p> : <>
          <form className="consultation-care-entry-form" onSubmit={(event) => { event.preventDefault(); addExam(); }}>
          <div className="consultation-care-form-grid">
            <label>{tr("Catégorie")}<select required value={examCategory} onChange={(event) => { setExamCategory(event.target.value); setExamId(""); setDesignation(""); }}><option value="">{tr("Choisir une catégorie")}</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            <label>{tr("Examen")}<select required disabled={!examCategory} value={examId} onChange={(event) => { setExamId(event.target.value); const selected = filteredExams.find((exam) => String(exam.id) === event.target.value); setDesignation(selected?.name ?? ""); }}><option value="">{tr("Choisir un examen")}</option>{filteredExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}</select></label>
            <label className="consultation-care-wide">{tr("Désignation examen")}<input list={`exam-designations-${consultationId}`} maxLength={255} required value={designation} onChange={(event) => setDesignation(event.target.value)} placeholder={tr("Saisir ou choisir une désignation")} /><datalist id={`exam-designations-${consultationId}`}>{filteredDesignations.map((item) => <option key={item} value={item} />)}</datalist></label>
            <label className="consultation-care-wide">{tr("Lieu de réalisation")}<select value={executionLocation} onChange={event => setExecutionLocation(event.target.value as "internal" | "external")}><option value="internal">{tr("Sur place — facturation de la clinique")}</option><option value="external">{tr("Autre clinique / laboratoire — orientation externe")}</option></select></label>
            {executionLocation === "external" && <><label className="consultation-care-wide">{tr("Clinique ou laboratoire destinataire (facultatif à cette étape)")}<input list={`external-providers-${consultationId}`} maxLength={180} value={externalProvider} onChange={event => { setExternalProvider(event.target.value); const match=externalProviders.find(item=>item.name===event.target.value); if(match) setExternalContact(match.contact??""); }} placeholder={tr("Choisir une destination connue ou saisir son nom")} /><datalist id={`external-providers-${consultationId}`}>{externalProviders.map((item,index)=><option key={index} value={item.name}/>)}</datalist></label><label className="consultation-care-wide">{tr("Téléphone / adresse de destination")}<input maxLength={160} value={externalContact} onChange={event=>setExternalContact(event.target.value)}/></label><p className="consultation-care-wide exam-external-note">{tr("Cet examen sera réalisé et facturé ailleurs. Il ne sera pas proposé dans la facture locale.")}</p></>}
            <label>{tr("Date prévue")}<input type="date" required value={examDate} onChange={(event) => setExamDate(event.target.value)} /></label>
            <label>{tr("Heure prévue")}<input type="time" required value={examTime} onChange={(event) => setExamTime(event.target.value)} /></label>
          </div>
          <button type="submit" className="secondary-button consultation-care-add" disabled={!examId || !designation.trim()}>{tr("Ajouter l’examen au panier")}</button>
          </form>
          {examCart.length > 0 && <div className="consultation-care-cart"><strong>{tr("Panier des examens")} · {examCart.length}</strong>{examCart.map((item, index) => <div className="consultation-care-cart-item" key={`${item.catalogId}-${index}`}><span><strong>{item.category} · {item.examName}</strong><small>{tr("Désignation examen")} : {item.designation} · {item.date} {item.time} · {tr(item.executionLocation === "external" ? "Externe" : "Sur place")}{item.externalProvider && ` · ${item.externalProvider}`}</small></span><button type="button" aria-label={`${tr("Retirer")} : ${item.examName}`} onClick={() => setExamCart((current) => current.filter((_, i) => i !== index))}>×</button></div>)}<button type="button" className="primary-button" disabled={savingExams} onClick={() => void saveExams()}>{tr(savingExams ? "Enregistrement…" : "Enregistrer les examens")}</button></div>}
        </>}</div>}
        <section className="consultation-care-history">
        <div className="consultation-care-results-heading"><h4>{tr("Examens enregistrés et résultats du laboratoire")}</h4><button type="button" className="secondary-button" disabled={refreshingSaved} onClick={() => { void refreshSaved().catch(() => setSaveNotice("Impossible d’actualiser les résultats des examens.")); }}>{tr(refreshingSaved ? "Actualisation…" : "Actualiser les résultats")}</button></div>
        {saved.exams.length === 0 ? <p className="consultation-muted">{tr("Aucun examen associé à cette consultation.")}</p> : saved.exams.map((exam) => {
          const performed = exam.executionLocation === "external" ? exam.referralStatus === "result_received" : /réalisé|realise|effectué|effectue|terminé|termine/i.test(exam.status);
          return <article className={`consultation-care-saved-row${exam.executionLocation === "external" ? " external-referral-row" : ""}`} key={exam.id}><div><strong>{exam.category ? `${exam.category} · ` : ""}{exam.name}</strong><small>{tr("Examen")} #{exam.id} · {tr("Désignation examen")} : {exam.designation || exam.name} · {formatClinicalDate(language, `${exam.date}T${exam.time}:00`)}</small><span className={`exam-results-queue-status ${performed ? "completed" : "pending"}`}>{tr(exam.executionLocation === "external" ? referralLabel(exam.referralStatus) : performed ? "Examen effectué" : "À effectuer")}</span></div>{exam.result ? <p>{exam.result}{exam.executionLocation === "internal" && exam.referenceValues && <small>{tr("Valeurs de référence")} : {exam.referenceValues}</small>}{exam.resultDate && <small>{tr("Résultat saisi le")} {formatClinicalDate(language, `${exam.resultDate}T${exam.resultTime ?? "00:00"}:00`)}</small>}</p> : <span className="consultation-result-pending">{tr("Résultat en attente")}</span>}{exam.executionLocation === "internal" && exam.result && <LabResultFlags assessments={exam.assessments}/>} {exam.executionLocation === "internal" && !performed && canRecommendExams && <button type="button" className="secondary-button" disabled={movingExamId !== null} onClick={() => void orientExistingExam(exam.id)}>{tr(movingExamId === exam.id ? "Mise à jour…" : "Orienter cet examen ailleurs")}</button>}{exam.executionLocation === "external" && <ExamReferralControls key={`${exam.id}:${exam.referralStatus}:${exam.externalProvider}`} exam={exam} language={language} canEdit={canRecommendExams} onSaved={refreshSaved}/>}</article>;
        })}
      </section>
      </section>
      <section className="consultation-care-card consultation-care-medicines" aria-label={tr("Prescriptions")}>
        <div className="consultation-care-card-heading"><span>02</span><div><h4>{tr("Prescriptions")}</h4><p>{tr("Ajoutez les médicaments du catalogue à l’ordonnance.")}</p></div></div>
        {canPrescribe && <div className="consultation-care-compose">{!products.length ? <p className="consultation-muted">{tr("Aucun produit n’est disponible dans le catalogue.")}</p> : <>
          <form className="consultation-care-entry-form" onSubmit={(event) => { event.preventDefault(); addMedicine(); }}>
          <div className="consultation-care-form-grid">
            <label className="consultation-care-wide">{tr("Médicament")}<input ref={medicineInputRef} required autoComplete="off" list={`product-options-${consultationId}`} value={productQuery} onChange={(event) => { const query = event.target.value; setProductQuery(query); const exact = products.find((product) => `${product.name}${product.packaging ? ` — ${product.packaging}` : ""} · #${product.id}` === query); setProductId(exact ? String(exact.id) : ""); if (exact) { quantityInputRef.current?.focus(); quantityInputRef.current?.select(); } }} placeholder={tr("Saisir ou rechercher un médicament")} /><datalist id={`product-options-${consultationId}`}>{products.map((product) => <option key={product.id} value={`${product.name}${product.packaging ? ` — ${product.packaging}` : ""} · #${product.id}`} />)}</datalist></label>
            <label>{tr("Quantité")}<input ref={quantityInputRef} type="number" required min="0.01" step="0.01" onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (event.currentTarget.reportValidity()) instructionsInputRef.current?.focus(); } }} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
            <label>{tr("Mode d’emploi")}<input ref={instructionsInputRef} maxLength={100} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); addMedicineButtonRef.current?.focus(); } }} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder={tr("Ex. 1 comprimé, 2 fois par jour")} /></label>
          </div>
          <button ref={addMedicineButtonRef} type="submit" className="secondary-button consultation-care-add" disabled={!selectedProduct || Number(quantity) <= 0}>{tr("Ajouter au panier")}</button>
          </form>
          {medicineCart.length > 0 && <div className="consultation-care-cart"><strong>{tr("Panier des médicaments")} · {medicineCart.length}</strong>{medicineCart.map((item, index) => <div className="consultation-care-cart-item" key={`${item.productId}-${index}`}><span><strong>{item.name}{item.packaging ? ` · ${item.packaging}` : ""}</strong><small>{tr("Quantité")} : {item.quantity}{item.instructions ? ` · ${item.instructions}` : ""}</small></span><button type="button" aria-label={`${tr("Retirer")} : ${item.name}`} onClick={() => setMedicineCart((current) => current.filter((_, i) => i !== index))}>×</button></div>)}<button type="button" className="primary-button" disabled={savingPrescription} onClick={() => void savePrescription()}>{tr(savingPrescription ? "Enregistrement…" : "Enregistrer l’ordonnance")}</button></div>}
        </>}</div>}
        <section className="consultation-care-history"><h4>{tr("Prescriptions enregistrées")}</h4>{saved.prescriptions.length === 0 ? <p className="consultation-muted">{tr("Aucune prescription associée à cette consultation.")}</p> : saved.prescriptions.map((item, index) => <article className="consultation-care-saved-row" key={`${item.orderNumber}-${index}`}><div><strong>{item.name}{item.packaging ? ` · ${item.packaging}` : ""}</strong><small>{tr("Ordonnance")} {item.orderNumber} · {formatClinicalDate(language, `${item.date}T00:00:00`)} · {tr("Quantité")} : {item.quantity}</small></div>{item.instructions && <p>{item.instructions}</p>}</article>)}</section>
      </section>
    </div>}
    {saveNotice && <p className="consultation-care-save-notice" role="status">{tr(saveNotice)}</p>}

  </section>;
}
