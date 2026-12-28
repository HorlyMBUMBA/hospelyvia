import { clinicTeamRoles, type ClinicTeamRoleId } from "../shared/clinic-team-roles.js";
import { translate, type Language } from "./i18n";

export function ClinicRolePicker({language,value,onChange,disabled=false,autoFocus=false}:{language:Language;value:ClinicTeamRoleId[];onChange:(ids:ClinicTeamRoleId[])=>void;disabled?:boolean;autoFocus?:boolean}){
  const tr=(s:string)=>translate(language,s);
  return <fieldset className="clinic-role-picker" disabled={disabled}><legend>{tr("Rôles de l’utilisateur")}</legend><p>{tr("Sélectionnez un ou plusieurs rôles. Leurs autorisations se cumulent avec les accès personnalisés de ce compte.")}</p><div className="clinic-role-options">{clinicTeamRoles.map((role,index)=><label key={role.id} className={`clinic-role-option${value.includes(role.id)?" selected":""}`}><input autoFocus={autoFocus&&index===0} type="checkbox" checked={value.includes(role.id)} onChange={event=>onChange(event.target.checked?[...value,role.id]:value.filter(id=>id!==role.id))}/><span><strong>{tr(role.label)}</strong><small>{tr(role.description)}</small></span></label>)}</div><small className="clinic-role-help">{tr("Retirer un rôle retire uniquement les droits de ce rôle. Les autorisations individuelles restent conservées.")}</small></fieldset>;
}
