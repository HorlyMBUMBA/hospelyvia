import { clinicTeamRoles, combineClinicPermissions, type ClinicTeamRoleId } from "../shared/clinic-team-roles.js";
import { ClinicRolePicker } from "./ClinicRolePicker";
import { ClinicDoctorServicesDialog } from "./ClinicDoctorServicesDialog";
import "./clinic-user-roles.css";
import { useEffect, useState } from "react";
import {
  accessActions,
  accessModules,
  emptyAccessPermissions,
  type AccessAction,
  type AccessPermissions,
} from "../shared/permissions.js";
import {
  acceptClinicInvitation,
  AuthApiError,
  deleteClinicUser,
  getAppointmentDoctors,
  getClinicUsers,
  resendClinicUserInvitation,
  saveClinicUser,
  setClinicUserRoles,
  setClinicUserStatus,
  type AppointmentDoctor,
  type AuthSession,
  type ClinicManagedUser,
} from "./authApi";
import { translate, type Language } from "./i18n";

type UserForm = { roleIds:ClinicTeamRoleId[]; name: string; email: string; permissions: AccessPermissions; doctorId: number | null };

function blankForm(): UserForm {
  return { roleIds:[], name: "", email: "", permissions: emptyAccessPermissions(), doctorId: null };
}

export function ClinicUsersPage({ language }: { language: Language }) {
  const tr = (value: string) => translate(language, value);
  const [users, setUsers] = useState<ClinicManagedUser[]>([]);
  const [doctors, setDoctors] = useState<AppointmentDoctor[]>([]);
  const [doctorsLoading, setDoctorsLoading] = useState(true);
  const [doctorLoadError, setDoctorLoadError] = useState(false);
  const [usersLoading, setUsersLoading] = useState(true);
  const [rolesOnly,setRolesOnly]=useState(false);
  const [servicesUser,setServicesUser]=useState<ClinicManagedUser|null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<ClinicManagedUser | null>(null);
  const [form, setForm] = useState<UserForm>(blankForm);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const effectivePermissions=combineClinicPermissions(form.permissions,form.roleIds);

  async function refreshUsers() {
    setUsers(await getClinicUsers());
  }

  useEffect(() => {
    let active = true;
    getClinicUsers()
      .then((records) => {
        if (active) setUsers(records);
      })
      .catch((error: unknown) => {
        console.error("Impossible de charger les utilisateurs de la clinique.", error);
        if (active) setNotice("Impossible de charger les utilisateurs de la clinique.");
      })
      .finally(() => {
        if (active) setUsersLoading(false);
      });
    getAppointmentDoctors()
      .then((records) => {
        if (active) {
          setDoctors(records);
          setDoctorLoadError(false);
        }
      })
      .catch((error: unknown) => {
        console.error("Impossible de charger les médecins pour associer les comptes.", error);
        if (active) setDoctorLoadError(true);
      })
      .finally(() => {
        if (active) setDoctorsLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function retryLoadDoctors() {
    setDoctorsLoading(true);
    setDoctorLoadError(false);
    try {
      setDoctors(await getAppointmentDoctors());
    } catch (error) {
      console.error("Impossible de recharger les médecins pour associer les comptes.", error);
      setDoctorLoadError(true);
    } finally {
      setDoctorsLoading(false);
    }
  }

  function openCreate() {
    setRolesOnly(false);
    setEditingUser(null);
    setForm(blankForm());
    setNotice("");
    setEditorOpen(true);
  }

  function openEdit(user: ClinicManagedUser,onlyRoles=false) {
    setRolesOnly(onlyRoles);
    setEditingUser(user);
    setForm({
      roleIds:[...(user.roleIds??[])],
      name: user.name,
      email: user.email,
      permissions: structuredClone(user.permissions),
      doctorId: user.doctorId,
    });
    setNotice("");
    setEditorOpen(true);
  }

  function togglePermission(moduleId: keyof AccessPermissions, action: AccessAction, checked: boolean) {
    setForm((current) => {
      const currentModule = current.permissions[moduleId];
      const nextModule = { ...currentModule, [action]: checked };
      if (action === "read" && !checked) {
        nextModule.create = false;
        nextModule.update = false;
        nextModule.delete = false;
      } else if (action !== "read" && checked) {
        nextModule.read = true;
      }
      return {
        ...current,
        permissions: { ...current.permissions, [moduleId]: nextModule },
      };
    });
  }

  async function saveUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      if(rolesOnly&&editingUser){await setClinicUserRoles(editingUser.id,form.roleIds);await refreshUsers();setEditorOpen(false);setEditingUser(null);setNotice("Rôles enregistrés. Les autorisations individuelles ont été conservées.");return;}
      const result = await saveClinicUser({
        roleIds:form.roleIds,
        name: form.name.trim(),
        email: form.email.trim(),
        permissions: form.permissions,
        doctorId: form.doctorId,
      }, editingUser?.id);
      await refreshUsers();
      setEditorOpen(false);
      setEditingUser(null);
      const noticeMessage = result.invitationSent
        ? editingUser ? "Enregistrement réussi et invitation renvoyée." : "Invitation envoyée."
        : editingUser ? "Droits d’accès enregistrés." : "Invitation envoyée.";
      setNotice(tr(noticeMessage));
    } catch (error) {
      console.error("L’enregistrement de l’utilisateur clinique a échoué.", error);
      setNotice(errorMessage(error));
      try {
        await refreshUsers();
      } catch (refreshError) {
        console.error("Impossible d’actualiser les utilisateurs après l’échec.", refreshError);
      }
    } finally {
      setBusy(false);
    }
  }

  function errorMessage(error: unknown): string {
    const code = error instanceof AuthApiError ? error.code : "";
    if (code === "invitation_mail_not_configured") return "Configurez SMTP dans le fichier .env pour envoyer les invitations.";
    if (code === "invitation_email_failed") return "Les changements sont enregistrés, mais l’e-mail d’invitation n’a pas pu être envoyé. Vérifiez SMTP et réessayez.";
    if (code === "email_exists") return "Cette adresse e-mail est déjà utilisée.";
    if (code === "doctor_already_linked") return "Ce médecin est déjà associé à un autre compte.";
    if (code === "doctor_not_found") return "Le médecin sélectionné n’existe plus.";
    if (code === "invalid_roles") return "La sélection de rôles est invalide.";
    if (code === "permission_denied") return "Vous n’êtes pas autorisé à gérer les utilisateurs.";
    return "L’opération a échoué. Vérifiez la connexion et réessayez.";
  }

  async function changeStatus(user: ClinicManagedUser) {
    const status = user.status === "active" ? "disabled" : "active";
    setBusy(true);
    setNotice("");
    try {
      await setClinicUserStatus(user.id, status);
      await refreshUsers();
    } catch (error) {
      console.error("Le statut du compte clinique n’a pas pu être modifié.", error);
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function resendInvitation(user: ClinicManagedUser) {
    setBusy(true);
    setNotice("");
    try {
      await resendClinicUserInvitation(user.id);
      setNotice("Une nouvelle invitation a été envoyée.");
    } catch (error) {
      console.error("Le renvoi de l’invitation clinique a échoué.", error);
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeUser(user: ClinicManagedUser) {
    if (!window.confirm(`${tr("Supprimer définitivement le compte de")} ${user.name} ?`)) return;
    setBusy(true);
    setNotice("");
    try {
      await deleteClinicUser(user.id);
      setUsers((current) => current.filter((entry) => entry.id !== user.id));
    } catch (error) {
      console.error("La suppression de l’utilisateur clinique a échoué.", error);
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="clinic-users-page">
      <header className="clinic-users-heading">
        <div>
          <div className="date-label"><span className="date-dot" />{tr("ADMINISTRATION DE LA CLINIQUE")}</div>
          <h1>{tr("Utilisateurs et accès")}</h1>
          <p>{tr("Invitez les membres de l’équipe et attribuez un ou plusieurs rôles, avec des accès personnalisés si nécessaire.")}</p>
        </div>
        <button className="primary-button" onClick={openCreate}>{tr("Inviter un utilisateur")}</button>
      </header>

      {notice && <div className="access-notice" role="status">{tr(notice)}</div>}
      <section className="panel clinic-users-panel">
        <div className="panel-heading"><div><h2>{tr("Comptes de l’équipe")}</h2><p>{users.length} {tr("utilisateur(s)")}</p></div></div>
        {usersLoading ? <p>{tr("Chargement…")}</p> : users.length === 0
          ? <p>{tr("Aucun utilisateur supplémentaire. Invitez un membre de l’équipe pour commencer.")}</p>
          : <div className="clinic-users-list">
              {users.map((user) => (
                <article className="clinic-user-row" key={user.id}>
                  <div className="clinic-user-identity"><strong>{user.name}</strong><span>{user.email}</span></div>
                  <span className={`clinic-user-status clinic-user-${user.status}`}>{tr(user.status === "active" ? "Accepté" : user.status === "invited" ? "Invitation en attente" : "Désactivé")}</span>
                  <span className="clinic-user-doctor">{user.doctorName ? `${user.doctorName} · ${user.doctorSpecialty ?? ""}` : tr("Aucun médecin associé")}</span>
                  <div className="clinic-user-role-badges">{user.roleIds?.length?user.roleIds.map(id=><span key={id}>{tr(clinicTeamRoles.find(role=>role.id===id)?.label??id)}</span>):<span className="custom">{tr("Accès personnalisés")}</span>}</div>
                  <div className="clinic-user-actions">
                    <button className="secondary-button" disabled={busy||user.doctorId===null} title={user.doctorId===null?tr("Associez un médecin via Modifier pour configurer ses services."):undefined} onClick={()=>setServicesUser(user)}>{tr("Services")}</button>
                    {user.status === "invited" && <button className="secondary-button" disabled={busy} onClick={() => void resendInvitation(user)}>{tr("Renvoyer l’invitation")}</button>}
                    {user.status !== "invited" && <button className="secondary-button" disabled={busy} onClick={() => void changeStatus(user)}>{tr(user.status === "active" ? "Désactiver" : "Réactiver")}</button>}
                    <button className="secondary-button" disabled={busy} onClick={()=>openEdit(user,true)}>{tr("Rôles")}</button>
                    <button className="secondary-button" disabled={busy} onClick={() => openEdit(user)}>{tr("Modifier")}</button>
                    <button className="cancel-button" disabled={busy} onClick={() => void removeUser(user)}>{tr("Supprimer")}</button>
                  </div>
                </article>
              ))}
            </div>}
      </section>

      {servicesUser&&<ClinicDoctorServicesDialog user={servicesUser} language={language} onClose={()=>setServicesUser(null)} onSaved={()=>{setServicesUser(null);setNotice("Services de consultation enregistrés. Les droits seront relus à la prochaine requête.");}}/>}
      {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) setEditorOpen(false);
      }}>
        <section className="modal-card clinic-user-modal" role="dialog" aria-modal="true" aria-labelledby="clinic-user-title">
          <div className="modal-heading">
            <div><span className="modal-kicker">{tr("ADMINISTRATION")}</span><h2 id="clinic-user-title">{tr(rolesOnly?"Attribuer des rôles":editingUser ? "Modifier l’utilisateur" : "Inviter un utilisateur")}</h2><p>{tr(rolesOnly?"Les accès personnalisés, le statut du compte et le médecin associé sont conservés.":editingUser?"Modifiez les informations, les rôles et les autorisations de cet utilisateur.":"L’utilisateur recevra un lien sécurisé pour définir son mot de passe.")}</p></div>
            <button className="modal-close" aria-label={tr("Fermer")} onClick={() => setEditorOpen(false)}><span aria-hidden="true">×</span></button>
          </div>
          <form className="patient-form" onSubmit={(event) => void saveUser(event)}>
            {notice && <div className="access-notice" role="alert">{tr(notice)}</div>}
            {!rolesOnly&&<><div className="form-row">
              <label>{tr("Nom complet")}<input autoFocus required maxLength={140} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label>{tr("Adresse e-mail")}<input required type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            </div>
            <label>{tr("Médecin lié au compte")}<select disabled={doctorsLoading || doctorLoadError} value={form.doctorId ?? ""} onChange={(event) => setForm({ ...form, doctorId: event.target.value ? Number(event.target.value) : null })}>
              {doctorsLoading
                ? <option value="">{tr("Chargement des médecins…")}</option>
                : doctorLoadError
                  ? <option value="">{tr("Médecins indisponibles")}</option>
                  : <>
                    <option value="">{tr("Aucun médecin associé")}</option>
                    {form.doctorId !== null && !doctors.some((doctor) => doctor.id === form.doctorId) && editingUser?.doctorId === form.doctorId && <option value={form.doctorId}>{editingUser.doctorName ?? `Médecin #${form.doctorId}`} · {editingUser.doctorSpecialty ?? "—"}</option>}
                    {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name} · {doctor.specialty}</option>)}
                  </>}
            </select>
            {doctorLoadError
              ? <span className="profile-help">{tr("Impossible de charger les médecins. L’association actuelle est conservée; rechargez la liste avant de modifier le compte.")} <button type="button" className="secondary-button" disabled={doctorsLoading} onClick={() => void retryLoadDoctors()}>{tr("Réessayer")}</button></span>
              : <span className="profile-help">{tr("Associez ce compte à son médecin pour afficher uniquement sa file de consultations affectées.")}</span>}</label>
            </>}
            {rolesOnly&&<div className="clinic-role-target"><strong>{editingUser?.name}</strong><span>{editingUser?.email}</span><small>{editingUser?.doctorName??tr("Aucun médecin associé")}</small></div>}
            <ClinicRolePicker language={language} value={form.roleIds} disabled={busy} autoFocus={rolesOnly} onChange={roleIds=>setForm(current=>({...current,roleIds}))}/>
            {form.roleIds.includes("doctor")&&form.doctorId===null&&<p className="clinic-role-warning" role="status">{tr(rolesOnly?"Le rôle Médecin nécessite un médecin associé pour accéder aux consultations affectées. Utilisez Modifier pour lier le compte au médecin.":"Associez un médecin ci-dessus pour accéder aux consultations affectées avec le rôle Médecin.")}</p>}
            <section className="clinic-effective-access"><h3>{tr("Droits cumulés")}</h3><p>{tr("Aperçu des rôles et autorisations individuelles. L’abonnement de la clinique et les restrictions métier continuent de s’appliquer.")}</p><div>{accessModules.filter(module=>effectivePermissions[module.id].read).map(module=><span key={module.id}><strong>{tr(module.label)}</strong><small>{accessActions.filter(action=>effectivePermissions[module.id][action]).map(action=>tr(action==="read"?"Lire":action==="create"?"Créer":action==="update"?"Modifier":"Supprimer")).join(" · ")}</small></span>)}</div>{!accessModules.some(module=>effectivePermissions[module.id].read)&&<p>{tr("Aucun accès sélectionné.")}</p>}</section>
            {!rolesOnly&&<details className="clinic-individual-access" open={form.roleIds.length===0}><summary>{tr("Autorisations individuelles supplémentaires")}</summary><p>{tr("Ces autorisations sont indépendantes des rôles. Décocher une case ici ne retire pas une autorisation accordée par un rôle.")}</p>
            <fieldset className="permission-matrix">
              <legend>{tr("Autorisations individuelles par module")}</legend>
              <div className="permission-row permission-header"><strong>{tr("Module")}</strong>{accessActions.map((action) => <strong key={action}>{tr(action === "read" ? "Lire" : action === "create" ? "Créer" : action === "update" ? "Modifier" : "Supprimer")}</strong>)}</div>
              {accessModules.map((module) => (
                <div className="permission-row" key={module.id}>
                  <span>{tr(module.label)}</span>
                  {accessActions.map((action) => (
                    <label className="permission-checkbox" key={action}>
                      <input
                        type="checkbox"
                        checked={form.permissions[module.id][action]}
                        disabled={module.id === "dashboard" && action !== "read"}
                        onChange={(event) => togglePermission(module.id, action, event.target.checked)}
                        aria-label={`${tr(module.label)} · ${tr(action === "read" ? "Lire" : action === "create" ? "Créer" : action === "update" ? "Modifier" : "Supprimer")}`}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
            <p className="profile-help">{tr("Toute autorisation de création, modification ou suppression implique aussi le droit de lecture.")}</p>
            </details>}
            <div className="modal-actions">
              <button type="button" className="cancel-button" disabled={busy} onClick={() => setEditorOpen(false)}>{tr("Annuler")}</button>
              <button type="submit" className="primary-button" disabled={busy || (!rolesOnly&&(doctorsLoading || doctorLoadError))}>{tr(busy ? "Enregistrement…" : rolesOnly?"Enregistrer les rôles":editingUser ? "Enregistrer" : "Envoyer l’invitation")}</button>
            </div>
          </form>
        </section>
      </div>}
    </section>
  );
}

export function InvitationAcceptancePage({
  language,
  token,
  onAuthenticated,
}: {
  language: Language;
  token: string;
  onAuthenticated: (session: AuthSession) => void;
}) {
  const tr = (value: string) => translate(language, value);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function acceptInvitation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== passwordConfirmation) {
      setNotice("Les mots de passe ne correspondent pas.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      onAuthenticated(await acceptClinicInvitation({ token, password }));
    } catch (error) {
      console.error("L’acceptation de l’invitation eClinic a échoué.", error);
      setNotice(error instanceof AuthApiError && error.code === "invitation_invalid_or_expired"
        ? "Cette invitation est invalide ou a expiré. Demandez à l’administrateur de la renvoyer."
        : error instanceof AuthApiError && error.code === "invalid_input"
          ? "Choisissez un mot de passe d’au moins 12 caractères (72 octets maximum)."
          : "Impossible d’activer ce compte. Vérifiez le serveur et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="invitation-acceptance">
      <section className="modal-card">
        <span className="modal-kicker">{tr("ACCÈS À LA CLINIQUE")}</span>
        <h1>{tr("Activer votre compte eClinic")}</h1>
        <p>{tr("Définissez un mot de passe pour accepter l’invitation de votre clinique.")}</p>
        <form className="patient-form" onSubmit={(event) => void acceptInvitation(event)}>
          {notice && <div className="access-notice" role="alert">{tr(notice)}</div>}
          <label>{tr("Mot de passe")}<input type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>{tr("Confirmer le mot de passe")}<input type="password" autoComplete="new-password" minLength={12} maxLength={72} required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} /></label>
          <button type="submit" className="primary-button" disabled={busy}>{tr(busy ? "Activation…" : "Activer mon compte")}</button>
        </form>
      </section>
    </main>
  );
}
