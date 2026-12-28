import {ClinicalDiagnosisStatistics} from './ClinicalDiagnosisStatistics';
import { useMemo, useState } from "react";
import { getPatientDossier, type PatientDossier, type PatientRelation } from "./authApi";
import { translate, type Language } from "./i18n";
import { PatientReportRecord } from "./PatientJourneyPanel";

type ReportType = "directory" | "complete" | "appointments" | "consultations" | "vitals" | "exams" | "prescriptions" | "hospitalizations" | "maternity" | "invoices";
type ReportGroup = "affiliation" | "category" | "family";
type PatientRow = { id: number; name: string; gender: string; birthDate?: string | null; phone?: string | null; address?: string | null; antecedent?: string | null; category?: string | null; entityName?: string | null; parentId?: number | null; relationships?: PatientRelation[] };
type Props = { language: Language; patients: PatientRow[]; demoMode: boolean; clinicName: string; userName: string; availableSections: string[] };

const reportDefinitions: { id: ReportType; label: string; sections?: Array<keyof PatientDossier["sections"]> }[] = [
  { id: "directory", label: "Répertoire administratif" },
  { id: "complete", label: "Dossier patient complet" },
  { id: "appointments", label: "Rendez-vous", sections: ["appointments"] },
  { id: "consultations", label: "Consultations", sections: ["consultations"] },
  { id: "vitals", label: "Constantes", sections: ["vitals"] },
  { id: "exams", label: "Examens et résultats", sections: ["exams"] },
  { id: "prescriptions", label: "Prescriptions et délivrances", sections: ["prescriptions", "pharmacy"] },
  { id: "hospitalizations", label: "Hospitalisations", sections: ["hospitalizations"] },
  { id: "maternity", label: "Maternité", sections: ["maternity"] },
  { id: "invoices", label: "Factures et paiements", sections: ["invoices"] },
];

function familyRoot(patient: PatientRow, patients: PatientRow[]): number {
  const byId = new Map(patients.map((entry) => [entry.id, entry]));
  const seen = new Set<number>();
  let current = patient;
  while (current.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = byId.get(current.parentId);
    if (!parent) return current.parentId;
    current = parent;
  }
  return current.id;
}

function datedRows(rows: Array<Record<string, unknown>> | undefined, from: string, to: string): Array<Record<string, unknown>> | undefined {
  if (!rows || (!from && !to)) return rows;
  return rows.filter((row) => {
    const date = String(row.date ?? row.admissionDate ?? row.visitDate ?? row.resultDate ?? row.deliveryDate ?? "").slice(0, 10);
    if (!date) return false;
    return (!from || date >= from) && (!to || date <= to);
  });
}

function filterDossier(dossier: PatientDossier, sections: Array<keyof PatientDossier["sections"]> | undefined, from: string, to: string): PatientDossier {
  const next: PatientDossier = { ...dossier, sections: { ...dossier.sections } };
  const keys = sections ?? Object.keys(next.sections) as Array<keyof PatientDossier["sections"]>;
  for (const key of keys) {
    const rows = next.sections[key] as Array<Record<string, unknown>> | undefined;
    const filtered = datedRows(rows, from, to);
    if (filtered) (next.sections as Record<string, unknown>)[key] = filtered;
  }
  return next;
}

function filterUnperformedActs(dossier: PatientDossier): PatientDossier {
  const next: PatientDossier = { ...dossier, sections: { ...dossier.sections } };
  if (next.sections.exams) {
    next.sections.exams = next.sections.exams.filter((row) => row.referralStatus === "result_received" || /réalisé|realise|effectué|effectue|terminé|termine/i.test(String(row.status ?? "")));
  }
  if (next.sections.appointments) {
    next.sections.appointments = next.sections.appointments.filter((row) => String(row.status ?? "").toLowerCase() === "completed");
  }
  if (next.sections.pharmacy) {
    next.sections.pharmacy = next.sections.pharmacy.filter((row) => ["delivered", "substituted"].includes(String(row.status ?? "").toLowerCase()));
  }
  return next;
}

