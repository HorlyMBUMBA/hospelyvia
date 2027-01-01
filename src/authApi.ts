import {resilientFetch} from './network';
import {parseAssessments,type LabAssessment} from '../shared/lab-result-assessment';
import { parseClinicTeamRoleIds, combineClinicPermissions, type ClinicTeamRoleId } from "../shared/clinic-team-roles.js";
import type { ExamReferral } from "../shared/exam-referrals.js";
import { parseSubscriptionInput, subscriptionState, type ClinicSubscription, type SubscriptionInput, type SubscriptionEvent, parsePlanConfigInput, type SubscriptionPlanConfig, type PlanConfigInput, type SubscriptionPlan, subscriptionProgress, type PublicSubscriptionPlan, type ClinicSubscriptionHistoryItem, type SubscriptionProgress } from "../shared/subscriptions.js";
import { parseAccessPermissions, type AccessPermissions } from "../shared/permissions.js";

export type ClinicProfile = {
  id: number;
  name: string;
  nationalId: string | null;
  rccm: string | null;
  taxNumber: string | null;
  phone: string | null;
  address: string | null;
  logoData: string | null;
};

export type AuthSession = {
  user: {
    id?: number;
    name: string;
    email: string;
    role: "clinic_admin" | "clinic_user";
    roleIds?:ClinicTeamRoleId[];
    permissions: AccessPermissions;
    doctorId: number | null;
  };
  clinic: ClinicProfile;
  subscription?: ClinicSubscription | null;
};

export type RegistrationReceipt = {status:'pending'|'email_confirmation_required';plan:SubscriptionPlan;clinicName:string;adminName:string;email:string;delivery:'sent'|'failed'|'not_configured'|'not_required'};
export type RegistrationResult = AuthSession | RegistrationReceipt;
export function readRegistrationReceipt():RegistrationReceipt|null{
 try{const r=JSON.parse(sessionStorage.getItem('hospelyvia-registration')??'null');return r&&['pending','email_confirmation_required'].includes(r.status)&&['trial','standard','professional'].includes(r.plan)&&typeof r.email==='string'&&typeof r.clinicName==='string'&&typeof r.adminName==='string'?r:null;}catch{return null;}
}

export type SuperAdminClinic = {
  requestedPlan?:SubscriptionPlan|null;
  emailConfirmed?:boolean;
  id: number;
  name: string;
  status: "pending" | "active" | "suspended";
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  adminName: string | null;
  adminEmail: string | null;
  subscription: ClinicSubscription | null;
};

export type ClinicManagedUser = {
 serviceId?:number|null;serviceName?:string|null;
  roleIds:ClinicTeamRoleId[];
  effectivePermissions:AccessPermissions;
  id: number;
  name: string;
  email: string;
  status: "active" | "invited" | "disabled";
  permissions: AccessPermissions;
  doctorId: number | null;
  doctorName: string | null;
  doctorSpecialty: string | null;
  createdAt: string;
};

export type ConsultationQueueItem = {
  appointment: AppointmentRecord;
  canConsult: boolean;
  patient: {
    birthDate: string | null;
    entityName: string;
    antecedent: string | null;
    vitals: VitalsRecord | null;
  };
};

export type VitalsRecord = { id: number; date: string; time: string; appointmentId?: number | null; consultationId?: number | null; temperature: number | null; weight: number | null; height: number | null; pt: number | null; systolic: number | null; diastolic: number | null; pulse: number | null };
export type VitalsIntakeRequest = { id: number; patientId: number; patientName: string; appointmentId: number | null; appointmentDate: string | null; appointmentTime: string | null; createdAt: string };

export type ConsultationPatientSearchResult = {
  id: number;
  name: string;
  birthDate: string | null;
  entityName: string;
  antecedent: string | null;
};

export type PatientConsultationHistory = {
  id: number;
  appointmentId: number;
  date: string;
  time: string;
  doctor: string;
  specialty: string;
  plainte: string;
  examenClinique: string;
  diagnostic: string;
  traitSoins: string;
  hma: string;
  ca: string;
  consultedAt: string;
  authorName: string;
};

export type ConsultationInput = {
  appointmentId: number | null;
  patientId: number;
  vitalsId?: number | null;
  plainte: string;
  examenClinique: string;
  diagnostic: string;
  traitSoins: string;
  hma: string;
  ca: string;
};

export type ConsultationCareProduct = { id: number; name: string; packaging: string | null; price: number };
export type ConsultationCareExam = { id: number; category: string; name: string };
export type ExamResultRecord = ExamReferral & {
  id: number;
  consultationId: number;
  patientId: number;
  patientName: string;
  patientGender: string;
  patientBirthDate: string | null;
  doctorName: string | null;
  category: string | null;
  examName: string;
  date: string;
  time: string;
  status: string;
  result: string | null;
  resultDate: string | null;
  resultTime: string | null;
  referenceValues: string | null;
  assessments: LabAssessment[];
};
export type ConsultationPrescribedItem = {
  orderNumber: string;
  date: string;
  name: string;
  packaging: string | null;
  quantity: number;
  instructions: string | null;
};
export type PharmacyDeliveryRow = {
  lineId: number; orderNumber: string; date: string; patientId: number; patientName: string; patientGender: string; patientBirthDate: string | null; patientAffiliation: string;
  origin: "consultation" | "hospitalization" | "unknown"; originId: number | null;
  prescribedProductId: number; prescribedName: string; packaging: string | null; quantity: number; instructions: string | null;
  unitPrice: number;
  prescribedStock: number;
  status: "pending" | "delivered" | "substituted" | "not_delivered"; deliveredName: string | null; reason: string | null; updatedAt: string | null;
  history: Array<{ id: number; status: "delivered" | "substituted" | "not_delivered"; prescribedName: string; deliveredName: string | null; quantity: number; reason: string | null; stockBefore: number | null; stockAfter: number | null; actor: string | null; date: string }>;
};
export type PharmacyCatalogProduct = { id: number; name: string; packaging: string | null; stock: number };
export type ConsultationRecommendedExam = ExamReferral & {
  id: number;
  category: string | null;
  name: string;
  designation: string | null;
  date: string;
  time: string;
  status: string;
};
export type ConsultationRecordCare = {
  exams: Array<ExamReferral & {
    id: number;
    category: string | null;
    name: string;
    designation: string | null;
    date: string;
    time: string;
    status: string;
    result: string | null;
    resultDate: string | null;
    resultTime: string | null;
    referenceValues: string | null;
  assessments: LabAssessment[];
  }>;
  prescriptions: Array<{
    orderNumber: string;
    date: string;
    name: string;
    packaging: string | null;
    quantity: number;
    instructions: string | null;
  }>;
};

export type ClinicEntity = {
  code: number;
  name: string;
  isDefault: boolean;
};

export type PatientRelation = {
  patientId: number;
  name: string;
  type: "parent" | "child" | "spouse";
};

export type PatientRecord = {
  email?: string|null,
  id: number;
  name: string;
  gender: "Femme" | "Homme" | "Autre" | "Non renseigné";
  birthDate: string | null;
  address: string | null;
  phone: string | null;
  category: string | null;
  birthPlace: string | null;
  entityCode: number;
  entityName: string;
  profession: string | null;
  maritalStatus: string | null;
  antecedent: string | null;
  parentId: number | null;
  hasFingerprint: boolean;
  createdAt: string;
  relationships: PatientRelation[];
};

export type PatientInput = Omit<PatientRecord, "id" | "entityName" | "parentId" | "hasFingerprint" | "createdAt" | "relationships"> & {
  relationships: Omit<PatientRelation, "name">[];
  fingerprintTemplate?: string | null;
  fingerprintConsent: boolean;
};

export type VitalsMonitoringRecord = { id: number; patientId: number; patientName: string; gender: string; birthDate: string | null; date: string; time: string; appointmentId?: number | null; temperature: number | null; weight: number | null; height: number | null; pt: number | null; systolic: number | null; diastolic: number | null; pulse: number | null };
export type MaternityVisit = { id: number; date: string; gestationalWeeks: number | null; weight: number | null; systolic: number | null; diastolic: number | null; fetalHeartRate: number | null; fundalHeight: number | null; complaint: string | null; assessment: string | null; plan: string | null };
export type MaternityEpisode = { id: number; patientId: number; patientName: string; gender: string; birthDate: string | null; doctorId: number | null; lastMenstrualDate: string | null; estimatedDeliveryDate: string | null; gravida: number | null; parity: number | null; status: "ongoing" | "delivered" | "closed"; deliveryDate: string | null; deliveryOutcome: string | null; visits: MaternityVisit[] };
export type MaternityData = { episodes: MaternityEpisode[]; patients: Array<{ id: number; name: string; gender: string; birthDate: string | null }> };
export type InvoiceItem = { examCatalogId?:number|null;examCategory?:string|null; prescriptionNumber?: string | null; description: string; quantity: number; unitPrice: number; lineTotal: number; feeId?: number | null; pricingPending?:boolean;billingCategory?:string;sourceType?: "manual" | "consultation" | "vitals" | "exam" | "hospital_day" | "pharmacy" | "nursing" | "hospital_vitals"; sourceId?: number | null; sourceDate?: string | null };
export type ClinicFee = { examCategory?: string | null; id: number; code: string; label: string; category: "consultation" | "vitals" | "exam" | "hospital_day" | "other"; unitPrice: number; active: boolean };
export type BillableAct = { patientId: number; patientName: string; sourceType: "consultation" | "vitals" | "exam" | "hospital_day"; sourceId: number; date: string; description: string; feeId: number | null; feeLabel: string | null; unitPrice: number; quantity: number };
export type InvoicePayment = { amount: number; method: string; reference: string | null; date: string };
export type InvoicePatient={id:number;name:string;gender?:string;birthDate?:string|null;entityName?:string};
export type ClinicInvoice = { companyShare?:{name:string;covered:number;paid:number;balance:number}|null; currency?:string;autoEpisodeKey?:string|null;careClosedOn?:string|null; id: number; invoiceNumber: string; date: string; patientId: number; patientName: string; status: "unpaid" | "partial" | "paid" | "cancelled"; total: number; paid: number; balance: number; items: InvoiceItem[]; payments: InvoicePayment[] };
export type InvoiceData = { invoices: ClinicInvoice[]; patients: InvoicePatient[] };
export type InvoiceWorkspaceData = InvoiceData & { fees: ClinicFee[]; billableActs: BillableAct[]; examCatalog: ConsultationCareExam[] };
export type PatientDossier = {
  patient: { id: number; name: string; gender: string; birthDate: string | null; phone: string | null; address: string | null; antecedent: string | null; affiliation: string };
  sections: {
    appointments?: Array<Record<string, unknown>>;
    consultations?: Array<Record<string, unknown>>;
    hospitalizations?: Array<Record<string, unknown>>;
    vitals?: VitalsMonitoringRecord[];
    exams?: Array<Record<string, unknown>>;
    prescriptions?: Array<Record<string, unknown>>;
    pharmacy?: Array<Record<string, unknown>>;
    maternity?: Array<Record<string, unknown>>;
    invoices?: Array<Record<string, unknown>>;
  };
};

