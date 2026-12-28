export const accessModules = [
  { id: "dashboard", label: "Vue d’ensemble" },
  { id: "patients", label: "Patients" },
  { id: "appointments", label: "Rendez-vous" },
  { id: "records", label: "Dossiers médicaux" },
  { id: "consultationReport", label: "Consultation Rapport" },
  { id: "vitalsIntake", label: "Prélèvement des signes vitaux" },
  { id: "consultation", label: "Consultation" },
  { id: "prescription", label: "Prescription" },
  { id: "examRecommendation", label: "Recommandation d’examens" },
  { id: "examResults", label: "Résultats des examens" },
  { id: "maternity", label: "Maternité" },
  { id: "hospitalization", label: "Hospitalisation" },
  { id: "vitalsMonitoring", label: "Surveillance des signes vitaux" },
  { id: "medicineStock", label: "Médicaments et stock" },
  { id: "pharmacyDelivery", label: "Pharmacie & délivrance" },
  { id: "invoicePayment", label: "Factures & paiements" },
] as const;

export type AccessModuleId = typeof accessModules[number]["id"];
export type AccessAction = "read" | "create" | "update" | "delete";
export type ModuleAccess = Record<AccessAction, boolean>;
export type AccessPermissions = Record<AccessModuleId, ModuleAccess>;

export const accessActions: AccessAction[] = ["read", "create", "update", "delete"];
const accessModuleIds: AccessModuleId[] = accessModules.map((module) => module.id);

export function emptyAccessPermissions(): AccessPermissions {
  return Object.fromEntries(
    accessModuleIds.map((module) => [module, { read: false, create: false, update: false, delete: false }]),
  ) as AccessPermissions;
}

export function fullAccessPermissions(): AccessPermissions {
  return Object.fromEntries(
    accessModuleIds.map((module) => [module, { read: true, create: true, update: true, delete: true }]),
  ) as AccessPermissions;
}

export function parseAccessPermissions(value: unknown): AccessPermissions | null {
  let permissions = value;
  if (typeof permissions === "string") {
    try {
      permissions = JSON.parse(permissions) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) return null;

  const parsed = emptyAccessPermissions();
  for (const module of accessModuleIds) {
    const moduleValue = (permissions as Record<string, unknown>)[module];
    if (moduleValue === undefined) continue;
    if (typeof moduleValue !== "object" || moduleValue === null || Array.isArray(moduleValue)) return null;
    for (const action of accessActions) {
      const actionValue = (moduleValue as Record<string, unknown>)[action];
      if (typeof actionValue !== "boolean") return null;
      parsed[module][action] = actionValue;
    }
    if (!parsed[module].read && (parsed[module].create || parsed[module].update || parsed[module].delete)) return null;
  }
  return parsed;
}

export function hasModuleAccess(
  permissions: AccessPermissions,
  module: AccessModuleId,
  action: AccessAction,
): boolean {
  return permissions[module][action];
}
