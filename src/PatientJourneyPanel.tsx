import { useEffect, useState } from "react";
import { getPatientDossier, type PatientDossier } from "./authApi";
import { translate, type Language } from "./i18n";

const fieldNames: Record<string, string> = {
  date: "Date", time: "Heure", reason: "Motif", status: "Statut", doctor: "Médecin", complaint: "Plainte",
  appointmentId: "Rendez-vous lié", appointmentDate: "Date du rendez-vous", appointmentTime: "Heure du rendez-vous", consultationId: "Consultation liée", origin: "Contexte de prise en charge", visitLink: "Rattachement du prélèvement",
  clinicalExam: "Examen clinique", diagnosis: "Diagnostic", treatment: "Traitement / recommandation", hma: "Histoire de la maladie",
  ca: "Conclusion", admissionDate: "Date d’admission", admissionTime: "Heure d’admission", dischargeDate: "Date de sortie",
  dischargeTime: "Heure de sortie", dischargeReason: "Motif de sortie", observation: "Observation", type: "Type", room: "Chambre",
  temperature: "Température (°C)", weight: "Poids (kg)", height: "Taille (cm)", pt: "Périmètre thoracique", systolic: "TA systolique",
  diastolic: "TA diastolique", pulse: "Pouls", name: "Examen", category: "Catégorie", result: "Résultat", resultDate: "Date du résultat",
  executionLocation: "Lieu de réalisation", externalProvider: "Établissement destinataire", externalContact: "Contact externe", referralStatus: "Orientation", referredAt: "Date d’orientation", reportName: "Compte rendu joint",
  resultTime: "Heure du résultat", orderNumber: "N° commande", medicine: "Médicament", packaging: "Présentation",
  quantity: "Quantité", instructions: "Posologie / instructions", lineId: "Ligne", deliveredName: "Produit délivré", statusLabel: "Statut de délivrance",
  reasonLabel: "Motif", lastMenstrualDate: "Dernières règles", estimatedDeliveryDate: "Date prévue d’accouchement", gravida: "Gestité", parity: "Parité",
  deliveryDate: "Date d’accouchement", deliveryOutcome: "Issue", visitId: "Visite", visitDate: "Date de visite", gestationalWeeks: "Semaines de grossesse",
  fetalHeartRate: "Fréquence cardiaque fœtale", fundalHeight: "Hauteur utérine", assessment: "Évaluation", plan: "Plan de soins",
  invoiceNumber: "N° facture", total: "Total", paid: "Payé", balance: "Solde",
};

function displayValue(key: string, value: unknown): string {
  if (key === "executionLocation") return value === "external" ? "Autre établissement" : "Sur place";
  if (key === "referralStatus") return ({to_refer:"À orienter",referred:"Orienté — résultat attendu",result_received:"Résultat externe reçu"} as Record<string,string>)[String(value)] ?? String(value);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Intl.DateTimeFormat("fr-FR").format(new Date(`${value}T00:00:00`));
  if (key === "status") {
    const statuses: Record<string, string> = { scheduled: "Programmé", confirmed: "Confirmé", completed: "Réalisé", cancelled: "Annulé", no_show: "Absent", pending: "À servir", delivered: "Délivré", partial: "Partiellement servi", paid: "Payée", unpaid: "À payer", ongoing: "En cours", closed: "Clôturé" };
    return statuses[String(value)] ?? String(value);
  }
  return String(value);
}