export type AppointmentStatus = "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";

export type AppointmentDoctor = {
  serviceId?: number;
  id: number;
  name: string;
  specialty: string;
};

export type AppointmentRecord = {
  serviceId?:number;
  id: number;
  date: string;
  time: string;
  patientId: number;
  patientName: string;
  doctorId: number;
  doctor: string;
  specialty: string;
  reason: string;
  status: AppointmentStatus;
  realizedAt: string | null;
  createdAt: string;
  rescheduledFromId: number | null;
};
export type AppointmentPerformance = {
  totals: { total: number; completed: number; pending: number; cancelled: number; noShow: number };
  days: Array<{ date: string; total: number; completed: number; pending: number; cancelled: number; noShow: number }>;
};

export type HospitalizationPatient = { id: number; name: string };
export type HospitalizationDoctor = { id: number; name: string; specialty: string };
export type HospitalizationRoom = { id: number; name: string; capacity: number; occupied: number; free: number };
export type HospitalizationStay = {
  id: number;
  patientId: number;
  patientName: string;
  consultationId: number | null;
  appointmentId: number | null;
  doctorId: number;
  doctorName: string;
  roomId: number;
  roomName: string;
  admissionDate: string;
  admissionTime: string;
  admissionType: string;
  admissionReason: string;
  companionName: string | null;
  companionRelation: string | null;
  dischargeDate: string | null;
  dischargeTime: string | null;
  dischargeReason: string | null;
  observation: string | null;
  dischargeType: "standard" | "transfert_externe";
  destinationFacility: string | null;
  destinationService: string | null;
  transferMedicalReason: string | null;
  transferDocuments: string | null;
  doctorRecommendation: string | null;
};
export type HospitalizationVital = { id: number; date: string; time: string; temperature: number | null; pulse: number | null; respiration: number | null; systolic: number | null; diastolic: number | null; oxygenSaturation: number | null; intervention: string | null; observation: string | null; weight: number | null };
export type HospitalizationTreatment = { id: number; date: string; day: string; time: string; treatment: string };
export type HospitalizationPrescription = { orderNumber: string; date: string; name: string; packaging: string | null; quantity: number; instructions: string | null };
export type HospitalizationTransfer = { id: number; fromRoomName: string; toRoomName: string; fromDoctorName: string | null; toDoctorName: string | null; date: string; time: string; reason: string; observation: string | null; transferredBy: string | null };
export type HospitalizationFollowup = { vitals: HospitalizationVital[]; treatments: HospitalizationTreatment[]; prescriptions: HospitalizationPrescription[]; transfers: HospitalizationTransfer[] };
export type HospitalizationData = {
  active: HospitalizationStay[];
  recent: HospitalizationStay[];
  patients: HospitalizationPatient[];
  doctors: HospitalizationDoctor[];
  rooms: HospitalizationRoom[];
};
export type HospitalizationAdmissionInput = {
  patientId: number;
  consultationId?: number | null;
  doctorId: number;
  roomId: number;
  admissionDate: string;
  admissionTime: string;
  admissionType: string;
  admissionReason: string;
  companionName: string;
  companionRelation: string;
};
export type PatientConsultationOption = { id: number; appointmentId: number | null; date: string; time: string; doctor: string; reason: string };
export type HospitalizationDischargeInput = {
  dischargeDate: string;
  dischargeTime: string;
  dischargeReason: string;
  observation: string;
  dischargeType: "standard" | "transfert_externe";
  destinationFacility?: string;
  destinationService?: string;
  transferMedicalReason?: string;
  transferDocuments?: string;
};

export type NotificationTask = {
  id: string;
  kind: "consultation" | "appointment" | "invitation" | "vitals" | "pharmacy";
  count: number;
  view: "consultation" | "appointments" | "users" | "vitalsIntake" | "pharmacyDelivery";
  time?: string;
  patientName?: string;
  reason?: string;
};

export type AppointmentInput = {
  date: string;
  time: string;
  patientId: number;
  doctorId: number;
  reason: string;
};

export class AuthApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "AuthApiError";
    this.code = code;
  }
}

function parseSubscription(value: unknown): ClinicSubscription | null {
  if (value === null || value === undefined) return null;
  const input = parseSubscriptionInput(value);
  if (!input || typeof value !== "object" || !("updatedAt" in value) || typeof value.updatedAt !== "string" || !("updatedBy" in value) || (value.updatedBy !== null && typeof value.updatedBy !== "string")) throw new AuthApiError("invalid_response");
  return { ...input, state: subscriptionState(input), updatedAt: value.updatedAt, updatedBy: value.updatedBy, priceUsd: "priceUsd" in value && typeof value.priceUsd === "string" ? value.priceUsd : null, billingPeriod: "billingPeriod" in value && (value.billingPeriod === "month" || value.billingPeriod === "year" || value.billingPeriod === "subscription") ? value.billingPeriod : "subscription" };
}

function parseSession(value: unknown): AuthSession {
  if (typeof value !== "object" || value === null || !("user" in value) || !("clinic" in value)) {
    throw new AuthApiError("invalid_response");
  }
  const { user, clinic } = value;
  const permissions = typeof user === "object" && user !== null && "permissions" in user
    ? parseAccessPermissions(user.permissions)
    : null;
  if (
    typeof user !== "object" || user === null ||
    typeof clinic !== "object" || clinic === null ||
    !("name" in user) || typeof user.name !== "string" ||
    !("email" in user) || typeof user.email !== "string" ||
    !("role" in user) || (user.role !== "clinic_admin" && user.role !== "clinic_user") ||
    !permissions ||
    !("doctorId" in user) || (user.doctorId !== null && typeof user.doctorId !== "number") ||
    !("id" in clinic) || typeof clinic.id !== "number" ||
    !("name" in clinic) || typeof clinic.name !== "string" ||
    !("nationalId" in clinic) || (clinic.nationalId !== null && typeof clinic.nationalId !== "string") ||
    !("rccm" in clinic) || (clinic.rccm !== null && typeof clinic.rccm !== "string") ||
    !("taxNumber" in clinic) || (clinic.taxNumber !== null && typeof clinic.taxNumber !== "string") ||
    !("phone" in clinic) || (clinic.phone !== null && typeof clinic.phone !== "string") ||
    !("address" in clinic) || (clinic.address !== null && typeof clinic.address !== "string") ||
    !("logoData" in clinic) || (clinic.logoData !== null && typeof clinic.logoData !== "string")
  ) {
    throw new AuthApiError("invalid_response");
  }
  const id = "id" in user && typeof user.id === "number" ? user.id : undefined;
  return {
    user: { id, name: user.name, email: user.email, role: user.role, roleIds:"roleIds" in user?(parseClinicTeamRoleIds(user.roleIds)??[]):[], permissions, doctorId: user.doctorId },
    subscription: parseSubscription("subscription" in value ? value.subscription : null),
    clinic: {
      id: clinic.id,
      name: clinic.name,
      nationalId: clinic.nationalId,
      rccm: clinic.rccm,
      taxNumber: clinic.taxNumber,
      phone: clinic.phone,
      address: clinic.address,
      logoData: clinic.logoData,
    },
  };
}

async function requestJson(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", body?: object): Promise<unknown> {
  let response: Response;
  try {
    response = await resilientFetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AuthApiError("api_unavailable");
  }
  if (response.status === 401 && path === "/api/auth/me") return null;
  if (response.status === 204 && response.ok) return null;

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new AuthApiError(response.ok ? "invalid_response" : "api_unavailable");
  }
  if (!response.ok) {
    const code = typeof result === "object" && result !== null
      && "error" in result && typeof result.error === "object" && result.error !== null
      && "code" in result.error && typeof result.error.code === "string"
      ? result.error.code
      : "server_error";
    throw new AuthApiError(code);
  }
  return result;
}

async function requestSession(path: string, body?: Record<string, unknown>): Promise<AuthSession | null> {
  const result = await requestJson(path, body ? "POST" : "GET", body);
  if (result === null) return null;
  return parseSession(result);
}

export async function registerClinic(input: {
  plan?:SubscriptionPlan;
  clinicName: string;
  adminName: string;
  email: string;
  password: string;
  setupContactConsent: boolean;
}): Promise<RegistrationResult> {
  const result = await requestJson("/api/auth/register", "POST", input);
  if (typeof result === "object" && result !== null && "status" in result && (result.status === "pending" || result.status === "email_confirmation_required")) {
    return {clinicName:input.clinicName,adminName:input.adminName,email:input.email,plan:input.plan??'trial',status:result.status,delivery:('delivery' in result ? result.delivery : 'not_required') as RegistrationReceipt['delivery']};
  }
  const session = parseSession(result);
  if (!session) throw new AuthApiError("invalid_response");
  return session;
}

export async function confirmClinicRegistration(token:string){
 const result=await requestJson('/api/auth/registration/confirm','POST',{token});
 if(typeof result!=='object'||!result||!('status' in result)||!['confirmed','already_confirmed'].includes(String(result.status)))throw new AuthApiError('invalid_response');
}
export async function resendClinicConfirmation(email:string){await requestJson('/api/auth/registration/resend','POST',{email});}

export async function loginClinic(input: { email: string; password: string }): Promise<AuthSession | { role: "super_admin"; email: string }> {
  const result = await requestJson("/api/auth/login", "POST", input);
  if (typeof result === "object" && result !== null && "role" in result && result.role === "super_admin" && "email" in result && typeof result.email === "string") {
    return { role: "super_admin", email: result.email };
  }
  return parseSession(result);
}

export async function acceptClinicInvitation(input: { token: string; password: string }): Promise<AuthSession> {
  const result = await requestJson("/api/auth/accept-invitation", "POST", input);
  return parseSession(result);
}

export function getCurrentSession(): Promise<AuthSession | null> {
  return requestSession("/api/auth/me");
}

export async function getClinicUsers(): Promise<ClinicManagedUser[]> {
  const result = await requestJson("/api/clinic/users", "GET");
  if (typeof result !== "object" || result === null || !("users" in result) || !Array.isArray(result.users)) {
    throw new AuthApiError("invalid_response");
  }
  return result.users.map(parseClinicManagedUser);
}

export async function setClinicUserRoles(id:number,roleIds:ClinicTeamRoleId[]):Promise<void>{await requestJson(`/api/clinic/users/${id}/roles`,"PUT",{roleIds});}