export function ConsultationReportPage({ language, patients, demoMode, clinicName, userName, availableSections }: Props) {
  const [diagnosisStatistics,setDiagnosisStatistics]=useState(false);
  const tr = (source: string) => translate(language, source);
  const [reportType, setReportType] = useState<ReportType>("complete");
  const [groupBy, setGroupBy] = useState<ReportGroup>("category");
  const [affiliation, setAffiliation] = useState("all");
  const [category, setCategory] = useState("all");
  const [family, setFamily] = useState("all");
  const [patientSearch, setPatientSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dossiers, setDossiers] = useState<PatientDossier[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");

  const affiliations = useMemo(() => [...new Set(patients.map((p) => p.entityName || "Privé"))].sort((a, b) => a.localeCompare(b, "fr")), [patients]);
  const categories = useMemo(() => [...new Set(patients.map((p) => p.category?.trim()).filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, "fr")), [patients]);
  const familyGroups = useMemo(() => {
    const roots = new Map<number, string>();
    for (const patient of patients) {
      const root = familyRoot(patient, patients);
      const rootName = patients.find((p) => p.id === root)?.name ?? `Famille #${root}`;
      roots.set(root, rootName);
    }
    return [...roots.entries()].sort((a, b) => a[1].localeCompare(b[1], "fr"));
  }, [patients]);
  const selectedDefinition = reportDefinitions.find((entry) => entry.id === reportType) ?? reportDefinitions[1];
  const permittedReportTypes = reportDefinitions.filter((entry) => entry.id === "directory" || entry.id === "complete" || (entry.sections ?? []).some((section) => availableSections.includes(section)));
  const reportPatients = useMemo(() => patients.filter((patient) =>
    (!patientSearch.trim() || `${patient.id} ${patient.name}`.toLocaleLowerCase(language).includes(patientSearch.trim().toLocaleLowerCase(language)))
    && (affiliation === "all" || (patient.entityName || "Privé") === affiliation)
    && (category === "all" || patient.category === category)
    && (family === "all" || familyRoot(patient, patients) === Number(family)),
  ), [patients, patientSearch, language, affiliation, category, family]);

  async function generateReport() {
    if (!reportPatients.length) { setNotice(tr("Aucun patient ne correspond aux filtres sélectionnés.")); return; }
    setLoading(true); setProgress(0); setNotice(""); setDossiers(null);
    const output: PatientDossier[] = new Array(reportPatients.length);
    let cursor = 0; let complete = 0;
    try {
      if (demoMode) {
        for (let i = 0; i < reportPatients.length; i += 1) {
          const p = reportPatients[i];
          output[i] = { patient: { id: p.id, name: p.name, gender: p.gender, birthDate: p.birthDate ?? null, phone: p.phone ?? null, address: p.address ?? null, antecedent: p.antecedent ?? null, affiliation: p.entityName ?? "Privé" }, sections: {} };
          setProgress(i + 1);
        }
      } else {
        await Promise.all(Array.from({ length: Math.min(4, reportPatients.length) }, async () => {
          while (cursor < reportPatients.length) {
            const index = cursor++;
            output[index] = await getPatientDossier(reportPatients[index].id);
            complete += 1; setProgress(complete);
          }
        }));
      }
      setDossiers(output.map((dossier) => filterUnperformedActs(filterDossier(dossier, selectedDefinition.sections, dateFrom, dateTo))));
    } catch (error) {
      console.error("La préparation du rapport patients a échoué.", error);
      setNotice(tr("Impossible de charger tous les dossiers. Vérifiez les accès et la connexion au serveur."));
    } finally { setLoading(false); }
  }

  const reportRows = (dossier: PatientDossier) => {
    if (reportType === "directory") return [];
    if (selectedDefinition.sections) return selectedDefinition.sections;
    return Object.keys(dossier.sections) as Array<keyof PatientDossier["sections"]>;
  };

  const groupedByAffiliation = useMemo(() => {
    if (!dossiers) return [];
    const byPatient = new Map(reportPatients.map((patient) => [patient.id, patient]));
    const bucket = new Map<string, PatientDossier[]>();
    for (const dossier of dossiers) {
      const key = dossier.patient.affiliation || "Privé";
      const rows = bucket.get(key) ?? []; rows.push(dossier); bucket.set(key, rows);
    }
    return [...bucket.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([name, records]) => {
      const nested = new Map<string, PatientDossier[]>();
      for (const dossier of records) {
        const patient = byPatient.get(dossier.patient.id);
        const key = groupBy === "category" ? patient?.category?.trim() || "Sans catégorie" : groupBy === "family" ? familyGroups.find(([id]) => id === familyRoot(patient ?? { id: dossier.patient.id, name: dossier.patient.name, gender: dossier.patient.gender }, patients))?.[1] ?? `Famille #${patient?.parentId ?? dossier.patient.id}` : name;
        const list = nested.get(key) ?? []; list.push(dossier); nested.set(key, list);
      }
      return { name, groups: [...nested.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([label, items]) => ({ label, items: items.sort((a, b) => a.patient.name.localeCompare(b.patient.name, "fr")) })) };
    });
  }, [dossiers, reportPatients, groupBy, familyGroups, patients]);

  if(diagnosisStatistics)return <section className="consultation-report-page"><button type="button" onClick={()=>setDiagnosisStatistics(false)}>Retour aux rapports patients</button><ClinicalDiagnosisStatistics demoMode={demoMode}/></section>;
  return <section className="consultation-report-page">
    <header className="report-heading"><div><span>{clinicName.toLocaleUpperCase("fr")} · eCLINIC</span><h1>{tr("Consultation Rapport")}</h1><p>{tr("Construisez des états lisibles, filtrés et regroupés selon l’organisation de votre clinique.")}</p></div><div className="report-heading-actions no-print"><span>{patients.length} {tr("patients accessibles")}</span></div></header>
    <button className="primary-button no-print" type="button" onClick={()=>setDiagnosisStatistics(true)}>Statistiques des diagnostics structurés</button>
    <section className="panel report-controls no-print"><div className="report-control-grid">
      <label>{tr("Type de rapport")}<select value={reportType} onChange={(e) => { setReportType(e.target.value as ReportType); setDossiers(null); }}>
        {permittedReportTypes.map((entry) => <option key={entry.id} value={entry.id}>{tr(entry.label)}</option>)}
      </select></label>
      <label>{tr("Patient (IdPat ou NomPat)")}<input type="search" value={patientSearch} onChange={(e) => { setPatientSearch(e.target.value); setDossiers(null); }} placeholder={tr("Saisir l’identifiant ou le nom")} /></label>
      <label>{tr("Affiliation")}<select value={affiliation} onChange={(e) => { setAffiliation(e.target.value); setDossiers(null); }}><option value="all">{tr("Toutes les affiliations")}</option>{affiliations.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label>{tr("Catégorie du patient")}<select value={category} onChange={(e) => { setCategory(e.target.value); setDossiers(null); }}><option value="all">{tr("Toutes les catégories")}</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label>{tr("Regrouper les lignes par")}<select value={groupBy} onChange={(e) => { setGroupBy(e.target.value as ReportGroup); setDossiers(null); }}><option value="affiliation">{tr("Affiliation")}</option><option value="category">{tr("Catégorie")}</option><option value="family">{tr("Parent / famille")}</option></select></label>
      {groupBy === "family" && <label>{tr("Famille")}<select value={family} onChange={(e) => { setFamily(e.target.value); setDossiers(null); }}><option value="all">{tr("Toutes les familles")}</option>{familyGroups.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
      <label>{tr("Du")}<input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setDossiers(null); }} /></label>
      <label>{tr("Au")}<input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setDossiers(null); }} /></label>
    </div><div className="report-action-row"><p>{tr("Un saut de page est inséré entre chaque affiliation.")}</p><button className="primary-button" onClick={() => void generateReport()} disabled={loading || reportPatients.length === 0}>{loading ? `${tr("Préparation")} ${progress}/${reportPatients.length}` : tr("Générer le rapport")}</button></div>{notice && <div className="access-notice" role="status">{notice}</div>}</section>
    {dossiers && <div className="report-preview"><div className="report-preview-toolbar no-print"><div><strong>{tr(selectedDefinition.label)}</strong><span>{dossiers.length} {tr("patient(s)")} · {groupedByAffiliation.length} {tr("affiliation(s)")}</span></div><button className="primary-button" onClick={() => window.print()}>{tr("Imprimer / Enregistrer en PDF")}</button></div><div className="report-paper-heading"><strong>{clinicName}</strong><span>{tr(selectedDefinition.label)}</span><small>{tr("Généré le")} {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date())} · {tr("Par")} {userName}</small></div>
      {groupedByAffiliation.length ? groupedByAffiliation.map((group, index) => <section className={`report-affiliation-group${index ? " report-affiliation-next" : ""}`} key={group.name}><header><span>ÉTABLISSEMENT / AFFILIATION</span><h2>{group.name}</h2><small>{group.groups.reduce((sum, item) => sum + item.items.length, 0)} {tr("patient(s)")}</small></header>{group.groups.map((nested) => <section className="report-subgroup" key={nested.label}>{groupBy !== "affiliation" && <h3>{groupBy === "family" ? `${tr("Famille")} : ` : `${tr("Catégorie")} : `}{nested.label}<small>{nested.items.length}</small></h3>}<div className="report-patient-list">{nested.items.map((dossier) => <PatientReportRecord key={dossier.patient.id} dossier={dossier} language={language} reportSections={reportRows(dossier)} showAntecedent={reportType !== "directory"} />)}</div></section>)}</section>) : <div className="panel">{tr("Aucun patient ne correspond aux filtres sélectionnés.")}</div>}
    </div>}
  </section>;
}
