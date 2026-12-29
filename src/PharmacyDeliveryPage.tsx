import { MedicineInventoryPage } from "./MedicineInventoryPage";
import { useEffect, useMemo, useRef, useState } from "react";
import { AuthApiError, getDispensingLocations, getPharmacyDeliveries, updatePharmacyDelivery, type PharmacyCatalogProduct, type PharmacyDeliveryRow, type PharmacyMovementSummary } from "./authApi";
import { formatPatientAge } from "./patientFormatting";
import { translate, type Language } from "./i18n";
import { DateRangeFilter } from "./DateRangeFilter";
import { periodRange, type DateRange } from "./dateRange";

type Action = "delivered" | "substitute" | "not_delivered";
type PatientGroup = { id: number; name: string; gender: string; birthDate: string | null; affiliation: string; lines: PharmacyDeliveryRow[]; status: "pending" | "partial" | "served" };
const substitutionReasons = [
  "Rupture de stock du médicament prescrit",
  "Médicament prescrit indisponible",
  "Dosage prescrit indisponible",
  "Forme ou présentation indisponible",
  "Remplacement par un équivalent générique",
  "Produit retiré ou périmé",
  "Autre motif validé par le pharmacien",
];

export function PharmacyDeliveryPage({ language, canUpdate, onBack }: { language: Language; canUpdate: boolean; onBack: () => void }) {
  const tr = (value: string) => translate(language, value);
  const [rows, setRows] = useState<PharmacyDeliveryRow[]>([]);
  const [products, setProducts] = useState<PharmacyCatalogProduct[]>([]);
  const [movementSummary, setMovementSummary] = useState<PharmacyMovementSummary[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | PatientGroup["status"]>("pending");
  const [search, setSearch] = useState("");
  const [patientIdSearch, setPatientIdSearch] = useState("");
  const [dateRange, setDateRange] = useState<DateRange | null>(() => periodRange("day"));
  const [action, setAction] = useState<Action | null>(null);
  const [replacementId, setReplacementId] = useState("");
  const [replacementSearch, setReplacementSearch] = useState("");
  const [activeReplacementIndex, setActiveReplacementIndex] = useState(0);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [showStock,setShowStock]=useState(false);
  const [resolvedLocationId,setResolvedLocationId]=useState<number|null>(null);
  const [locations,setLocations]=useState<import("../shared/medicine-stock").MedicineLocation[]>([]),[locationId,setLocationId]=useState("");
  useEffect(()=>{void getDispensingLocations().then(data=>setLocations(data.locations.filter(l=>l.active&&l.kind==="pharmacy"))).catch(()=>{});},[]);
  const [reportPage, setReportPage] = useState<"none" | "summary" | "detail">("none");
  const refreshSequence = useRef(0);

  async function refresh(showLoading = false) {
    const requestSequence = ++refreshSequence.current;
    if (showLoading) setLoading(true);
    try {
      const data = await getPharmacyDeliveries(dateRange?.from, dateRange?.to,locationId?Number(locationId):undefined);
      if (requestSequence !== refreshSequence.current) return;
      setResolvedLocationId(data.locationId);
      setRows(data.deliveries);
      setProducts(data.products);
      setMovementSummary(data.movementSummary);
      setNotice("");
    } catch (error) {
      if (requestSequence !== refreshSequence.current) return;
      console.error("Chargement de la file pharmacie impossible.", error);
      setNotice(error instanceof AuthApiError && error.code === "permission_denied" ? "Votre compte n’a pas accès au module de pharmacie." : "Impossible de charger les prescriptions à servir.");
    } finally { if (requestSequence === refreshSequence.current) setLoading(false); }
  }

  useEffect(() => { void refresh(true); const timer = window.setInterval(() => void refresh(), 30000); return () => window.clearInterval(timer); }, [dateRange?.from, dateRange?.to,locationId]);

  const patientGroups = useMemo<PatientGroup[]>(() => {
    const grouped = new Map<number, PharmacyDeliveryRow[]>();
    for (const row of rows) grouped.set(row.patientId, [...(grouped.get(row.patientId) ?? []), row]);
    return [...grouped.entries()].map(([id, lines]) => {
      const hasOpenLine = lines.some((line) => line.status === "pending" || line.status === "not_delivered");
      const hasCompletedLine = lines.some((line) => line.status === "delivered" || line.status === "substituted");
      const status: PatientGroup["status"] = hasOpenLine ? hasCompletedLine ? "partial" : "pending" : "served";
      return {
        id, name: lines[0].patientName, gender: lines[0].patientGender, birthDate: lines[0].patientBirthDate,
        affiliation: lines[0].patientAffiliation, lines,
        status,
      };
    }).sort((first, second) => first.name.localeCompare(second.name, language));
  }, [rows, language]);

  const patientsInPeriod = patientGroups.flatMap((patient) => {
    const lines = dateRange ? patient.lines.filter((line) => line.date >= dateRange.from && line.date <= dateRange.to) : patient.lines;
    if (!lines.length) return [];
    const hasOpenLine = lines.some((line) => line.status === "pending" || line.status === "not_delivered");
    const hasCompletedLine = lines.some((line) => line.status === "delivered" || line.status === "substituted");
    return [{ ...patient, lines, status: hasOpenLine ? hasCompletedLine ? "partial" as const : "pending" as const : "served" as const }];
  });
  const statusCounts = {
    all: patientsInPeriod.length,
    pending: patientsInPeriod.filter((patient) => patient.status === "pending").length,
    partial: patientsInPeriod.filter((patient) => patient.status === "partial").length,
    served: patientsInPeriod.filter((patient) => patient.status === "served").length,
  };
  const reportLines = patientGroups.flatMap((patient) => {
    const lines = dateRange ? patient.lines.filter((line) => line.date >= dateRange.from && line.date <= dateRange.to) : patient.lines;
    return lines.map((line) => ({ patient, line }));
  });
  const reportAffiliations = useMemo(() => {
    const groups = new Map<string, typeof reportLines>();
    for (const item of reportLines) groups.set(item.patient.affiliation || tr("Sans affiliation"), [...(groups.get(item.patient.affiliation || tr("Sans affiliation")) ?? []), item]);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, language)).map(([affiliation, items]) => ({
      affiliation,
      patients: [...new Map(items.map((item) => [item.patient.id, item.patient])).values()].sort((a, b) => a.name.localeCompare(b.name, language)).map((patient) => ({ patient, lines: items.filter((item) => item.patient.id === patient.id).map((item) => item.line) })),
    }));
  }, [reportLines, language]);
  const reportTotals = reportLines.reduce((totals, { line }) => ({
    quantity: totals.quantity + line.quantity,
    value: totals.value + line.quantity * line.unitPrice,
    delivered: totals.delivered + (line.status === "delivered" || line.status === "substituted" ? 1 : 0),
    pending: totals.pending + (line.status === "pending" ? 1 : 0),
    notDelivered: totals.notDelivered + (line.status === "not_delivered" ? 1 : 0),
    substitutions: totals.substitutions + (line.status === "substituted" ? 1 : 0),
  }), { quantity: 0, value: 0, delivered: 0, pending: 0, notDelivered: 0, substitutions: 0 });
  const stockMovementTotals = movementSummary.reduce((totals, item) => ({ entries: totals.entries + item.entries, delivered: totals.delivered + item.delivered, returnedEntries: totals.returnedEntries + item.returnedEntries, returnedSales: totals.returnedSales + item.returnedSales }), { entries: 0, delivered: 0, returnedEntries: 0, returnedSales: 0 });
  const money = (value: number) => new Intl.NumberFormat(language === "fr" ? "fr-FR" : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  const filteredPatients = patientsInPeriod.filter((patient) => {
    const matchesFilter = filter === "all" || patient.status === filter;
    const matchesName = patient.name.toLocaleLowerCase(language).includes(search.trim().toLocaleLowerCase(language));
    const matchesId = !patientIdSearch.trim() || String(patient.id).includes(patientIdSearch.trim());
    return matchesFilter && matchesName && matchesId;
  });
  const selectedPatient = filteredPatients.find((patient) => patient.id === selectedPatientId) ?? null;
  const selectedDelivery = selectedPatient?.lines.find((line) => line.lineId === selectedLineId) ?? null;
  const replacements = products.filter((product) => product.id !== selectedDelivery?.prescribedProductId && product.stock >= (selectedDelivery?.quantity ?? Infinity));
  const matchingReplacements = replacements.filter((product) => `${product.name} ${product.packaging ?? ""}`.toLocaleLowerCase(language).includes(replacementSearch.trim().toLocaleLowerCase(language)));
  const selectedReplacement = replacements.find((product) => String(product.id) === replacementId) ?? null;

  function deliveryErrorMessage(error: unknown): string {
    const code = error instanceof AuthApiError ? error.code : "";
    if (code === "insufficient_stock") return "Stock insuffisant dans la pharmacie de délivrance pour la quantité prescrite.";
    if (code === "prescription_already_delivered") return "Cette ligne a déjà été délivrée ou substituée. Actualisez la file.";
    if (code === "prescription_line_not_found") return "Prescription introuvable pour cette clinique. Actualisez la file.";
    if (code === "permission_denied") return "Votre compte n’a pas le droit de confirmer une délivrance (permission pharmacie : mise à jour).";
    if (code === "unauthenticated") return "Votre session a expiré. Reconnectez-vous puis réessayez.";
    if (code === "invalid_substitute_product" || code === "invalid_input") return "Les données de délivrance ou de substitution sont invalides.";
    if (code === "api_unavailable") return "Le serveur ne répond pas. Vérifiez que l’API est démarrée.";
    return `Échec de l’enregistrement (${code || "erreur réseau"}). Consultez les journaux du serveur.`;
  }

  function startLineAction(line: PharmacyDeliveryRow, nextAction: Action) {
    if (nextAction === "delivered") {
      void saveAction(line, nextAction);
      return;
    }
    setSelectedPatientId(line.patientId);
    setSelectedLineId(line.lineId);
    setAction(nextAction);
    setReason("");
    setReplacementId("");
    setReplacementSearch("");
    setActiveReplacementIndex(0);
    setNotice("");
  }

  async function deliverAllForPatient() {
    if (!selectedPatient) return;
    const candidates = selectedPatient.lines.filter((line) => line.status === "pending" || line.status === "not_delivered");
    if (!candidates.length) return;
    if (!window.confirm(`Confirmer la délivrance de ${candidates.length} ligne(s) pour ${selectedPatient.name} ?`)) return;
    setSaving(true);
    setNotice("");
    const insufficientStock: string[] = [];
    const failures: string[] = [];
    for (const line of candidates) {
      try { await updatePharmacyDelivery(line.lineId, { action: "delivered",...(locationId||resolvedLocationId?{locationId:Number(locationId||resolvedLocationId)}:{}) }); }
      catch (error) {
        if (error instanceof AuthApiError && error.code === "insufficient_stock") insufficientStock.push(line.prescribedName);
        else failures.push(`${line.prescribedName} (${error instanceof AuthApiError ? error.code : "erreur réseau"})`);
      }
    }
    await refresh();
    setSaving(false);
    const delivered = candidates.length - insufficientStock.length - failures.length;
    setNotice(insufficientStock.length || failures.length
      ? `Délivrance partielle : ${delivered}/${candidates.length}. Stock insuffisant : ${insufficientStock.join(", ") || "aucun"}. Autres erreurs : ${failures.join(", ") || "aucune"}.`
      : `${candidates.length} ligne(s) délivrée(s).`);
  }

  async function saveAction(line: PharmacyDeliveryRow, nextAction: Action, actionReason = reason, nextReplacementId = replacementId) {
    setSaving(true);
    setNotice("");
    try {
      await updatePharmacyDelivery(line.lineId, {
        action: nextAction,
        ...(locationId||resolvedLocationId?{locationId:Number(locationId||resolvedLocationId)}:{}),
        ...(nextAction === "substitute" ? { replacementProductId: Number(nextReplacementId) } : {}),
        ...(actionReason.trim() ? { reason: actionReason.trim() } : {}),
      });
      const successMessage = nextAction === "not_delivered" ? "Non-délivrance enregistrée avec son motif." : nextAction === "substitute" ? "Substitution délivrée et ajoutée à l’historique." : "Médicament délivré et stock mis à jour.";
      setAction(null); setReason(""); setReplacementId("");
      setReplacementSearch("");
      await refresh();
      setNotice(successMessage);
    } catch (error) {
      setNotice(deliveryErrorMessage(error));
    } finally { setSaving(false); }
  }

  async function submitAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDelivery || !action) return;
    if (action === "substitute" && !replacementId) { setNotice("Choisissez le produit de remplacement."); return; }
    if ((action === "substitute" || action === "not_delivered") && !reason.trim()) { setNotice("Précisez le motif pour assurer la traçabilité."); return; }
    await saveAction(selectedDelivery, action);
  }

  function handleReplacementKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && matchingReplacements.length) {
      event.preventDefault();
      setActiveReplacementIndex((current) => (current + 1) % matchingReplacements.length);
    } else if (event.key === "ArrowUp" && matchingReplacements.length) {
      event.preventDefault();
      setActiveReplacementIndex((current) => (current - 1 + matchingReplacements.length) % matchingReplacements.length);
    } else if (event.key === "Enter") {
      if (matchingReplacements.length) {
        event.preventDefault();
        const product = matchingReplacements[Math.min(activeReplacementIndex, matchingReplacements.length - 1)];
        setReplacementId(String(product.id));
        setReplacementSearch(`${product.name}${product.packaging ? ` · ${product.packaging}` : ""}`);
      }
    } else if (event.key === "Escape") {
      setReplacementSearch(selectedReplacement ? `${selectedReplacement.name}${selectedReplacement.packaging ? ` · ${selectedReplacement.packaging}` : ""}` : "");
    }
  }

  function choosePatient(patient: PatientGroup) {
    setSelectedPatientId(patient.id); setSelectedLineId(null); setAction(null); setReason(""); setReplacementId(""); setNotice("");
  }

  function chooseDelivery(line: PharmacyDeliveryRow) {
    setSelectedLineId(line.lineId); setAction(null); setReason(""); setReplacementId(""); setNotice("");
  }

  function renderActionForm(line: PharmacyDeliveryRow) {
    if (!action || selectedLineId !== line.lineId) return null;
    return <form className="pharmacy-action-form pharmacy-action-form-inline" onSubmit={(event) => void submitAction(event)}>
      <h3>{tr(action === "substitute" ? "Enregistrer une substitution" : "Tracer la non-délivrance")}</h3>
      {action === "substitute" && <label className="pharmacy-replacement-picker">{tr("Produit de remplacement disponible")}
        <input role="combobox" aria-autocomplete="list" aria-expanded={matchingReplacements.length > 0} aria-controls={`replacement-options-${line.lineId}`} aria-activedescendant={matchingReplacements[activeReplacementIndex] ? `replacement-${line.lineId}-${matchingReplacements[activeReplacementIndex].id}` : undefined} autoComplete="off" required value={replacementSearch} onFocus={() => setActiveReplacementIndex(0)} onChange={(event) => { setReplacementSearch(event.target.value); setReplacementId(""); setActiveReplacementIndex(0); }} onKeyDown={handleReplacementKeyDown} placeholder={tr("Rechercher un médicament… (↑ ↓ puis Entrée)")} />
        {replacementId && selectedReplacement && <small className="pharmacy-replacement-selected">✓ {tr("Sélectionné")} : {selectedReplacement.name} · {tr("stock")} {selectedReplacement.stock}</small>}
        {replacementSearch.trim() && matchingReplacements.length > 0 && <ul className="pharmacy-replacement-options" id={`replacement-options-${line.lineId}`} role="listbox">{matchingReplacements.map((product, index) => <li key={product.id}><button type="button" id={`replacement-${line.lineId}-${product.id}`} role="option" aria-selected={index === activeReplacementIndex} className={index === activeReplacementIndex ? "active" : ""} onMouseEnter={() => setActiveReplacementIndex(index)} onClick={() => { setReplacementId(String(product.id)); setReplacementSearch(`${product.name}${product.packaging ? ` · ${product.packaging}` : ""}`); }}>{product.name}{product.packaging ? ` · ${product.packaging}` : ""}<small>{tr("Stock disponible")} : {product.stock}</small></button></li>)}</ul>}
        {replacements.length === 0 ? <small>{tr("Aucun produit de remplacement avec un stock suffisant.")}</small> : replacementSearch.trim() && matchingReplacements.length === 0 ? <small>{tr("Aucun médicament correspondant avec un stock suffisant.")}</small> : null}
      </label>}
      {action === "substitute" && <label>{tr("Motif de substitution")}<select required value={reason} onChange={(event) => setReason(event.target.value)}><option value="">{tr("Choisir un motif")}</option>{substitutionReasons.map((item) => <option key={item} value={item}>{tr(item)}</option>)}</select></label>}
      {action === "not_delivered" && <label>{tr("Motif de non-délivrance")}<textarea required maxLength={255} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={tr("Ex. rupture de stock, produit indisponible…")} /></label>}
      <div><button type="button" className="cancel-button" disabled={saving} onClick={() => setAction(null)}>{tr("Annuler")}</button><button type="submit" className="primary-button" disabled={saving || (action === "substitute" && (!replacementId || replacements.length === 0))}>{tr(saving ? "Enregistrement…" : "Confirmer cette ligne")}</button></div>
    </form>;
  }

  const statusText = (status: PatientGroup["status"]) => tr(status === "served" ? "Servi" : status === "partial" ? "Partiellement servi" : "À servir");
  const medicineStatusText = (status: PharmacyDeliveryRow["status"]) => tr(status === "pending" ? "À délivrer" : status === "not_delivered" ? "Non délivré" : status === "substituted" ? "Substitué" : "Délivré");

  if(showStock)return <MedicineInventoryPage language={language} onBack={()=>setShowStock(false)}/>;

  if (reportPage !== "none") return <section className="consultation-workspace pharmacy-workspace pharmacy-report-screen">
    <header className="welcome-row page-welcome no-print"><div><div className="date-label"><span className="date-dot" />{tr("PHARMACIE & DÉLIVRANCE")}</div><h1>{tr(reportPage === "summary" ? "Rapport synthèse des mouvements" : "Rapport détaillé des livraisons")}</h1><p>{tr("Période")} : {dateRange ? `${dateRange.from} — ${dateRange.to}` : tr("Toutes les périodes")}</p></div><div><button type="button" className="secondary-button" onClick={() => setReportPage("none")}>← {tr("Retour à la pharmacie")}</button> <button type="button" className="primary-button" onClick={() => window.print()}>{tr("Imprimer le rapport")}</button></div></header>
    <section className="pharmacy-report-tabs no-print"><button type="button" className={reportPage === "summary" ? "active" : ""} onClick={() => setReportPage("summary")}>{tr("Rapport synthèse")}</button><button type="button" className={reportPage === "detail" ? "active" : ""} onClick={() => setReportPage("detail")}>{tr("Rapport détaillé")}</button><DateRangeFilter language={language} value={dateRange} onChange={setDateRange} initialPeriod="day" /></section>
    {loading ? <p className="consultation-muted">{tr("Chargement du rapport…")}</p> : <section className="pharmacy-report-page"><header className="pharmacy-report-heading"><div><span>{tr("RAPPORT PHARMACIE")}</span><h2>{tr(reportPage === "summary" ? "Synthèse périodique des mouvements de stock" : "Détail périodique des livraisons")}</h2><p>{tr("Période")} : {dateRange ? `${dateRange.from} — ${dateRange.to}` : tr("Toutes les périodes")}</p></div><small>{new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date())}</small></header>
      {reportPage === "summary" && <><div className="pharmacy-report-summary"><article><small>{tr("Lignes d’ordonnance")}</small><strong>{reportLines.length}</strong></article><article><small>{tr("Quantité totale")}</small><strong>{money(reportTotals.quantity)}</strong></article><article><small>{tr("Valeur totale (PTV)")}</small><strong>{money(reportTotals.value)}</strong></article><article><small>{tr("Délivrées / substituées")}</small><strong>{reportTotals.delivered}</strong></article><article><small>{tr("À délivrer")}</small><strong>{reportTotals.pending}</strong></article><article><small>{tr("Non délivrées")}</small><strong>{reportTotals.notDelivered}</strong></article><article><small>{tr("Substitutions")}</small><strong>{reportTotals.substitutions}</strong></article></div>
      <section className="pharmacy-stock-movement-summary"><header><h3>{tr("Synthèse des mouvements de stock")}</h3><p>{tr(resolvedLocationId?"Source : journal de la pharmacie sélectionnée · approvisionnements et livraisons de la période · stock actuel. Les transferts figurent dans le journal des emplacements.":"Source : tsynthese · mouvements de la période sélectionnée")}</p></header><div className="pharmacy-report-summary"><article><small>{tr(resolvedLocationId?"Approvisionnements reçus":"Entrées (qte_entree)")}</small><strong>{money(stockMovementTotals.entries)}</strong></article><article><small>{tr("Livrées (qte_vendue)")}</small><strong>{money(stockMovementTotals.delivered)}</strong></article><article><small>{tr("Retours entrée")}</small><strong>{money(stockMovementTotals.returnedEntries)}</strong></article><article><small>{tr("Retours ventes")}</small><strong>{money(stockMovementTotals.returnedSales)}</strong></article></div><div className="table-scroll"><table data-mobile-cards="true"><thead><tr><th>{tr("Code produit")}</th><th>{tr("Médicament")}</th><th>{tr(resolvedLocationId?"Stock actuel de la pharmacie":"Stock selon dernier mouvement")}</th><th>{tr(resolvedLocationId?"Approvisionnements":"Entrées")}</th><th>{tr("Livrées")}</th><th>{tr("Retours entrée")}</th><th>{tr("Retours ventes")}</th></tr></thead><tbody>{movementSummary.map((item) => <tr key={item.productId}><td data-label={tr("Code produit")}>{item.productId}</td><td data-label={tr("Médicament")}>{item.name}{item.packaging ? ` · ${item.packaging}` : ""}</td><td data-label={tr("Stock")}>{item.stock === null ? "—" : money(item.stock)}</td><td data-label={tr("Approvisionnements")}>{money(item.entries)}</td><td data-label={tr("Livrées")}>{money(item.delivered)}</td><td data-label={tr("Retours entrée")}>{money(item.returnedEntries)}</td><td data-label={tr("Retours ventes")}>{money(item.returnedSales)}</td></tr>)}</tbody></table>{!movementSummary.length && <p>{tr("Aucun mouvement sur cette période.")}</p>}</div></section></>}
      {reportPage === "detail" && <>{reportAffiliations.map((group) => <section className="pharmacy-report-affiliation" key={group.affiliation}><header><h3>{group.affiliation}<span> · {group.patients.length} {tr("patient(s)")}</span><strong className="pharmacy-affiliation-subtotal">{tr("Sous-total affiliation")} : {money(group.patients.flatMap((patient) => patient.lines).reduce((sum, line) => sum + line.quantity * line.unitPrice, 0))}</strong></h3></header>{group.patients.map(({ patient, lines }) => {
        const orders = [...new Map(lines.map((line) => [line.orderNumber, lines.filter((candidate) => candidate.orderNumber === line.orderNumber)])).values()];
        return <article className="pharmacy-report-patient" key={patient.id}><h4>{patient.name} <small>IDPat #{patient.id} · {tr(patient.gender)} · {formatPatientAge(language, patient.birthDate)}</small></h4>{orders.map((orderLines) => <div className="pharmacy-report-order" key={orderLines[0].orderNumber}><div className="pharmacy-report-order-heading">{tr("Ordonnance")} {orderLines[0].orderNumber} · {orderLines[0].origin === "consultation" ? `${tr("Consultation")} #${orderLines[0].originId ?? "—"}` : orderLines[0].origin === "hospitalization" ? `${tr("Hospitalisation")} #${orderLines[0].originId ?? "—"}` : tr("Origine non renseignée")}</div><div className="table-scroll"><table data-mobile-cards="true"><thead><tr><th>{tr("Médicament")}</th><th>{tr("Emballage")}</th><th>{tr("Quantité")}</th><th>{tr("PUV")}</th><th>{tr("PTV")}</th><th>{tr("Statut")}</th><th>{tr("Substitution")}</th></tr></thead><tbody>{orderLines.map((line) => <tr key={line.lineId}><td data-label={tr("Médicament")}>{line.prescribedName}</td><td data-label={tr("Emballage")}>{line.packaging ?? "—"}</td><td data-label={tr("Quantité")}>{money(line.quantity)}</td><td data-label={tr("PUV")}>{money(line.unitPrice)}</td><td data-label={tr("PTV")}>{money(line.quantity * line.unitPrice)}</td><td data-label={tr("Statut")}>{medicineStatusText(line.status)}</td><td data-label={tr("Substitution")}>{line.status === "substituted" ? line.deliveredName ?? "—" : "—"}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>{tr("Sous-total ordonnance")}</th><td>{money(orderLines.reduce((sum,line) => sum+line.quantity,0))}</td><td>—</td><td>{money(orderLines.reduce((sum,line) => sum+line.quantity*line.unitPrice,0))}</td><td colSpan={2}></td></tr></tfoot></table></div></div>)}</article>;
      })}</section>)}{!reportLines.length && <p>{tr("Aucune ligne de délivrance pour cette période.")}</p>}</>}
    </section>}</section>;

  return <section className="consultation-workspace pharmacy-workspace">
    <header className="welcome-row page-welcome"><div><div className="date-label"><span className="date-dot" />{tr("PHARMACIE & DÉLIVRANCE")}</div><h1>{tr("Patients et médicaments prescrits")}</h1><p>{tr("Sélectionnez un patient pour afficher ses médicaments et suivre leur délivrance ou substitution.")}</p></div><button className="secondary-button" onClick={onBack}>{tr("Retour au tableau de bord")}</button></header>
    {notice && <div className="access-notice" role="status">{tr(notice)}</div>}
    <div className="pharmacy-patient-filter-panel">
      <div className="pharmacy-patient-status-filters" role="tablist" aria-label={tr("Filtrer les patients selon le statut")}>
        {(["all", "pending", "partial", "served"] as const).map((status) => <button type="button" role="tab" aria-selected={filter === status} className={`pharmacy-filter-status pharmacy-filter-${status}${filter === status ? " active" : ""}`} onClick={() => setFilter(status)} key={status}>{tr(status === "all" ? "Tous" : status === "pending" ? "À servir" : status === "partial" ? "Partiellement servi" : "Servi")} <span>{statusCounts[status]}</span></button>)}
      </div>
      <div className="pharmacy-patient-filters">
        <label className="pharmacy-patient-search"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("Rechercher par nom")} aria-label={tr("Rechercher par nom")} /></label>
        <label className="pharmacy-filter-field">{tr("IdPat")}<input inputMode="numeric" value={patientIdSearch} onChange={(event) => setPatientIdSearch(event.target.value.replace(/\D/g, ""))} placeholder={tr("Identifiant patient")} aria-label={tr("Filtrer par IdPat")} /></label>
        <DateRangeFilter language={language} value={dateRange} onChange={setDateRange} initialPeriod="day" />
        {(search || patientIdSearch || dateRange || filter !== "all") && <button type="button" className="secondary-button pharmacy-clear-filters" onClick={() => { setSearch(""); setPatientIdSearch(""); setDateRange(null); setFilter("all"); }}>{tr("Effacer les filtres")}</button>}
      </div>
    </div>

    {locations.length>0&&<section className="panel no-print"><label>{tr("Pharmacie de délivrance")}<select disabled={saving} value={locationId} onChange={e=>{setLocationId(e.target.value);setResolvedLocationId(null);setAction(null);setRows([]);setProducts([]);}}><option value="">{tr("Pharmacie par défaut")} · {locations.find(l=>l.isDefault)?.name??locations[0]?.name}</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><p>{tr("Les livraisons et substitutions sont déduites uniquement de la pharmacie sélectionnée.")}</p></section>}
    <section className="panel pharmacy-report-controls no-print"><div><h2>{tr("Rapports périodiques de délivrance")}</h2><p>{tr("La synthèse des mouvements et le détail des ordonnances sont séparés.")}</p></div><div><button type="button" className="primary-button" onClick={()=>setShowStock(true)}>{tr("Situation de stock")}</button><button type="button" className="secondary-button" onClick={() => setReportPage("summary")}>{tr("Rapport synthèse")}</button><button type="button" className="secondary-button" onClick={() => setReportPage("detail")}>{tr("Rapport détaillé")}</button></div></section>

    <div className="pharmacy-patient-workspace">
      <section className="panel pharmacy-patient-list"><div className="panel-heading"><div><h2>{tr("Patients")}</h2><p>{filteredPatients.length} {tr("patient(s) avec prescription")}</p></div></div>
        {loading ? <p className="consultation-muted">{tr("Chargement des patients…")}</p> : filteredPatients.length === 0 ? <div className="vitals-empty-panel"><span className="vitals-empty-icon">✓</span><h2>{tr("Aucun patient dans cette liste")}</h2><p>{tr("Les patients apparaîtront ici dès qu’une ordonnance sera enregistrée.")}</p></div> : filteredPatients.map((patient) => <button type="button" key={patient.id} aria-pressed={selectedPatientId === patient.id} className={`pharmacy-patient-row pharmacy-patient-${patient.status}${selectedPatientId === patient.id ? " selected" : ""}`} onClick={() => choosePatient(patient)}>
          <span className="pharmacy-patient-avatar">{patient.name.trim().slice(0, 1).toLocaleUpperCase()}</span>
          <span className="pharmacy-patient-main"><strong>{patient.name}</strong><small>{patient.affiliation}</small><small>{tr(patient.gender)} · {formatPatientAge(language, patient.birthDate)}</small><small>{patient.lines.length} {tr("médicament(s)")} · {patient.lines.filter((line) => line.status === "delivered" || line.status === "substituted").length} {tr("servi(s)")}</small></span>
          <span className={`pharmacy-status pharmacy-patient-status-${patient.status}`}>{statusText(patient.status)}</span>
        </button>)}
      </section>

      <section className="panel pharmacy-medication-panel">
        {!selectedPatient ? <div className="vitals-empty-panel"><span className="vitals-empty-icon">Rx</span><h2>{tr("Sélectionnez un patient")}</h2><p>{tr("Son affiliation, son sexe, son âge et ses prescriptions seront affichés dans son dossier pharmacie.")}</p></div> : <>
          <div className="pharmacy-selected-patient"><div><span className="modal-kicker">{tr("DOSSIER PHARMACIE")} · IDPat #{selectedPatient.id}</span><h2>{selectedPatient.name}</h2><p>{selectedPatient.affiliation} · {tr(selectedPatient.gender)} · {formatPatientAge(language, selectedPatient.birthDate)}</p></div><span className={`pharmacy-status pharmacy-patient-status-${selectedPatient.status}`}>{statusText(selectedPatient.status)}</span></div>
          <section className="pharmacy-medication-list"><div className="panel-heading"><div><h3>{tr("Médicaments prescrits")}</h3><p>{selectedPatient.lines.length} {tr("ligne(s) d’ordonnance")}</p></div>{canUpdate && selectedPatient.lines.some((line) => line.status === "pending" || line.status === "not_delivered") && <button type="button" className="primary-button pharmacy-deliver-all" disabled={saving} onClick={() => void deliverAllForPatient()}>{tr(saving ? "Délivrance…" : "Tout délivrer")}</button>}</div>
            {selectedPatient.lines.map((line) => <article key={line.lineId} className={`pharmacy-medication-row pharmacy-medication-${line.status}${selectedLineId === line.lineId ? " selected" : ""}`}>
              <button type="button" aria-pressed={selectedLineId === line.lineId} className="pharmacy-medication-main" onClick={() => chooseDelivery(line)}><span className="pharmacy-order-pill">Rx</span><span className="pharmacy-order-copy"><strong>{line.prescribedName}{line.packaging ? ` · ${line.packaging}` : ""}</strong><small className={`pharmacy-origin pharmacy-origin-${line.origin}`}>{tr("Provenance")} : {tr(line.origin === "consultation" ? "Consultation" : line.origin === "hospitalization" ? "Hospitalisation" : "Origine non renseignée")}{line.originId !== null ? ` #${line.originId}` : ""}</small><small>{tr("Ordonnance")} {line.orderNumber} · {line.date} · {tr("Quantité")} {line.quantity}</small><small className={line.prescribedStock < line.quantity ? "pharmacy-stock-low" : "pharmacy-stock-ok"}>{tr("Stock disponible")} : {line.prescribedStock}</small>{line.instructions && <small>{tr("Mode d’emploi")} : {line.instructions}</small>}{line.status === "not_delivered" && <em>{line.reason}</em>}{line.status === "substituted" && <em className="pharmacy-substitute-label">{tr("Remplacé par")} : {line.deliveredName}</em>}</span><span className={`pharmacy-status pharmacy-status-${line.status}`}>{medicineStatusText(line.status)}</span></button>
              {canUpdate && (line.status === "pending" || line.status === "not_delivered") && <div className="pharmacy-line-actions"><button type="button" className="pharmacy-line-deliver" disabled={saving || line.prescribedStock < line.quantity} title={line.prescribedStock < line.quantity ? tr("Stock insuffisant pour la quantité prescrite") : undefined} onClick={() => startLineAction(line, "delivered")}>{tr("Délivrer")}</button><button type="button" className="pharmacy-line-substitute" disabled={saving} onClick={() => startLineAction(line, "substitute")}>{tr("Substituer")}</button><button type="button" className="pharmacy-line-undelivered" disabled={saving} onClick={() => startLineAction(line, "not_delivered")}>{tr("Non délivré")}</button></div>}
              {renderActionForm(line)}
            </article>)}
          </section>

          {selectedDelivery && <section className="pharmacy-delivery-detail">
            <div className="pharmacy-prescribed-product"><small>{tr("MÉDICAMENT PRESCRIT")}</small><strong>{selectedDelivery.prescribedName}{selectedDelivery.packaging ? ` · ${selectedDelivery.packaging}` : ""}</strong><span>{tr("Quantité")} : {selectedDelivery.quantity}{selectedDelivery.instructions ? ` · ${tr("Mode d’emploi")} : ${selectedDelivery.instructions}` : ""}</span></div>
            <section className="pharmacy-event-history"><div className="panel-heading"><div><h3>{tr("Historique de traçabilité")}</h3><p>{tr("Chaque tentative et chaque changement de produit sont conservés.")}</p></div></div>
              {selectedDelivery.history.length === 0 ? <p className="consultation-muted">{selectedDelivery.reason ? `${tr("Non délivré")} : ${selectedDelivery.reason}` : selectedDelivery.deliveredName ? `${tr("Substitution legacy")} : ${selectedDelivery.deliveredName}` : tr("Aucun événement de délivrance pour cette ligne.")}</p> : selectedDelivery.history.map((event) => <article className="pharmacy-event-row" key={event.id}><span className={`pharmacy-status pharmacy-status-${event.status}`}>{tr(event.status === "delivered" ? "Délivré" : event.status === "substituted" ? "Substitution" : "Non délivré")}</span><div><strong>{event.deliveredName ?? event.prescribedName}{event.status === "substituted" && ` · ${tr("remplace")} ${event.prescribedName}`}</strong><small>{event.date} · {event.actor ?? tr("Utilisateur")}{event.reason ? ` · ${event.reason}` : ""}</small>{event.stockBefore !== null && event.stockAfter !== null && <small>{tr("Stock")} : {event.stockBefore} → {event.stockAfter}</small>}</div></article>)}
            </section>
          </section>}
        </>}
      </section>
    </div>
  </section>;
}