export async function saveClinicUser(input: {
  serviceId?:number|null;
  roleIds?:ClinicTeamRoleId[];
  name: string;
  email: string;
  permissions: AccessPermissions;
  doctorId: number | null;
}, id?: number): Promise<{ status: ClinicManagedUser["status"]; invitationSent: boolean }> {
  const result = await requestJson(
    id === undefined ? "/api/clinic/users" : `/api/clinic/users/${id}`,
    id === undefined ? "POST" : "PUT",
    input,
  );
  if (
    typeof result !== "object" || result === null ||
    !("user" in result) || typeof result.user !== "object" || result.user === null ||
    !("status" in result.user) ||
    (result.user.status !== "active" && result.user.status !== "invited" && result.user.status !== "disabled") ||
    !("invitationSent" in result) || typeof result.invitationSent !== "boolean"
  ) throw new AuthApiError("invalid_response");
  return { status: result.user.status, invitationSent: result.invitationSent };
}

export async function setClinicUserStatus(id: number, status: "active" | "disabled"): Promise<void> {
  await requestJson(`/api/clinic/users/${id}/status`, "PATCH", { status });
}

export async function resendClinicUserInvitation(id: number): Promise<void> {
  await requestJson(`/api/clinic/users/${id}/invitation`, "POST", {});
}

export async function deleteClinicUser(id: number): Promise<void> {
  await requestJson(`/api/clinic/users/${id}`, "DELETE");
}

export async function updateClinicProfile(input: Omit<ClinicProfile, "id" | "name">): Promise<ClinicProfile> {
  const result = await requestJson("/api/clinic/profile", "PUT", input);
  if (typeof result !== "object" || result === null || !("clinic" in result)) {
    throw new AuthApiError("invalid_response");
  }
  const clinic = result.clinic;
  if (
    typeof clinic !== "object" || clinic === null ||
    !("id" in clinic) || typeof clinic.id !== "number" ||
    !("name" in clinic) || typeof clinic.name !== "string" ||
    !("nationalId" in clinic) || (clinic.nationalId !== null && typeof clinic.nationalId !== "string") ||
    !("rccm" in clinic) || (clinic.rccm !== null && typeof clinic.rccm !== "string") ||
    !("taxNumber" in clinic) || (clinic.taxNumber !== null && typeof clinic.taxNumber !== "string") ||
    !("phone" in clinic) || (clinic.phone !== null && typeof clinic.phone !== "string") ||
    !("address" in clinic) || (clinic.address !== null && typeof clinic.address !== "string") ||
    !("logoData" in clinic) || (clinic.logoData !== null && typeof clinic.logoData !== "string")
  ) {
    throw new AuthApiError("invalid_response");
  }
  return {
    id: clinic.id,
    name: clinic.name,
    nationalId: clinic.nationalId,
    rccm: clinic.rccm,
    taxNumber: clinic.taxNumber,
    phone: clinic.phone,
    address: clinic.address,
    logoData: clinic.logoData,
  };
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value > 0);
}

function isPatientRelationType(value: unknown): value is PatientRelation["type"] {
  return value === "parent" || value === "child" || value === "spouse";
}

export async function getClinicEntities(): Promise<ClinicEntity[]> {
  const result = await requestJson("/api/entites", "GET");
  if (typeof result !== "object" || result === null || !("entites" in result) || !Array.isArray(result.entites)) {
    throw new AuthApiError("invalid_response");
  }
  return result.entites.map((entity: unknown) => {
    if (
      typeof entity !== "object" || entity === null ||
      !("code" in entity) || typeof entity.code !== "number" ||
      !("name" in entity) || typeof entity.name !== "string" ||
      !("isDefault" in entity) || typeof entity.isDefault !== "boolean"
    ) throw new AuthApiError("invalid_response");
    return { code: entity.code, name: entity.name, isDefault: entity.isDefault };
  });
}

export async function createClinicEntity(name: string): Promise<ClinicEntity> {
  const result = await requestJson("/api/entites", "POST", { name });
  if (
    typeof result !== "object" || result === null ||
    !("code" in result) || typeof result.code !== "number" ||
    !("name" in result) || typeof result.name !== "string" ||
    !("isDefault" in result) || typeof result.isDefault !== "boolean"
  ) throw new AuthApiError("invalid_response");
  return { code: result.code, name: result.name, isDefault: result.isDefault };
}

export async function updateClinicEntity(code: number, name: string): Promise<ClinicEntity> {
  const result = await requestJson(`/api/entites/${code}`, "PUT", { name });
  if (
    typeof result !== "object" || result === null ||
    !("code" in result) || typeof result.code !== "number" ||
    !("name" in result) || typeof result.name !== "string" ||
    !("isDefault" in result) || typeof result.isDefault !== "boolean"
  ) throw new AuthApiError("invalid_response");
  return { code: result.code, name: result.name, isDefault: result.isDefault };
}

export async function deleteClinicEntity(code: number): Promise<void> {
  await requestJson(`/api/entites/${code}`, "DELETE");
}

export type ClinicSettingKind="entities"|"rooms"|"specialties";
export type ClinicSetting={id:number;name:string;usageCount:number;shared:boolean;isDefault:boolean;capacity?:number;occupied?:number;kind?:"specialty"|"service"};
export async function getClinicSettings(kind:ClinicSettingKind):Promise<ClinicSetting[]>{
  const result=await requestJson(`/api/clinic/settings/${kind}`,"GET");
  if(typeof result!=="object"||result===null||!("items" in result)||!Array.isArray(result.items))throw new AuthApiError("invalid_response");
  return result.items as ClinicSetting[];
}
export async function saveClinicSetting(kind:ClinicSettingKind,id:number|null,input:{name:string;capacity?:number;kind?:"specialty"|"service"}):Promise<void>{await requestJson(`/api/clinic/settings/${kind}${id===null?"":`/${id}`}`,id===null?"POST":"PUT",input);}
export async function deleteClinicSetting(kind:ClinicSettingKind,id:number):Promise<void>{await requestJson(`/api/clinic/settings/${kind}/${id}`,"DELETE");}

export async function getPatients(): Promise<PatientRecord[]> {
  return parsePatientList(await requestJson("/api/patients", "GET"));
}

export async function getPatientDossier(patientId: number): Promise<PatientDossier> {
  const result = await requestJson(`/api/patients/${patientId}/dossier`, "GET");
  if (typeof result !== "object" || result === null || !("dossier" in result) || typeof result.dossier !== "object" || result.dossier === null || !("patient" in result.dossier) || typeof result.dossier.patient !== "object" || result.dossier.patient === null || !("sections" in result.dossier) || typeof result.dossier.sections !== "object" || result.dossier.sections === null) throw new AuthApiError("invalid_response");
  return result.dossier as PatientDossier;
}

export async function getVitalsMonitoring(): Promise<VitalsMonitoringRecord[]> {
  const result = await requestJson("/api/vitals/monitoring", "GET");
  if (typeof result !== "object" || result === null || !("vitals" in result) || !Array.isArray(result.vitals)) throw new AuthApiError("invalid_response");
  return result.vitals as VitalsMonitoringRecord[];
}

export async function getMaternityEpisodes(): Promise<MaternityData> {
  const result = await requestJson("/api/maternity", "GET");
  if (typeof result !== "object" || result === null || !("episodes" in result) || !Array.isArray(result.episodes) || !("patients" in result) || !Array.isArray(result.patients)) throw new AuthApiError("invalid_response");
  return result as MaternityData;
}

export async function createMaternityEpisode(input: { patientId: number; lastMenstrualDate: string; estimatedDeliveryDate: string; gravida: string; parity: string }): Promise<void> {
  await requestJson("/api/maternity/episodes", "POST", input);
}

export async function addMaternityVisit(episodeId: number, input: Record<string, string>): Promise<void> {
  await requestJson(`/api/maternity/episodes/${episodeId}/visits`, "POST", input);
}

export async function closeMaternityEpisode(episodeId: number, input: { status: "delivered" | "closed"; deliveryDate: string; deliveryOutcome: string }): Promise<void> {
  await requestJson(`/api/maternity/episodes/${episodeId}/outcome`, "PATCH", input);
}

export async function getInvoices(): Promise<InvoiceWorkspaceData> {
  const result = await requestJson("/api/invoices", "GET");
  if (typeof result !== "object" || result === null || !("invoices" in result) || !Array.isArray(result.invoices) || !("patients" in result) || !Array.isArray(result.patients) || !("fees" in result) || !Array.isArray(result.fees) || !("billableActs" in result) || !Array.isArray(result.billableActs)) throw new AuthApiError("invalid_response");
  return result as InvoiceWorkspaceData;
}

export async function createInvoice(input: { patientId: number; date: string; items: InvoiceItem[] }): Promise<void> {
  await requestJson("/api/invoices", "POST", input);
}

export async function saveClinicFee(input: Omit<ClinicFee, "id">): Promise<void> { await requestJson("/api/invoices/fees", "POST", input); }
export async function updateClinicFee(id:number,input:{label:string;unitPrice:number;active:boolean}):Promise<void>{await requestJson(`/api/invoices/fees/${id}`,"PUT",input);}
export async function deleteClinicFee(id:number):Promise<void>{await requestJson(`/api/invoices/fees/${id}`,"DELETE");}

export async function recordInvoicePayment(invoiceId: number, input: { amount: number; method: string; reference: string }): Promise<void> {
  await requestJson(`/api/invoices/${invoiceId}/payments`, "POST", input);
}

