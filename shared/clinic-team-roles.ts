import { accessActions, accessModules, emptyAccessPermissions, type AccessAction, type AccessModuleId, type AccessPermissions } from "./permissions.js";

const roles=[
  {id:"laboratory_manager",label:"Responsable laboratoire",description:"Configuration, validation et activation des références du laboratoire par méthode, appareil et population.",grants:{dashboard:["read"],examResults:["read","update"]}},
  {id:"reception",label:"Accueil",description:"Patients et rendez-vous : lecture, création et modification.",grants:{dashboard:["read"],patients:["read","create","update"],appointments:["read","create","update"]}},
  {id:"nurse",label:"Infirmier",description:"Prélèvements, surveillance, soins hospitaliers et maternité.",grants:{dashboard:["read"],patients:["read"],records:["read"],vitalsIntake:["read","create"],vitalsMonitoring:["read"],hospitalization:["read","update"],maternity:["read","create","update"]}},
  {id:"doctor",label:"Médecin",description:"Consultations affectées ou des services autorisés, prescriptions et examens recommandés. Un médecin doit être lié au compte.",grants:{dashboard:["read"],appointments:["read"],records:["read"],consultationReport:["read"],consultation:["read","create","update"],prescription:["read","create","update"],examRecommendation:["read","create","update"],examResults:["read"]}},
  {id:"laboratory",label:"Laboratoire",description:"Consultation des examens et enregistrement de leurs résultats.",grants:{dashboard:["read"],examResults:["read","update"]}},
  {id:"pharmacy",label:"Pharmacie",description:"Prescriptions à délivrer, livraisons et substitutions de médicaments.",grants:{dashboard:["read"],pharmacyDelivery:["read","update"]}},
  {id:"warehouse",label:"Magasinier",description:"Catalogue des médicaments, entrées, sorties, retours, transferts et inventaires.",grants:{dashboard:["read"],medicineStock:["read","create","update"]}},
  {id:"depot",label:"Dépôt",description:"Gestion des médicaments et des mouvements pharmacie/dépôt.",grants:{dashboard:["read"],medicineStock:["read","create","update"]}},
  {id:"billing",label:"Facturation / Caisse",description:"Consultation et création des factures, tarifs et enregistrement des règlements.",grants:{dashboard:["read"],invoicePayment:["read","create","update"]}},
] as const;
export const clinicTeamRoles=roles;
export type ClinicTeamRoleId=typeof roles[number]["id"];

export function parseClinicTeamRoleIds(value:unknown):ClinicTeamRoleId[]|null{
  if(!Array.isArray(value)||value.length>roles.length||value.some(id=>typeof id!=="string"||!roles.some(role=>role.id===id)))return null;
  return [...new Set(value)] as ClinicTeamRoleId[];
}
export function rolePermissions(ids:readonly ClinicTeamRoleId[]):AccessPermissions{
  const result=emptyAccessPermissions();
  for(const role of roles){if(!ids.includes(role.id))continue;for(const[module,actions]of Object.entries(role.grants))for(const action of actions){result[module as AccessModuleId][action as AccessAction]=true;result[module as AccessModuleId].read=true;}}
  return result;
}
export function combineClinicPermissions(individual:AccessPermissions,ids:readonly ClinicTeamRoleId[]):AccessPermissions{
  const result=rolePermissions(ids);
  for(const module of accessModules)for(const action of accessActions)result[module.id][action] ||= individual[module.id][action];
  return result;
}