export function PatientJourneyPanel({ patientId, language, demoMode = false }: { patientId: number; language: Language; demoMode?: boolean }) {
  const tr = (s: string) => translate(language, s);
  const [data, setData] = useState<PatientDossier | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (demoMode) return;
    let active = true;
    void getPatientDossier(patientId).then((dossier) => { if (active) setData(dossier); }).catch(() => { if (active) setError("Parcours non accessible pour ce compte."); });
    return () => { active = false; };
  }, [patientId, demoMode]);
  if (demoMode) return <section className="journey-panel"><header><div><span>DOSSIER MÉDICAL</span><h3>{tr("Parcours du patient")}</h3><p>#{patientId} · {tr("Mode démonstration")}</p></div></header><div className="journey-sections">{["Rendez-vous", "Consultations", "Constantes", "Examens et résultats", "Prescriptions", "Pharmacie", "Hospitalisations", "Maternité", "Factures et paiements"].map((title) => <article key={title}><h4>{tr(title)}</h4><p>{tr("Les données cliniques réelles ne sont pas chargées en mode démonstration.")}</p></article>)}</div></section>;
  if (error) return <section className="journey-panel"><h3>{tr("Parcours du patient")}</h3><p>{tr(error)}</p></section>;
  if (!data) return <section className="journey-panel"><h3>{tr("Parcours du patient")}</h3><p>{tr("Chargement du dossier médical…")}</p></section>;
  const sections = data.sections;
  const newestFirst = <T extends Record<string, unknown>>(rows: T[] | undefined) => rows ? [...rows].sort((a, b) => {
    const dateA = String(a.date ?? a.visitDate ?? a.admissionDate ?? a.deliveryDate ?? a.resultDate ?? "0000-00-00");
    const dateB = String(b.date ?? b.visitDate ?? b.admissionDate ?? b.deliveryDate ?? b.resultDate ?? "0000-00-00");
    const timeA = String(a.time ?? a.admissionTime ?? a.resultTime ?? "00:00");
    const timeB = String(b.time ?? b.admissionTime ?? b.resultTime ?? "00:00");
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    if (timeA !== timeB) return timeB.localeCompare(timeA);
    const idA = Number(a.id ?? a.visitId ?? a.lineId ?? 0);
    const idB = Number(b.id ?? b.visitId ?? b.lineId ?? 0);
    return idB - idA;
  }) : undefined;
  const groups = [["Rendez-vous", newestFirst(sections.appointments)], ["Consultations", newestFirst(sections.consultations)], ["Constantes", newestFirst(sections.vitals)], ["Examens et résultats", newestFirst(sections.exams)], ["Prescriptions", newestFirst(sections.prescriptions)], ["Pharmacie", newestFirst(sections.pharmacy)], ["Hospitalisations", newestFirst(sections.hospitalizations)], ["Maternité", newestFirst(sections.maternity)], ["Factures et paiements", newestFirst(sections.invoices)]] as const;
  return <section className="journey-panel"><header><div><span>DOSSIER MÉDICAL</span><h3>{tr("Parcours de")} {data.patient.name}</h3><p>#{data.patient.id} · {data.patient.gender} · {data.patient.affiliation}</p></div></header><p className="journey-antecedent"><b>{tr("Antécédents")} :</b> {data.patient.antecedent || tr("Aucun antécédent renseigné")}</p><div className="journey-sections">{groups.map(([title, rows]) => rows && <article key={title}><h4>{tr(title)}<span>{rows.length}</span></h4>{rows.length ? rows.map((row, i) => <JourneyEntry key={i} row={row} />) : <p>{tr("Aucun élément")}</p>}</article>)}</div></section>;
}

function JourneyEntry({ row }: { row: Record<string, unknown> }) {
  return <div className="journey-entry">{Object.entries(row).filter(([key, value]) => key !== "reportAvailable" && value !== null && value !== "").map(([key, value]) => <span key={key}><small>{fieldNames[key] ?? key}</small><strong>{displayValue(key, value)}</strong></span>)}{row.reportAvailable === true && typeof row.id === "number" && <a className="secondary-button" href={`/api/exam-referrals/${row.id}/report`}>Télécharger le compte rendu externe</a>}</div>;
}

export function PatientReportRecord({ dossier, language, reportSections, showAntecedent = true }: { dossier: PatientDossier; language: Language; reportSections?: (keyof PatientDossier["sections"])[]; showAntecedent?: boolean }) {
  const tr = (s: string) => translate(language, s);
  const s = dossier.sections;
  const groups = [["Rendez-vous", "appointments", s.appointments], ["Consultations", "consultations", s.consultations], ["Constantes", "vitals", s.vitals], ["Examens et résultats", "exams", s.exams], ["Prescriptions", "prescriptions", s.prescriptions], ["Pharmacie", "pharmacy", s.pharmacy], ["Hospitalisations", "hospitalizations", s.hospitalizations], ["Maternité", "maternity", s.maternity], ["Factures et paiements", "invoices", s.invoices]] as const;
  const birthDate = dossier.patient.birthDate ? new Intl.DateTimeFormat("fr-FR").format(new Date(`${dossier.patient.birthDate}T00:00:00`)) : "";
  return <article className="report-patient-card"><header><div><span>DOSSIER PATIENT</span><h3>{dossier.patient.name}</h3><p>N° {dossier.patient.id} · {dossier.patient.gender} · {dossier.patient.affiliation}</p><p>{dossier.patient.phone ?? ""}{birthDate ? ` · ${birthDate}` : ""}{dossier.patient.address ? ` · ${dossier.patient.address}` : ""}</p></div></header>{showAntecedent && <p className="journey-antecedent"><b>{tr("Antécédents")} :</b> {dossier.patient.antecedent || tr("Aucun antécédent renseigné")}</p>}<div className="report-record-sections">{groups.map(([title, key, rows]) => rows?.length && (!reportSections || reportSections.includes(key)) && <section key={key}><h4>{tr(title)} <small>({rows.length})</small></h4><ReportDataTable section={key} rows={rows} /></section>)}</div></article>;
}