export async function getCompanyBilling() {
  return await requestJson("/api/company-billing", "GET") as {companies:import("../shared/company-billing").BillingCompany[];members:import("../shared/company-billing").CompanyMember[];patients:{id:number;name:string}[]};
}
export async function getCompanyFinancialOverview(month?:string) {
  return await requestJson(`/api/company-billing/overview${month?`?${new URLSearchParams({month})}`:''}`,"GET") as import('../shared/company-billing').CompanyFinancialOverview;
}
export async function saveBillingCompany(company: Omit<import("../shared/company-billing").BillingCompany,"id">, id?:number) {
  return requestJson(`/api/company-billing/companies${id?`/${id}`:""}`,id?"PUT":"POST",company);
}
export async function saveCompanyMember(patientId:number,input:{companyId:number;memberNumber:string;startsOn:string;endsOn:string|null}) {
  return requestJson(`/api/company-billing/members/${patientId}`,"PUT",input);
}
export async function getCompanyStatement(id:number,month:string,currency:string) {
  return await requestJson(`/api/company-billing/companies/${id}/statement?${new URLSearchParams({month,currency})}`,"GET") as import("../shared/company-billing").CompanyStatement;
}
export async function getCompanyInvoiceDetail(companyId:number,invoiceId:number):Promise<ClinicInvoice> {
  const result=await requestJson(`/api/company-billing/companies/${companyId}/invoices/${invoiceId}`,"GET") as {invoice?:ClinicInvoice};
  if(!result.invoice||result.invoice.id!==invoiceId||!Array.isArray(result.invoice.items))throw new AuthApiError('invalid_response');
  return result.invoice;
}
export async function prepareCompanyStatement(id:number,month:string,currency:string) {
  return await requestJson(`/api/company-billing/companies/${id}/prepare`,"POST",{month,currency}) as {prepared:number};
}
export async function receiveCompanyPayment(id:number,input:{amount:number;currency:string;date:string;method:string;reference:string;invoiceIds:number[];requestKey:string}) {
  return await requestJson(`/api/company-billing/companies/${id}/payments`,"POST",input) as {id:number;allocated:number;credit:number};
}
export async function allocateCompanyCredit(id:number,paymentId:number,invoiceIds:number[],requestKey:string) {
  return await requestJson(`/api/company-billing/companies/${id}/payments/${paymentId}/allocate`,"POST",{invoiceIds,requestKey}) as {allocated:number;credit:number};
}
export async function cancelCompanyPayment(id:number,paymentId:number,reason:string,requestKey:string) {
  return requestJson(`/api/company-billing/companies/${id}/payments/${paymentId}/cancel`,"POST",{reason,requestKey});
}

export async function savePatient(input: PatientInput, id?: number): Promise<PatientRecord> {
  const result = await requestJson(id === undefined ? "/api/patients" : `/api/patients/${id}`, id === undefined ? "POST" : "PUT", input);
  if (typeof result !== "object" || result === null || !("patient" in result)) {
    throw new AuthApiError("invalid_response");
  }
  return parsePatientRecord(result.patient);
}

export async function getAppointments(date?: string, toDate?: string): Promise<AppointmentRecord[]> {
  const query = date && toDate
    ? `?from=${encodeURIComponent(date)}&to=${encodeURIComponent(toDate)}`
    : date ? `?date=${encodeURIComponent(date)}` : "";
  const result = await requestJson(`/api/rendezvous${query}`, "GET");
  if (typeof result !== "object" || result === null || !("appointments" in result) || !Array.isArray(result.appointments)) {
    throw new AuthApiError("invalid_response");
  }
  return result.appointments.map(parseAppointmentRecord);
}

