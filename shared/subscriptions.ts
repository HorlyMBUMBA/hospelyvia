import { accessModules, emptyAccessPermissions, type AccessModuleId, type AccessPermissions } from "./permissions.js";

export const subscriptionPlans = [
  { id: "trial", label: "Évaluation", description: "Tous les modules pendant 30 jours" },
  { id: "standard", label: "Standard", description: "Patients, rendez-vous, constantes, consultations et facturation" },
  { id: "professional", label: "Professionnel", description: "Standard, examens, hospitalisation, pharmacie et rapports" },
] as const;
export type SubscriptionPlan = typeof subscriptionPlans[number]["id"];
export type SubscriptionStatus = "active" | "suspended";
export type SubscriptionState = "active" | "scheduled" | "expired" | "suspended";
export type ClinicSubscription = {
  plan: SubscriptionPlan;
  startsOn: string;
  endsOn: string;
  status: SubscriptionStatus;
  modules: AccessModuleId[];
  state: SubscriptionState;
  updatedBy: string | null;
  updatedAt: string;
  priceUsd?: string | null;
  billingPeriod?: BillingPeriod;
};
export type SubscriptionInput = Pick<ClinicSubscription, "plan" | "startsOn" | "endsOn" | "status" | "modules"> & { note?: string };
export type SubscriptionEvent = ClinicSubscription & { id: number; note: string | null };

export function planModules(plan: SubscriptionPlan): AccessModuleId[] {
  if (plan === "trial") return accessModules.map(module => module.id);
  if (plan === "professional") return accessModules.filter(module => module.id !== "maternity").map(module => module.id);
  return ["dashboard", "patients", "appointments", "records", "vitalsIntake", "consultation", "prescription", "invoicePayment"];
}
export function isDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1000-01-01" || value > "9999-12-31") return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function addDays(date: string, days: number): string {
  const result = new Date(date + "T00:00:00Z"); result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}
export function subscriptionState(input: Pick<SubscriptionInput, "startsOn" | "endsOn" | "status">, today = new Date().toISOString().slice(0, 10)): SubscriptionState {
  if (input.status === "suspended") return "suspended";
  if (today < input.startsOn) return "scheduled";
  if (today > input.endsOn) return "expired";
  return "active";
}
export function parseSubscriptionInput(value: unknown, allowedModules?: AccessModuleId[]): SubscriptionInput | null {
  if (typeof value !== "object" || value === null) return null;
  const input = value as Record<string, unknown>;
  if (!subscriptionPlans.some(plan => plan.id === input.plan) || !isDateOnly(input.startsOn) || !isDateOnly(input.endsOn) || input.endsOn < input.startsOn || (input.status !== "active" && input.status !== "suspended")) return null;
  const plan = input.plan as SubscriptionPlan;
  const allowed = allowedModules ?? accessModules.map(module => module.id);
  if (!Array.isArray(input.modules) || !input.modules.includes("dashboard") || input.modules.length > allowed.length || new Set(input.modules).size !== input.modules.length || input.modules.some(module => !allowed.includes(module))) return null;
  if (plan === "trial" && (input.endsOn !== addDays(input.startsOn, 29) || (allowedModules !== undefined && input.modules.length !== allowed.length))) return null;
  if (input.note !== undefined && (typeof input.note !== "string" || input.note.length > 500)) return null;
  return { plan, startsOn: input.startsOn, endsOn: input.endsOn, status: input.status, modules: input.modules as AccessModuleId[], note: input.note as string | undefined };
}
export function subscriptionPermissions(permissions: AccessPermissions, subscription: Pick<ClinicSubscription, "modules" | "state"> | null): AccessPermissions {
  const result = emptyAccessPermissions();
  if (subscription?.state !== "active") return result;
  for (const module of subscription.modules) result[module] = { ...permissions[module] };
  // Inventory follows existing pharmacy subscriptions; explicit stock grants are still required.
  if (subscription.modules.includes("pharmacyDelivery")) result.medicineStock = { ...permissions.medicineStock };
  return result;
}

export const billingPeriods = [
  { id: "month", label: "par mois" },
  { id: "year", label: "par an" },
  { id: "subscription", label: "pour la période d’abonnement" },
] as const;
export type BillingPeriod = typeof billingPeriods[number]["id"];
export type SubscriptionPlanConfig = {
  id: SubscriptionPlan;
  modules: AccessModuleId[];
  priceUsd: string | null;
  billingPeriod: BillingPeriod;
  version: number;
  updatedBy: string | null;
  updatedAt: string;
};
export type PlanConfigInput = Pick<SubscriptionPlanConfig, "modules" | "priceUsd" | "billingPeriod" | "version">;
export function parsePlanConfigInput(value: unknown): PlanConfigInput | null {
  if (typeof value !== "object" || value === null) return null;
  const input = value as Record<string, unknown>;
  const ids = accessModules.map(module => module.id);
  if (!Array.isArray(input.modules) || !input.modules.includes("dashboard") || input.modules.length > ids.length || new Set(input.modules).size !== input.modules.length || input.modules.some(module => !ids.includes(module))) return null;
  if (input.priceUsd !== null && (typeof input.priceUsd !== "string" || !/^\d{1,6}(?:\.\d{1,2})?$/.test(input.priceUsd))) return null;
  if (!billingPeriods.some(period => period.id === input.billingPeriod) || !Number.isSafeInteger(input.version) || Number(input.version) < 1) return null;
  return { modules: input.modules as AccessModuleId[], priceUsd: input.priceUsd === null ? null : Number(input.priceUsd).toFixed(2), billingPeriod: input.billingPeriod as BillingPeriod, version: Number(input.version) };
}

export type PublicSubscriptionPlan = Pick<SubscriptionPlanConfig, "id" | "modules" | "priceUsd" | "billingPeriod">;
export type ClinicSubscriptionHistoryItem = Pick<SubscriptionEvent, "id" | "plan" | "startsOn" | "endsOn" | "status" | "modules" | "updatedAt">;
export function subscriptionProgress(subscription: Pick<ClinicSubscription, "startsOn" | "endsOn" | "status"> | null, today = new Date().toISOString().slice(0, 10)) {
  if (!subscription) return { totalDays: 0, elapsedDays: 0, daysRemaining: 0, percent: 0, renewalSoon: false, state: "missing" as const };
  const day = (date: string) => Date.parse(date + "T00:00:00Z") / 86_400_000;
  const totalDays = day(subscription.endsOn) - day(subscription.startsOn) + 1;
  const elapsedDays = Math.max(0, Math.min(totalDays, day(today) - day(subscription.startsOn)));
  const daysRemaining = Math.max(0, day(subscription.endsOn) - day(today));
  const state = subscriptionState(subscription, today);
  return { totalDays, elapsedDays, daysRemaining, percent: Math.round(elapsedDays / totalDays * 100), renewalSoon: state === "active" && daysRemaining <= 7, state };
}
export type SubscriptionProgress = ReturnType<typeof subscriptionProgress>;