type ReportColumn = { key: string; title: string };
const reportColumns: Record<string, ReportColumn[]> = {
  appointments: [{key:"date",title:"Date"},{key:"time",title:"Heure"},{key:"reason",title:"Motif"},{key:"status",title:"Statut"},{key:"doctor",title:"Médecin"}],
  consultations: [{key:"date",title:"Date"},{key:"time",title:"Heure"},{key:"origin",title:"Origine / rendez-vous"},{key:"doctor",title:"Médecin"},{key:"complaint",title:"Plainte"},{key:"clinicalExam",title:"Examen clinique"},{key:"diagnosis",title:"Diagnostic"},{key:"treatment",title:"Traitement / recommandation"},{key:"hma",title:"Histoire de la maladie"},{key:"ca",title:"Conclusion"}],
  vitals: [{key:"date",title:"Date"},{key:"time",title:"Heure"},{key:"visitLink",title:"Rendez-vous / contexte"},{key:"temperature",title:"Temp. °C"},{key:"weight",title:"Poids kg"},{key:"height",title:"Taille cm"},{key:"systolic",title:"TA syst."},{key:"diastolic",title:"TA diast."},{key:"pulse",title:"Pouls"}],
  exams: [{key:"executionLocation",title:"Lieu"},{key:"externalProvider",title:"Établissement externe"},{key:"referralStatus",title:"Orientation"},{key:"date",title:"Date"},{key:"origin",title:"Consultation / rendez-vous"},{key:"category",title:"Catégorie"},{key:"name",title:"Acte posé"},{key:"result",title:"Résultat"},{key:"resultDate",title:"Date résultat"}],
  prescriptions: [{key:"date",title:"Date"},{key:"origin",title:"Consultation / rendez-vous"},{key:"medicine",title:"Médicament prescrit"},{key:"packaging",title:"Présentation"},{key:"quantity",title:"Quantité"},{key:"instructions",title:"Posologie / instructions"}],
  pharmacy: [{key:"date",title:"Date"},{key:"origin",title:"Consultation / rendez-vous"},{key:"medicine",title:"Médicament prescrit"},{key:"deliveredName",title:"Médicament délivré"},{key:"quantity",title:"Quantité"},{key:"status",title:"Délivrance"},{key:"reason",title:"Motif"}],
  hospitalizations: [{key:"admissionDate",title:"Date admission"},{key:"admissionTime",title:"Heure"},{key:"origin",title:"Consultation / rendez-vous lié"},{key:"type",title:"Type"},{key:"reason",title:"Motif"},{key:"room",title:"Chambre"},{key:"dischargeDate",title:"Date sortie"},{key:"dischargeReason",title:"Motif de sortie"},{key:"observation",title:"Observation"},{key:"doctor",title:"Médecin"}],
  maternity: [{key:"visitDate",title:"Date visite"},{key:"lastMenstrualDate",title:"Dernières règles"},{key:"estimatedDeliveryDate",title:"Accouchement prévu"},{key:"gestationalWeeks",title:"Semaines"},{key:"assessment",title:"Évaluation"},{key:"plan",title:"Plan de soins"},{key:"deliveryDate",title:"Accouchement"},{key:"deliveryOutcome",title:"Issue"}],
  invoices: [{key:"date",title:"Date"},{key:"status",title:"Statut"},{key:"total",title:"Total"},{key:"paid",title:"Payé"},{key:"balance",title:"Solde"}],
};

function ReportDataTable({ section, rows }: { section: string; rows: Array<Record<string, unknown>> }) {
  const columns = reportColumns[section] ?? [];
  const activeColumns = columns.filter((column) => rows.some((row) => row[column.key] !== null && row[column.key] !== undefined && row[column.key] !== ""));
  if (!activeColumns.length) return <p className="report-empty">Aucune donnée enregistrée.</p>;
  return <div className="report-data-scroll"><table className="report-data-table" data-mobile-cards="true"><thead><tr>{activeColumns.map((column) => <th key={column.key}>{column.title}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{activeColumns.map((column) => <td key={column.key} data-label={column.title}>{row[column.key] === null || row[column.key] === undefined || row[column.key] === "" ? "—" : displayValue(column.key, row[column.key])}</td>)}</tr>)}</tbody></table></div>;
}