export async function getAppointmentPerformance(from: string, to: string): Promise<AppointmentPerformance> {
  const result = await requestJson(`/api/rendezvous/performance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, "GET");
  if (typeof result !== "object" || result === null || !("totals" in result) || !("days" in result) || !Array.isArray(result.days)) throw new AuthApiError("invalid_response");
  const totals = result.totals;
  if (typeof totals !== "object" || totals === null) throw new AuthApiError("invalid_response");
  const parseCounts = (value: Record<string, unknown>) => ({ total: Number(value.total), completed: Number(value.completed), pending: Number(value.pending), cancelled: Number(value.cancelled), noShow: Number(value.noShow) });
  if (!["total", "completed", "pending", "cancelled", "noShow"].every((key) => Number.isFinite(Number((totals as Record<string, unknown>)[key])))) throw new AuthApiError("invalid_response");
  return { totals: parseCounts(totals as Record<string, unknown>), days: result.days.map((day: unknown) => {
    if (typeof day !== "object" || day === null || !("date" in day) || typeof day.date !== "string") throw new AuthApiError("invalid_response");
    return { date: day.date, ...parseCounts(day as Record<string, unknown>) };
  }) };
}

export async function getNotificationTasks(): Promise<NotificationTask[]> {
  const result = await requestJson("/api/notifications/tasks", "GET");
  if (typeof result !== "object" || result === null || !("tasks" in result) || !Array.isArray(result.tasks)) {
    throw new AuthApiError("invalid_response");
  }
  return result.tasks.map((value: unknown) => {
    if (
      typeof value !== "object" || value === null ||
      !("id" in value) || typeof value.id !== "string" ||
      ! ("kind" in value) || (value.kind !== "consultation" && value.kind !== "appointment" && value.kind !== "invitation" && value.kind !== "vitals" && value.kind !== "pharmacy") ||
      !("count" in value) || typeof value.count !== "number" || !Number.isSafeInteger(value.count) || value.count < 1 ||
      ! ("view" in value) || (value.view !== "consultation" && value.view !== "appointments" && value.view !== "users" && value.view !== "vitalsIntake" && value.view !== "pharmacyDelivery") ||
      ("time" in value && typeof value.time !== "string") ||
      ("patientName" in value && typeof value.patientName !== "string") ||
      ("reason" in value && typeof value.reason !== "string")
    ) throw new AuthApiError("invalid_response");
    return {
      id: value.id,
      kind: value.kind,
      count: value.count,
      view: value.view,
      ...("time" in value && typeof value.time === "string" ? { time: value.time } : {}),
      ...("patientName" in value && typeof value.patientName === "string" ? { patientName: value.patientName } : {}),
      ...("reason" in value && typeof value.reason === "string" ? { reason: value.reason } : {}),
    };
  });
}

export async function getAppointmentDoctors(): Promise<AppointmentDoctor[]> {
  const result = await requestJson("/api/medecins", "GET");
  if (typeof result !== "object" || result === null || !("doctors" in result) || !Array.isArray(result.doctors)) {
    throw new AuthApiError("invalid_response");
  }
  return result.doctors.map(parseAppointmentDoctor);
}

export async function saveAppointment(input: AppointmentInput, id?: number): Promise<AppointmentRecord> {
  const result = await requestJson(
    id === undefined ? "/api/rendezvous" : `/api/rendezvous/${id}`,
    id === undefined ? "POST" : "PUT",
    input,
  );
  if (typeof result !== "object" || result === null || !("appointment" in result)) {
    throw new AuthApiError("invalid_response");
  }
  return parseAppointmentRecord(result.appointment);
}

export async function rescheduleAppointment(id: number, input: AppointmentInput): Promise<AppointmentRecord> {
  const result = await requestJson(`/api/rendezvous/${id}/reschedule`, "POST", input);
  if (typeof result !== "object" || result === null || !("appointment" in result)) throw new AuthApiError("invalid_response");
  return parseAppointmentRecord(result.appointment);
}

export async function updateAppointmentStatus(id: number, status: AppointmentStatus): Promise<void> {
  await requestJson(`/api/rendezvous/${id}/status`, "PATCH", { status });
}

function parseHospitalizationStay(value: unknown): HospitalizationStay {
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("patientId" in value) || typeof value.patientId !== "number" ||
    !("patientName" in value) || typeof value.patientName !== "string" ||
    !("consultationId" in value) || !nullableNumber(value.consultationId) ||
    !("appointmentId" in value) || !nullableNumber(value.appointmentId) ||
    !("doctorId" in value) || typeof value.doctorId !== "number" ||
    !("doctorName" in value) || typeof value.doctorName !== "string" ||
    !("roomId" in value) || typeof value.roomId !== "number" ||
    !("roomName" in value) || typeof value.roomName !== "string" ||
    !("admissionDate" in value) || typeof value.admissionDate !== "string" ||
    !("admissionTime" in value) || typeof value.admissionTime !== "string" ||
    !("admissionType" in value) || typeof value.admissionType !== "string" ||
    !("admissionReason" in value) || typeof value.admissionReason !== "string" ||
    !("companionName" in value) || !nullableString(value.companionName) ||
    !("companionRelation" in value) || !nullableString(value.companionRelation) ||
    !("dischargeDate" in value) || !nullableString(value.dischargeDate) ||
    !("dischargeTime" in value) || !nullableString(value.dischargeTime) ||
    !("dischargeReason" in value) || !nullableString(value.dischargeReason) ||
    !("observation" in value) || !nullableString(value.observation) ||
    !("dischargeType" in value) || (value.dischargeType !== "standard" && value.dischargeType !== "transfert_externe") ||
    !("destinationFacility" in value) || !nullableString(value.destinationFacility) ||
    !("destinationService" in value) || !nullableString(value.destinationService) ||
    !("transferMedicalReason" in value) || !nullableString(value.transferMedicalReason) ||
    !("transferDocuments" in value) || !nullableString(value.transferDocuments) ||
    !("doctorRecommendation" in value) || !nullableString(value.doctorRecommendation)
  ) throw new AuthApiError("invalid_response");
  return {
    id: value.id, patientId: value.patientId, patientName: value.patientName,
    consultationId: value.consultationId, appointmentId: value.appointmentId,
    doctorId: value.doctorId, doctorName: value.doctorName, roomId: value.roomId,
    roomName: value.roomName, admissionDate: value.admissionDate, admissionTime: value.admissionTime,
    admissionType: value.admissionType, admissionReason: value.admissionReason,
    companionName: value.companionName, companionRelation: value.companionRelation,
    dischargeDate: value.dischargeDate, dischargeTime: value.dischargeTime,
    dischargeReason: value.dischargeReason, observation: value.observation,
    dischargeType: value.dischargeType, destinationFacility: value.destinationFacility,
    destinationService: value.destinationService, transferMedicalReason: value.transferMedicalReason,
    transferDocuments: value.transferDocuments,
    doctorRecommendation: value.doctorRecommendation,
  };
}

export async function getHospitalizations(from?: string, to?: string): Promise<HospitalizationData> {
  const query = from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : "";
  const result = await requestJson(`/api/hospitalisations${query}`, "GET");
  if (typeof result !== "object" || result === null || !("active" in result) || !Array.isArray(result.active) || !("recent" in result) || !Array.isArray(result.recent) || !("patients" in result) || !Array.isArray(result.patients) || !("doctors" in result) || !Array.isArray(result.doctors) || !("rooms" in result) || !Array.isArray(result.rooms)) throw new AuthApiError("invalid_response");
  const patients = result.patients.map((value): HospitalizationPatient => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("name" in value) || typeof value.name !== "string") throw new AuthApiError("invalid_response");
    return { id: value.id, name: value.name };
  });
  const doctors = result.doctors.map((value): HospitalizationDoctor => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("name" in value) || typeof value.name !== "string" || !("specialty" in value) || typeof value.specialty !== "string") throw new AuthApiError("invalid_response");
    return { id: value.id, name: value.name, specialty: value.specialty, ...("serviceId" in value && Number.isSafeInteger(value.serviceId) && Number(value.serviceId)>0 ? {serviceId:Number(value.serviceId)} : {}) };
  });
  const rooms = result.rooms.map((value): HospitalizationRoom => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("name" in value) || typeof value.name !== "string" || !("capacity" in value) || typeof value.capacity !== "number" || !("occupied" in value) || typeof value.occupied !== "number" || !("free" in value) || typeof value.free !== "number") throw new AuthApiError("invalid_response");
    return { id: value.id, name: value.name, capacity: value.capacity, occupied: value.occupied, free: value.free };
  });
  return { active: result.active.map(parseHospitalizationStay), recent: result.recent.map(parseHospitalizationStay), patients, doctors, rooms };
}

export async function getHospitalizationFollowup(id: number): Promise<HospitalizationFollowup> {
  const result = await requestJson(`/api/hospitalisations/${id}/followup`, "GET");
  if (typeof result !== "object" || result === null || !("vitals" in result) || !Array.isArray(result.vitals) || !("treatments" in result) || !Array.isArray(result.treatments) || !("prescriptions" in result) || !Array.isArray(result.prescriptions) || !("transfers" in result) || !Array.isArray(result.transfers)) throw new AuthApiError("invalid_response");
  return result as HospitalizationFollowup;
}

export async function getHospitalizationProductCatalog(): Promise<ConsultationCareProduct[]> {
  const result = await requestJson("/api/hospitalisations/care-catalog", "GET");
  if (typeof result !== "object" || result === null || !("products" in result) || !Array.isArray(result.products)) throw new AuthApiError("invalid_response");
  return result.products as ConsultationCareProduct[];
}

export async function saveHospitalizationVital(id: number, input: { date: string; time: string; temperature: number | null; pulse: number | null; respiration: number | null; systolic: number | null; diastolic: number | null; oxygenSaturation: number | null; intervention: string; observation: string; weight: number | null }): Promise<void> {
  await requestJson(`/api/hospitalisations/${id}/vitals`, "POST", input);
}

export async function saveHospitalizationTreatment(id: number, input: { date: string; day: string; time: string; treatment: string }): Promise<void> {
  await requestJson(`/api/hospitalisations/${id}/treatments`, "POST", input);
}

export async function saveHospitalizationPrescription(id: number, items: Array<{ productId: number; quantity: number; instructions: string }>): Promise<void> {
  await requestJson(`/api/hospitalisations/${id}/prescriptions`, "POST", { items });
}

export async function transferHospitalization(id: number, input: { roomId: number; doctorId: number; date: string; time: string; reason: string; observation: string }): Promise<void> {
  await requestJson(`/api/hospitalisations/${id}/transfers`, "POST", input);
}

export async function getHospitalizationCount(): Promise<number> {
  const result = await requestJson("/api/hospitalisations/count", "GET");
  if (typeof result !== "object" || result === null || !("count" in result) || typeof result.count !== "number" || result.count < 0) throw new AuthApiError("invalid_response");
  return result.count;
}

export async function createHospitalization(input: HospitalizationAdmissionInput): Promise<number> {
  const result = await requestJson("/api/hospitalisations", "POST", input);
  if (typeof result !== "object" || result === null || !("id" in result) || typeof result.id !== "number") throw new AuthApiError("invalid_response");
  return result.id;
}

export async function getPatientConsultationOptions(patientId: number): Promise<PatientConsultationOption[]> {
  const result = await requestJson(`/api/patients/${patientId}/consultation-options`, "GET");
  if (typeof result !== "object" || result === null || !("consultations" in result) || !Array.isArray(result.consultations)) throw new AuthApiError("invalid_response");
  return result.consultations.map((value): PatientConsultationOption => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("appointmentId" in value) || !nullableNumber(value.appointmentId) || !("date" in value) || typeof value.date !== "string" || !("time" in value) || typeof value.time !== "string" || !("doctor" in value) || typeof value.doctor !== "string" || !("reason" in value) || typeof value.reason !== "string") throw new AuthApiError("invalid_response");
    return { id: value.id, appointmentId: value.appointmentId, date: value.date, time: value.time, doctor: value.doctor, reason: value.reason };
  });
}

export async function dischargeHospitalization(id: number, input: HospitalizationDischargeInput): Promise<void> {
  await requestJson(`/api/hospitalisations/${id}/discharge`, "PATCH", input);
}

export async function createHospitalizationRoom(input: { name: string; capacity: number }): Promise<void> {
  await requestJson("/api/hospitalisations/rooms", "POST", input);
}

export async function getConsultationQueue(
  date: string,
  status: "waiting" | "all" | "completed" = "waiting",
  period: "date" | "past" | "range" | "all" = "date",
  from?: string,
  to?: string,
  serviceId?:number,
): Promise<ConsultationQueueItem[]> {
  const rangeQuery = from && to ? `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : "";
  const result = await requestJson(`/api/consultations/queue?date=${encodeURIComponent(date)}&status=${status}&period=${period}${rangeQuery}${serviceId===undefined?"":`&serviceId=${serviceId}`}`, "GET");
  if (typeof result !== "object" || result === null || !("appointments" in result) || !Array.isArray(result.appointments)) {
    throw new AuthApiError("invalid_response");
  }
  return result.appointments.map((value): ConsultationQueueItem => {
    if (
      typeof value !== "object" || value === null ||
      !("appointment" in value) ||
      !("canConsult" in value) || typeof value.canConsult !== "boolean" ||
      typeof value.patient !== "object" || value.patient === null ||
      !("birthDate" in value.patient) || !nullableString(value.patient.birthDate) ||
      !("entityName" in value.patient) || typeof value.patient.entityName !== "string" ||
      !("antecedent" in value.patient) || !nullableString(value.patient.antecedent) ||
      !("vitals" in value.patient)
    ) throw new AuthApiError("invalid_response");
    return {
      appointment: parseAppointmentRecord(value.appointment),
      canConsult: value.canConsult,
      patient: {
        birthDate: value.patient.birthDate,
        entityName: value.patient.entityName,
        antecedent: value.patient.antecedent,
        vitals: value.patient.vitals && typeof value.patient.vitals === "object" ? value.patient.vitals as VitalsRecord : null,
      },
    };
  });
}

export async function requestVitalsIntake(patientId: number, appointmentId: number | null = null): Promise<void> {
  await requestJson("/api/vitals/intake-requests", "POST", { patientId, appointmentId });
}

export async function getVitalsIntakeQueue(): Promise<VitalsIntakeRequest[]> {
  const result = await requestJson("/api/vitals/intake-requests", "GET");
  if (typeof result !== "object" || result === null || !("requests" in result) || !Array.isArray(result.requests)) throw new AuthApiError("invalid_response");
  return result.requests as VitalsIntakeRequest[];
}

export async function recordVitalsIntake(requestId: number, values: Record<string, string>): Promise<void> {
  await requestJson(`/api/vitals/intake-requests/${requestId}/record`, "POST", values);
}

export async function recordPatientVitals(patientId: number, values: Record<string, string>, appointmentId: number | null = null): Promise<void> {
  await requestJson(`/api/patients/${patientId}/vitals`, "POST", { ...values, appointmentId });
}

export async function getPatientVitals(patientId: number, context?: {appointmentId: number|null}): Promise<VitalsRecord | null> {
  const result = await requestJson(`/api/patients/${patientId}/vitals${context ? "?context=current"+(context.appointmentId!=null?"&appointmentId="+context.appointmentId:"") : ""}`, "GET");
  if (typeof result !== "object" || result === null || !("vitals" in result)) throw new AuthApiError("invalid_response");
  return result.vitals as VitalsRecord | null;
}

export async function getPatientVitalsHistory(patientId: number): Promise<VitalsRecord[]> {
  const result = await requestJson(`/api/patients/${patientId}/vitals/history`, "GET");
  if (typeof result !== "object" || result === null || !("vitals" in result) || !Array.isArray(result.vitals)) throw new AuthApiError("invalid_response");
  return result.vitals as VitalsRecord[];
}

export async function getConsultationRecordCare(consultationId: number): Promise<ConsultationRecordCare> {
  const result = await requestJson(`/api/consultations/${consultationId}/record-care`, "GET");
  if (typeof result !== "object" || result === null || !("exams" in result) || !Array.isArray(result.exams) || !("prescriptions" in result) || !Array.isArray(result.prescriptions)) throw new AuthApiError("invalid_response");
  const exams = result.exams.map((value): ConsultationRecordCare["exams"][number] => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("category" in value) || !nullableString(value.category) || !("name" in value) || typeof value.name !== "string" || !("designation" in value) || !nullableString(value.designation) || !("date" in value) || typeof value.date !== "string" || !("time" in value) || typeof value.time !== "string" || !("status" in value) || typeof value.status !== "string" || !("result" in value) || !nullableString(value.result) || !("resultDate" in value) || !nullableString(value.resultDate) || !("resultTime" in value) || !nullableString(value.resultTime) || !("referenceValues" in value) || !nullableString(value.referenceValues)) throw new AuthApiError("invalid_response");
    return { ...parseExamReferral(value), id: value.id, category: value.category, name: value.name, designation: value.designation, date: value.date, time: value.time, status: value.status, result: value.result, resultDate: value.resultDate, resultTime: value.resultTime, assessments: parseAssessments("assessments" in value?value.assessments:undefined), referenceValues: value.referenceValues };
  });
  const prescriptions = result.prescriptions.map((value): ConsultationRecordCare["prescriptions"][number] => {
    if (typeof value !== "object" || value === null || !("orderNumber" in value) || typeof value.orderNumber !== "string" || !("date" in value) || typeof value.date !== "string" || !("name" in value) || typeof value.name !== "string" || !("packaging" in value) || !nullableString(value.packaging) || !("quantity" in value) || typeof value.quantity !== "number" || !("instructions" in value) || !nullableString(value.instructions)) throw new AuthApiError("invalid_response");
    return { orderNumber: value.orderNumber, date: value.date, name: value.name, packaging: value.packaging, quantity: value.quantity, instructions: value.instructions };
  });
  return { exams, prescriptions };
}

export async function getExamResults(from?: string, to?: string): Promise<ExamResultRecord[]> {
  const query = from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : "";
  const response = await requestJson(`/api/exam-results${query}`, "GET");
  if (typeof response !== "object" || response === null || !("results" in response) || !Array.isArray(response.results)) throw new AuthApiError("invalid_response");
  return response.results.map((value): ExamResultRecord => {
    if (typeof value !== "object" || value === null ||
      !("id" in value) || typeof value.id !== "number" ||
      !("consultationId" in value) || typeof value.consultationId !== "number" ||
      !("patientId" in value) || typeof value.patientId !== "number" ||
      !("patientName" in value) || typeof value.patientName !== "string" ||
      !("patientGender" in value) || typeof value.patientGender !== "string" ||
      !("patientBirthDate" in value) || !nullableString(value.patientBirthDate) ||
      !("doctorName" in value) || !nullableString(value.doctorName) ||
      !("category" in value) || !nullableString(value.category) ||
      !("examName" in value) || typeof value.examName !== "string" ||
      !("date" in value) || typeof value.date !== "string" ||
      !("time" in value) || typeof value.time !== "string" ||
      !("status" in value) || typeof value.status !== "string" ||
      !("result" in value) || !nullableString(value.result) ||
      !("resultDate" in value) || !nullableString(value.resultDate) ||
      !("resultTime" in value) || !nullableString(value.resultTime) ||
      !("referenceValues" in value) || !nullableString(value.referenceValues)) throw new AuthApiError("invalid_response");
    return {
      ...parseExamReferral(value), id: value.id, consultationId: value.consultationId, patientId: value.patientId, patientName: value.patientName, patientGender: value.patientGender,
      patientBirthDate: value.patientBirthDate, doctorName: value.doctorName, category: value.category,
      examName: value.examName, date: value.date, time: value.time, status: value.status, result: value.result,
      resultDate: value.resultDate, resultTime: value.resultTime, assessments: parseAssessments("assessments" in value?value.assessments:undefined), referenceValues: value.referenceValues,
    };
  });
}

