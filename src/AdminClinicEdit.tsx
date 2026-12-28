import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { AuthApiError, getManagedClinicProfile, saveManagedClinicProfile, type ClinicProfile } from "./authApi";
import { translate, type Language } from "./i18n";
import "./admin-clinic-create.css";

export function AdminClinicEdit({ clinicId, language, onCancel, onSaved }: { clinicId: number; language: Language; onCancel: () => void; onSaved: (id: number) => Promise<void> }) {
  const tr = (value: string) => translate(language, value);
  const [original, setOriginal] = useState<ClinicProfile | null>(null);
  const [draft, setDraft] = useState<ClinicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [readingLogo, setReadingLogo] = useState(false);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    let active = true;
    getManagedClinicProfile(clinicId).then(profile => { if (active) { setOriginal(profile); setDraft(profile); } })
      .catch(() => { if (active) setNotice(translate(language, "Impossible de charger les informations de la clinique.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [clinicId, language]);
  async function reload() {
    setLoading(true); setNotice("");
    try { const profile = await getManagedClinicProfile(clinicId); setOriginal(profile); setDraft(profile); setConflict(false); }
    catch { setNotice(tr("Impossible de charger les informations de la clinique.")); }
    finally { setLoading(false); }
  }
  function change(field: keyof Omit<ClinicProfile, "id">, value: string | null) { setDraft(current => current ? { ...current, [field]: value } : null); }
  async function readLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setNotice("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1_000_000) { setNotice(tr("Le logo doit être une image PNG, JPEG ou WebP de 1 Mo maximum.")); event.target.value = ""; return; }
    setReadingLogo(true);
    try {
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("logo")); reader.onerror = () => reject(new Error("logo")); reader.readAsDataURL(file); });
      change("logoData", data);
    } catch { setNotice(tr("Impossible de lire cette image. Choisissez un autre fichier.")); }
    finally { setReadingLogo(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!draft || !original) return;
    setBusy(true); setNotice(""); setConflict(false);
    try { const saved = await saveManagedClinicProfile(draft, original); setOriginal(saved); setDraft(saved); await onSaved(saved.id); }
    catch (error) {
      const changed = error instanceof AuthApiError && error.code === "clinic_profile_changed";
      setConflict(changed);
      setNotice(tr(changed ? "Cette clinique a été modifiée ailleurs. Rechargez les informations avant de réessayer." : error instanceof AuthApiError && error.code === "invalid_input" ? "Vérifiez le nom, la longueur des champs et le format du logo." : "Impossible d’enregistrer les informations. Réessayez."));
    } finally { setBusy(false); }
  }
  return <section className="clinic-edit-panel" aria-label={tr("Modifier les informations de la clinique")}>
    <div className="clinic-edit-heading"><div><h3>{tr("Informations de la clinique")} <small>#{clinicId}</small></h3><p>{tr("Mettez à jour l’identité officielle, les coordonnées et le logo de cet établissement.")}</p></div><button className="sa-secondary" type="button" disabled={busy || readingLogo} onClick={onCancel}>{tr("Fermer")}</button></div>
    {loading ? <p role="status">{tr("Chargement des informations…")}</p> : draft ? <form onSubmit={save} aria-label={tr("Modification de la clinique")}>
      <fieldset disabled={busy || readingLogo}><div className="clinic-create-grid">
        <label className="wide">{tr("Nom de la clinique")} *<input required maxLength={160} value={draft.name} onChange={event => change("name", event.target.value)} /></label>
        <label>{tr("ID NAT")}<input maxLength={80} value={draft.nationalId ?? ""} onChange={event => change("nationalId", event.target.value)} /></label>
        <label>{tr("RCCM")}<input maxLength={80} value={draft.rccm ?? ""} onChange={event => change("rccm", event.target.value)} /></label>
        <label>{tr("Numéro d’impôt")}<input maxLength={80} value={draft.taxNumber ?? ""} onChange={event => change("taxNumber", event.target.value)} /></label>
        <label>{tr("Téléphone de la clinique")}<input type="tel" maxLength={40} value={draft.phone ?? ""} onChange={event => change("phone", event.target.value)} /></label>
        <label className="wide">{tr("Adresse complète")}<textarea rows={3} maxLength={255} value={draft.address ?? ""} onChange={event => change("address", event.target.value)} /></label>
        <label className="wide">{tr("Remplacer le logo")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void readLogo(event)} /><small>{tr("PNG, JPEG ou WebP · 1 Mo maximum")}</small></label>
        {draft.logoData && <div className="clinic-create-logo"><img src={draft.logoData} alt={tr("Logo actuel de la clinique")} /><button type="button" className="sa-text-button" onClick={() => change("logoData", null)}>{tr("Retirer le logo")}</button></div>}
      </div></fieldset>
      {notice && <p className="sa-notice" role="alert">{notice}</p>}
      <div className="clinic-create-actions"><button type="button" className="sa-secondary" disabled={busy || readingLogo} onClick={onCancel}>{tr("Annuler")}</button><span />{conflict && <button type="button" className="sa-secondary" disabled={busy} onClick={() => void reload()}>{tr("Recharger les informations")}</button>}<button type="submit" className="clinic-create-submit" disabled={busy || readingLogo || conflict}>{tr(busy ? "Enregistrement…" : "Enregistrer les modifications")}</button></div>
    </form> : <div><p role="alert">{notice}</p><button className="sa-secondary" onClick={() => void reload()}>{tr("Réessayer")}</button></div>}
  </section>;
}