export async function saveExamResult(examId: number, input: { result: string; date: string; time: string; measurements?:Array<{referenceId:number;value:string;unit:string}>; referenceIds?:number[]; referenceContext?:string; report?: { name: string; dataUrl: string } | null }): Promise<void> {
  await requestJson(`/api/exam-results/${examId}`, "PUT", input);
}

export async function markExamPerformed(examId: number): Promise<void> {
  await requestJson(`/api/exam-results/${examId}/performed`, "PUT", {});
}

export async function searchConsultationPatients(query: string): Promise<ConsultationPatientSearchResult[]> {
  const result = await requestJson(`/api/consultations/patients/search?q=${encodeURIComponent(query)}`, "GET");
  if (typeof result !== "object" || result === null || !("patients" in result) || !Array.isArray(result.patients)) {
    throw new AuthApiError("invalid_response");
  }
  return result.patients.map((value): ConsultationPatientSearchResult => {
    if (
      typeof value !== "object" || value === null ||
      !("id" in value) || typeof value.id !== "number" ||
      !("name" in value) || typeof value.name !== "string" ||
      !("birthDate" in value) || !nullableString(value.birthDate) ||
      !("entityName" in value) || typeof value.entityName !== "string" ||
      !("antecedent" in value) || !nullableString(value.antecedent)
    ) throw new AuthApiError("invalid_response");
    return { id: value.id, name: value.name, birthDate: value.birthDate, entityName: value.entityName, antecedent: value.antecedent };
  });
}

export async function updateConsultationPatientAntecedent(patientId: number, antecedent: string): Promise<string | null> {
  const result = await requestJson(`/api/consultations/patients/${patientId}/antecedents`, "PATCH", { antecedent });
  if (typeof result !== "object" || result === null || !("antecedent" in result) || !nullableString(result.antecedent)) {
    throw new AuthApiError("invalid_response");
  }
  return result.antecedent;
}

export async function getPatientConsultationHistory(patientId: number): Promise<PatientConsultationHistory[]> {
  const result = await requestJson(`/api/consultations/patients/${patientId}/history`, "GET");
  if (typeof result !== "object" || result === null || !("consultations" in result) || !Array.isArray(result.consultations)) {
    throw new AuthApiError("invalid_response");
  }
  return result.consultations.map(parseConsultationHistory);
}

export async function saveConsultation(input: ConsultationInput): Promise<PatientConsultationHistory> {
  const result = await requestJson("/api/consultations", "POST", input);
  if (typeof result !== "object" || result === null || !("consultation" in result)) {
    throw new AuthApiError("invalid_response");
  }
  return parseConsultationHistory(result.consultation);
}

export async function getConsultationCareCatalog(): Promise<{ products: ConsultationCareProduct[]; exams: ConsultationCareExam[]; externalProviders: Array<{name:string;contact:string|null}> }> {
  const result = await requestJson("/api/consultations/care-catalog", "GET");
  if (typeof result !== "object" || result === null || !("products" in result) || !Array.isArray(result.products) || !("exams" in result) || !Array.isArray(result.exams)) {
    throw new AuthApiError("invalid_response");
  }
  const products = result.products.map((value): ConsultationCareProduct => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("name" in value) || typeof value.name !== "string" || !("packaging" in value) || !nullableString(value.packaging) || !("price" in value) || typeof value.price !== "number") throw new AuthApiError("invalid_response");
    return { id: value.id, name: value.name, packaging: value.packaging, price: value.price };
  });
  const exams = result.exams.map((value): ConsultationCareExam => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("category" in value) || typeof value.category !== "string" || !("name" in value) || typeof value.name !== "string") throw new AuthApiError("invalid_response");
    return { id: value.id, category: value.category, name: value.name };
  });
  const providers = "externalProviders" in result && Array.isArray(result.externalProviders) ? result.externalProviders : [];
  return { products, exams, externalProviders: providers.filter((item): item is {name:string;contact:string|null} => typeof item === "object" && item !== null && typeof item.name === "string" && (item.contact === null || typeof item.contact === "string")) };
}

export async function getConsultationCare(consultationId: number): Promise<{ prescriptions: ConsultationPrescribedItem[]; exams: ConsultationRecommendedExam[] }> {
  const result = await requestJson(`/api/consultations/${consultationId}/care`, "GET");
  if (typeof result !== "object" || result === null || !("prescriptions" in result) || !Array.isArray(result.prescriptions) || !("exams" in result) || !Array.isArray(result.exams)) throw new AuthApiError("invalid_response");
  const prescriptions = result.prescriptions.map((value): ConsultationPrescribedItem => {
    if (typeof value !== "object" || value === null || !("orderNumber" in value) || typeof value.orderNumber !== "string" || !("date" in value) || typeof value.date !== "string" || !("name" in value) || typeof value.name !== "string" || !("packaging" in value) || !nullableString(value.packaging) || !("quantity" in value) || typeof value.quantity !== "number" || !("instructions" in value) || !nullableString(value.instructions)) throw new AuthApiError("invalid_response");
    return { orderNumber: value.orderNumber, date: value.date, name: value.name, packaging: value.packaging, quantity: value.quantity, instructions: value.instructions };
  });
  const exams = result.exams.map((value): ConsultationRecommendedExam => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "number" || !("category" in value) || !nullableString(value.category) || !("name" in value) || typeof value.name !== "string" || !("designation" in value) || !nullableString(value.designation) || !("date" in value) || typeof value.date !== "string" || !("time" in value) || typeof value.time !== "string" || !("status" in value) || typeof value.status !== "string") throw new AuthApiError("invalid_response");
    return { ...parseExamReferral(value), id: value.id, category: value.category, name: value.name, designation: value.designation, date: value.date, time: value.time, status: value.status };
  });
  return { prescriptions, exams };
}

export async function saveConsultationCareExams(consultationId: number, exams: Array<{ catalogId: number; designation: string; date: string; time: string; executionLocation?: "internal" | "external"; externalProvider?: string; externalContact?: string }>): Promise<void> {
  await requestJson(`/api/consultations/${consultationId}/exams`, "POST", { exams });
}

export async function saveConsultationPrescription(consultationId: number, items: Array<{ productId: number; quantity: number; instructions: string }>): Promise<void> {
  await requestJson(`/api/consultations/${consultationId}/prescriptions`, "POST", { items });
}

export type PharmacyMovementSummary = { productId: number; name: string; packaging: string | null; stock: number | null; entries: number; delivered: number; returnedEntries: number; returnedSales: number };

export async function getPharmacyDeliveries(from?: string, to?: string,locationId?:number): Promise<{ deliveries: PharmacyDeliveryRow[]; products: PharmacyCatalogProduct[]; movementSummary: PharmacyMovementSummary[];locationId:number|null }> {
  const params=new URLSearchParams();if(from&&to){params.set("from",from);params.set("to",to);}if(locationId)params.set("locationId",String(locationId));
  const result = await requestJson(`/api/pharmacy/deliveries?${params}`, "GET");
  if (typeof result !== "object" || result === null || !("deliveries" in result) || !Array.isArray(result.deliveries) || !("products" in result) || !Array.isArray(result.products) || !("movementSummary" in result) || !Array.isArray(result.movementSummary)) throw new AuthApiError("invalid_response");
  return result as { deliveries: PharmacyDeliveryRow[]; products: PharmacyCatalogProduct[]; movementSummary: PharmacyMovementSummary[];locationId:number|null };
}

export async function updatePharmacyDelivery(lineId: number, input: { action: "delivered" | "substitute" | "not_delivered";locationId?:number; replacementProductId?: number; reason?: string }): Promise<void> {
  await requestJson(`/api/pharmacy/deliveries/${lineId}`, "POST", input);
}

function parseConsultationHistory(value: unknown): PatientConsultationHistory {
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("appointmentId" in value) || typeof value.appointmentId !== "number" ||
    !("date" in value) || typeof value.date !== "string" ||
    !("time" in value) || typeof value.time !== "string" ||
    !("doctor" in value) || typeof value.doctor !== "string" ||
    !("specialty" in value) || typeof value.specialty !== "string" ||
    !("plainte" in value) || typeof value.plainte !== "string" ||
    !("examenClinique" in value) || typeof value.examenClinique !== "string" ||
    !("diagnostic" in value) || typeof value.diagnostic !== "string" ||
    !("traitSoins" in value) || typeof value.traitSoins !== "string" ||
    !("hma" in value) || typeof value.hma !== "string" ||
    !("ca" in value) || typeof value.ca !== "string" ||
    !("consultedAt" in value) || typeof value.consultedAt !== "string" ||
    !("authorName" in value) || typeof value.authorName !== "string"
  ) throw new AuthApiError("invalid_response");
  return {
    id: value.id,
    appointmentId: value.appointmentId,
    date: value.date,
    time: value.time,
    doctor: value.doctor,
    specialty: value.specialty,
    plainte: value.plainte,
    examenClinique: value.examenClinique,
    diagnostic: value.diagnostic,
    traitSoins: value.traitSoins,
    hma: value.hma,
    ca: value.ca,
    consultedAt: value.consultedAt,
    authorName: value.authorName,
  };
}

function parseAppointmentRecord(value: unknown): AppointmentRecord {
  const statuses: AppointmentStatus[] = ["scheduled", "confirmed", "completed", "cancelled", "no_show"];
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("date" in value) || typeof value.date !== "string" ||
    !("time" in value) || typeof value.time !== "string" ||
    !("patientId" in value) || typeof value.patientId !== "number" ||
    !("patientName" in value) || typeof value.patientName !== "string" ||
    !("doctorId" in value) || typeof value.doctorId !== "number" ||
    !("doctor" in value) || typeof value.doctor !== "string" ||
    !("specialty" in value) || typeof value.specialty !== "string" ||
    !("reason" in value) || typeof value.reason !== "string" ||
    !("status" in value) || typeof value.status !== "string" || !statuses.includes(value.status as AppointmentStatus) ||
    !("realizedAt" in value) || !nullableString(value.realizedAt) ||
    !("createdAt" in value) || typeof value.createdAt !== "string"
    || !("rescheduledFromId" in value) || !nullableNumber(value.rescheduledFromId)
  ) throw new AuthApiError("invalid_response");
  return {
    serviceId:"serviceId" in value&&typeof value.serviceId==="number"?value.serviceId:undefined,
    id: value.id,
    date: value.date,
    time: value.time,
    patientId: value.patientId,
    patientName: value.patientName,
    doctorId: value.doctorId,
    doctor: value.doctor,
    specialty: value.specialty,
    reason: value.reason,
    status: value.status as AppointmentStatus,
    realizedAt: value.realizedAt,
    createdAt: value.createdAt,
    rescheduledFromId: value.rescheduledFromId,
  };
}

function parseAppointmentDoctor(value: unknown): AppointmentDoctor {
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("name" in value) || typeof value.name !== "string" ||
    !("specialty" in value) || typeof value.specialty !== "string"
  ) throw new AuthApiError("invalid_response");
  return { id: value.id, name: value.name, specialty: value.specialty };
}

function parseClinicManagedUser(value: unknown): ClinicManagedUser {
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("name" in value) || typeof value.name !== "string" ||
    !("email" in value) || typeof value.email !== "string" ||
    !("status" in value) || (value.status !== "active" && value.status !== "invited" && value.status !== "disabled") ||
    !("permissions" in value) ||
    !("doctorId" in value) || (value.doctorId !== null && typeof value.doctorId !== "number") ||
    !("doctorName" in value) || !nullableString(value.doctorName) ||
    !("doctorSpecialty" in value) || !nullableString(value.doctorSpecialty) ||
    !("createdAt" in value) || typeof value.createdAt !== "string"
  ) throw new AuthApiError("invalid_response");
  const permissions = parseAccessPermissions(value.permissions);
  if (!permissions) throw new AuthApiError("invalid_response");
  const roleIds="roleIds" in value?parseClinicTeamRoleIds(value.roleIds):[];
  if(!roleIds)throw new AuthApiError("invalid_response");
  const effectivePermissions="effectivePermissions" in value?parseAccessPermissions(value.effectivePermissions):combineClinicPermissions(permissions,roleIds);
  if(!effectivePermissions)throw new AuthApiError("invalid_response");
  return {
    serviceId:"serviceId" in value?value.serviceId as number|null:null,serviceName:"serviceName" in value?value.serviceName as string|null:null,
    roleIds,effectivePermissions,
    id: value.id,
    name: value.name,
    email: value.email,
    status: value.status,
    permissions,
    doctorId: value.doctorId,
    doctorName: value.doctorName,
    doctorSpecialty: value.doctorSpecialty,
    createdAt: value.createdAt,
  };
}

function parsePatientList(value: unknown): PatientRecord[] {
  if (typeof value !== "object" || value === null || !("patients" in value) || !Array.isArray(value.patients)) {
    throw new AuthApiError("invalid_response");
  }
  return value.patients.map(parsePatientRecord);
}

function parsePatientRecord(value: unknown): PatientRecord {
  if (
    typeof value !== "object" || value === null ||
    !("id" in value) || typeof value.id !== "number" ||
    !("name" in value) || typeof value.name !== "string" ||
    !("gender" in value) || (value.gender !== "Femme" && value.gender !== "Homme" && value.gender !== "Autre" && value.gender !== "Non renseigné") ||
    !("birthDate" in value) || !nullableString(value.birthDate) ||
    !("address" in value) || !nullableString(value.address) ||
    !("phone" in value) || !nullableString(value.phone) ||
    !("category" in value) || !nullableString(value.category) ||
    !("birthPlace" in value) || !nullableString(value.birthPlace) ||
    !("entityCode" in value) || typeof value.entityCode !== "number" ||
    !("entityName" in value) || typeof value.entityName !== "string" ||
    !("profession" in value) || !nullableString(value.profession) ||
    !("maritalStatus" in value) || !nullableString(value.maritalStatus) ||
    !("antecedent" in value) || !nullableString(value.antecedent) ||
    !("parentId" in value) || (value.parentId !== null && typeof value.parentId !== "number") ||
    !("hasFingerprint" in value) || typeof value.hasFingerprint !== "boolean" ||
    ("createdAt" in value && typeof value.createdAt !== "string") ||
    !("relationships" in value) || !Array.isArray(value.relationships)
  ) throw new AuthApiError("invalid_response");
  const relationships = value.relationships.map((relation: unknown) => {
    if (
      typeof relation !== "object" || relation === null ||
      !("patientId" in relation) || typeof relation.patientId !== "number" ||
      !("name" in relation) || typeof relation.name !== "string" ||
      !("type" in relation) || !isPatientRelationType(relation.type)
    ) throw new AuthApiError("invalid_response");
    return { patientId: relation.patientId, name: relation.name, type: relation.type };
  });
  const createdAt = "createdAt" in value && typeof value.createdAt === "string" ? value.createdAt : "";
  return {
    id: value.id,
    name: value.name,
    gender: value.gender,
    birthDate: value.birthDate,
    address: value.address,
    phone: value.phone,
    email: 'email' in value&&typeof value.email==='string'?value.email:null,
    category: value.category,
    birthPlace: value.birthPlace,
    entityCode: value.entityCode,
    entityName: value.entityName,
    profession: value.profession,
    maritalStatus: value.maritalStatus,
    antecedent: value.antecedent,
    parentId: value.parentId,
    hasFingerprint: value.hasFingerprint,
    createdAt,
    relationships,
  };
}

export async function deletePatient(id: number): Promise<void> {
  await requestJson(`/api/patients/${id}`, "DELETE");
}

export async function searchPatientByFingerprint(template: string): Promise<number | null> {
  const result = await requestJson("/api/patients/fingerprint-search", "POST", { template });
  if (
    typeof result !== "object" || result === null ||
    !("patientId" in result) || (result.patientId !== null && typeof result.patientId !== "number")
  ) throw new AuthApiError("invalid_response");
  return result.patientId;
}

export async function logoutClinic(): Promise<void> {
  let response: Response;
  try {
    response = await resilientFetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } catch {
    throw new AuthApiError("api_unavailable");
  }
  if (!response.ok) throw new AuthApiError("server_error");
}

export async function loginSuperAdmin(input: { email: string; password: string }): Promise<void> {
  await requestJson("/api/super-admin/login", "POST", input);
}

export async function getSuperAdminSession(): Promise<string> {
  const result = await requestJson("/api/super-admin/session", "GET");
  if (
    typeof result !== "object" || result === null ||
    !("email" in result) || typeof result.email !== "string"
  ) throw new AuthApiError("invalid_response");
  return result.email;
}

export async function getSuperAdminClinics(query = ""): Promise<SuperAdminClinic[]> {
  const result = await requestJson(`/api/super-admin/clinics?q=${encodeURIComponent(query)}`, "GET");
  if (typeof result !== "object" || result === null || !("clinics" in result) || !Array.isArray(result.clinics)) {
    throw new AuthApiError("invalid_response");
  }
  return result.clinics.map((clinic: unknown) => {
    if (
      typeof clinic !== "object" || clinic === null ||
      !("id" in clinic) || typeof clinic.id !== "number" ||
      !("name" in clinic) || typeof clinic.name !== "string" ||
      !("status" in clinic) || (clinic.status !== "pending" && clinic.status !== "active" && clinic.status !== "suspended") ||
      !("createdAt" in clinic) || typeof clinic.createdAt !== "string" ||
      !("reviewedAt" in clinic) || (clinic.reviewedAt !== null && typeof clinic.reviewedAt !== "string") ||
      !("reviewedBy" in clinic) || (clinic.reviewedBy !== null && typeof clinic.reviewedBy !== "string") ||
      !("adminName" in clinic) || (clinic.adminName !== null && typeof clinic.adminName !== "string") ||
      !("adminEmail" in clinic) || (clinic.adminEmail !== null && typeof clinic.adminEmail !== "string")
    ) throw new AuthApiError("invalid_response");
    return {
      id: clinic.id,
      name: clinic.name,
      status: clinic.status,
      createdAt: clinic.createdAt,
      reviewedAt: clinic.reviewedAt,
      reviewedBy: clinic.reviewedBy,
      adminName: clinic.adminName,
      adminEmail: clinic.adminEmail,
      requestedPlan: (clinic as {requestedPlan?:SubscriptionPlan|null}).requestedPlan??null, emailConfirmed: Boolean((clinic as {emailConfirmed?:boolean}).emailConfirmed),
      subscription: parseSubscription("subscription" in clinic ? clinic.subscription : null),
    };
  });
}

export async function setSuperAdminClinicStatus(id: number, status: "active" | "suspended"): Promise<void> {
  await requestJson(`/api/super-admin/clinics/${id}/status`, "PATCH", { status });
}

export async function logoutSuperAdmin(): Promise<void> {
  let response: Response;
  try {
    response = await resilientFetch("/api/super-admin/logout", { method: "POST", credentials: "same-origin" });
  } catch {
    throw new AuthApiError("api_unavailable");
  }
  if (!response.ok) throw new AuthApiError("server_error");
}


export async function saveClinicSubscription(id: number, input: SubscriptionInput): Promise<void> {
  await requestJson(`/api/super-admin/clinics/${id}/subscription`, "PUT", input);
}
export async function getClinicSubscriptionHistory(id: number): Promise<SubscriptionEvent[]> {
  const result = await requestJson(`/api/super-admin/clinics/${id}/subscription/history`, "GET");
  if (typeof result !== "object" || result === null || !("history" in result) || !Array.isArray(result.history)) throw new AuthApiError("invalid_response");
  return result.history.map((item: unknown) => {
    const subscription = parseSubscription(item);
    if (!subscription || typeof item !== "object" || item === null || !("id" in item) || typeof item.id !== "number" || !("note" in item) || (item.note !== null && typeof item.note !== "string")) throw new AuthApiError("invalid_response");
    return { ...subscription, id: item.id, note: item.note };
  });
}

export async function getSubscriptionPlans(): Promise<SubscriptionPlanConfig[]> {
  const result = await requestJson("/api/super-admin/subscription-plans", "GET");
  if (typeof result !== "object" || result === null || !("plans" in result) || !Array.isArray(result.plans)) throw new AuthApiError("invalid_response");
  return result.plans.map((item: unknown) => {
    const config = parsePlanConfigInput(item);
    if (!config || typeof item !== "object" || item === null || !("id" in item) || (item.id !== "trial" && item.id !== "standard" && item.id !== "professional")) throw new AuthApiError("invalid_response");
    return { ...config, id: item.id, updatedBy: "updatedBy" in item && typeof item.updatedBy === "string" ? item.updatedBy : null, updatedAt: "updatedAt" in item && typeof item.updatedAt === "string" ? item.updatedAt : "" };
  });
}
export async function saveSubscriptionPlan(id: SubscriptionPlan, input: PlanConfigInput): Promise<void> {
  await requestJson(`/api/super-admin/subscription-plans/${id}`, "PUT", input);
}

export type AdminClinicInput = {
  clinicName: string; nationalId: string; rccm: string; taxNumber: string;
  phone: string; address: string; logoData: string | null;
  adminName: string; email: string; password: string;
  status: "active" | "pending"; subscription: SubscriptionInput;
};
export async function createClinicAsSuperAdmin(input: AdminClinicInput): Promise<{ id: number; name: string }> {
  const result = await requestJson("/api/super-admin/clinics", "POST", input);
  if (typeof result !== "object" || result === null || !("id" in result) || typeof result.id !== "number" || !("name" in result) || typeof result.name !== "string") throw new AuthApiError("invalid_response");
  return { id: result.id, name: result.name };
}

function parseManagedClinicProfile(result: unknown): ClinicProfile {
  if (typeof result !== "object" || result === null || !("clinic" in result)) throw new AuthApiError("invalid_response");
  const clinic = result.clinic;
  if (typeof clinic !== "object" || clinic === null || !("id" in clinic) || typeof clinic.id !== "number" || !("name" in clinic) || typeof clinic.name !== "string") throw new AuthApiError("invalid_response");
  for (const key of ["nationalId", "rccm", "taxNumber", "phone", "address", "logoData"] as const) {
    if (!(key in clinic) || ((clinic as Record<string, unknown>)[key] !== null && typeof (clinic as Record<string, unknown>)[key] !== "string")) throw new AuthApiError("invalid_response");
  }
  return clinic as ClinicProfile;
}
export async function getManagedClinicProfile(id: number): Promise<ClinicProfile> {
  return parseManagedClinicProfile(await requestJson(`/api/super-admin/clinics/${id}/profile`, "GET"));
}
export async function saveManagedClinicProfile(input: ClinicProfile, original: ClinicProfile): Promise<ClinicProfile> {
  return parseManagedClinicProfile(await requestJson(`/api/super-admin/clinics/${input.id}/profile`, "PUT", { ...input, original }));
}

export async function getPublicSubscriptionPlans(): Promise<PublicSubscriptionPlan[]> {
  const result = await requestJson("/api/public/subscription-plans", "GET");
  if (typeof result !== "object" || result === null || !("plans" in result) || !Array.isArray(result.plans)) throw new AuthApiError("invalid_response");
  const plans = result.plans.map((item: unknown): PublicSubscriptionPlan => {
    if (typeof item !== "object" || item === null || !("id" in item) || (item.id !== "trial" && item.id !== "standard" && item.id !== "professional")) throw new AuthApiError("invalid_response");
    const config = parsePlanConfigInput({ ...item, version: 1 });
    if (!config) throw new AuthApiError("invalid_response");
    return { id: item.id, modules: config.modules, priceUsd: config.priceUsd, billingPeriod: config.billingPeriod };
  });
  if (plans.length !== 3 || new Set(plans.map(plan => plan.id)).size !== 3) throw new AuthApiError("invalid_response");
  return plans;
}
export type OwnSubscriptionOverview = { subscription: ClinicSubscription; progress: SubscriptionProgress; history: ClinicSubscriptionHistoryItem[] };
export async function getOwnSubscription(): Promise<OwnSubscriptionOverview> {
  const result = await requestJson("/api/clinic/subscription", "GET");
  if (typeof result !== "object" || result === null || !("subscription" in result) || !("history" in result) || !Array.isArray(result.history)) throw new AuthApiError("invalid_response");
  const subscription = parseSubscription(result.subscription);
  if (!subscription) throw new AuthApiError("invalid_response");
  const history = result.history.map((item: unknown) => {
    const input = parseSubscriptionInput(item);
    if (!input || typeof item !== "object" || item === null || !("id" in item) || typeof item.id !== "number" || !("updatedAt" in item) || typeof item.updatedAt !== "string") throw new AuthApiError("invalid_response");
    return { id: item.id, plan: input.plan, startsOn: input.startsOn, endsOn: input.endsOn, status: input.status, modules: input.modules, updatedAt: item.updatedAt };
  });
  return { subscription, progress: subscriptionProgress(subscription), history };
}

function parseExamReferral(value: object): ExamReferral {
  const row = value as Record<string,unknown>;
  return { executionLocation: row.executionLocation === "external" ? "external" : "internal", externalProvider: typeof row.externalProvider === "string" ? row.externalProvider : null, externalContact: typeof row.externalContact === "string" ? row.externalContact : null, referralStatus: row.referralStatus === "to_refer" || row.referralStatus === "referred" || row.referralStatus === "result_received" ? row.referralStatus : null, referredAt: typeof row.referredAt === "string" ? row.referredAt : null, reportName: typeof row.reportName === "string" ? row.reportName : null, reportAvailable: row.reportAvailable === true };
}
export async function updateExamReferral(id: number, input: { provider: string; contact: string; action: "save" | "refer" | "externalize" }): Promise<void> {
  await requestJson(`/api/exam-referrals/${id}`, "PUT", input);
}
export async function saveExamPrice(input: { catalogId?: number; category?: string; unitPrice: number }): Promise<void> {
  await requestJson("/api/invoices/exam-prices", "PUT", input);
}

export type BillingSettings={currency:"CDF"|"USD";medicineCatalog:Array<{id:number;name:string;purchasePrice:number|null;retailMargin:number|null;exchangeRate:number|null;rateId:number|null;rateDate:string|null;unitPrice:number|null}>};
export async function getBillingSettings():Promise<BillingSettings>{return await requestJson("/api/invoices/billing-settings","GET") as BillingSettings;}
export async function saveBillingCurrency(currency:"CDF"|"USD"):Promise<void>{await requestJson("/api/invoices/billing-settings","PUT",{currency});}

export type ClinicDoctorServiceData={doctorId:number|null;primaryServiceId:number|null;serviceIds:number[];services:Array<{id:number;name:string;kind:string}>};
export async function getClinicDoctorServices(id:number):Promise<ClinicDoctorServiceData>{return await requestJson(`/api/clinic/users/${id}/services`,"GET") as ClinicDoctorServiceData;}
export async function setClinicDoctorServices(id:number,serviceIds:number[]):Promise<void>{await requestJson(`/api/clinic/users/${id}/services`,"PUT",{serviceIds});}
export async function getDoctorServiceScope():Promise<Array<{id:number;name:string;isPrimary:boolean}>>{const result=await requestJson("/api/consultations/services","GET");if(typeof result!=="object"||result===null||!("services"in result)||!Array.isArray(result.services))throw new AuthApiError("invalid_response");return result.services;}

export async function getMedicineStock(admin=false):Promise<import('../shared/medicine-stock').MedicineStockData>{return await requestJson(admin?'/api/clinic/medicines':'/api/pharmacy/stock','GET') as import('../shared/medicine-stock').MedicineStockData;}
export async function saveMedicineProduct(input:import('../shared/medicine-stock').MedicineProductInput,id?:number){return requestJson(`/api/clinic/medicines/products${id?`/${id}`:''}`,id?'PUT':'POST',input);}
export async function setMedicineProductActive(id:number,active:boolean,version:number){return requestJson(`/api/clinic/medicines/products/${id}/status`,'PATCH',{active,version});}
export async function recordMedicineStockMovement(input:import('../shared/medicine-stock').MedicineMovementInput){return requestJson('/api/clinic/medicines/movements','POST',input);}
export async function reverseMedicineStockMovement(id:number,reason:string,requestKey:string){return requestJson(`/api/clinic/medicines/movements/${id}/reverse`,'POST',{reason,requestKey});}
export async function addMedicineExchangeRate(date:string,rate:number,requestKey:string){return requestJson('/api/clinic/medicines/rates','POST',{date,rate,requestKey});}
export async function getMedicineStockHistory(input:{source:string;productId?:number;from?:string;to?:string;page:number}):Promise<import('../shared/medicine-stock').MedicineHistory>{const params=new URLSearchParams({source:input.source,page:String(input.page)});if(input.productId)params.set('productId',String(input.productId));if(input.from&&input.to){params.set('from',input.from);params.set('to',input.to);}return await requestJson(`/api/clinic/medicines/history?${params}`,'GET') as import('../shared/medicine-stock').MedicineHistory;}

export async function getMedicineLogistics():Promise<import('../shared/medicine-stock').MedicineLogistics>{return await requestJson('/api/clinic/medicines/logistics','GET') as import('../shared/medicine-stock').MedicineLogistics;}
export async function saveMedicineLocation(input:Omit<import('../shared/medicine-stock').MedicineLocation,'id'>,id?:number){return requestJson('/api/clinic/medicines/locations'+(id?'/'+id:''),id?'PUT':'POST',input);}
export async function saveMedicineSupplier(input:Omit<import('../shared/medicine-stock').MedicineSupplier,'id'>,id?:number){return requestJson('/api/clinic/medicines/suppliers'+(id?'/'+id:''),id?'PUT':'POST',input);}
export async function receiveMedicineCart(input:{supplierId:number;locationId:number;reference:string;receivedOn:string;lines:import('../shared/medicine-stock').MedicineReceiptLine[];requestKey:string}){return requestJson('/api/clinic/medicines/receipts','POST',input);}
export async function transferMedicineCart(input:{sourceId:number|string;targetId:number;reference:string;reason:string;lines:{productId:number;quantity:number}[];requestKey:string}){return requestJson('/api/clinic/medicines/transfers','POST',input);}
export async function getDispensingLocations():Promise<{locations:import('../shared/medicine-stock').MedicineLocation[];balances?:{locationId:number;productId:number;quantity:number}[]}>{return await requestJson('/api/pharmacy/locations','GET') as {locations:import('../shared/medicine-stock').MedicineLocation[];balances?:{locationId:number;productId:number;quantity:number}[]};}

export async function initializeMedicineOpeningStock(){return requestJson("/api/clinic/medicines/opening-balances","POST",{});}

export async function updateMedicineAlert(id:number,alert:number,version:number){return requestJson(`/api/clinic/medicines/products/${id}/alert`,"PATCH",{alert,version});}

export async function writeOffMedicineStock(input:{productId:number;locationId:number;quantity:number;category:"expired"|"damaged";reason:string;reference:string;requestKey:string}){return requestJson("/api/clinic/medicines/write-offs","POST",input);}
