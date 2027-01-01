import {registerPublicContact,registerContactAdministration,initializePublicContact} from './public-contact.js';
import {initializeDoctorServiceAccess} from "./doctor-service-access.js";
import {initializeRegistrations,registerRegistrationRoutes} from "./registrations.js";
import {appointmentDoctors} from "./appointment-directory.js";
import {databaseConfig} from './database-config.js';
import {attachProductionWeb} from './production-web.js';
import {registerConsultedPatientsRoutes} from './consulted-patients-routes.js';
import {accessibleConsultation} from './consulted-patients.js';
import {registerClinicalDiagnosesRoutes} from './clinical-diagnoses-routes.js';
import {registerLabCriticalCareRoutes} from './lab-critical-care-routes.js';
import {loadCriticalCare,withCriticalCare,invalidateCareForReportChange} from './lab-critical-care.js';
import {parseAssessments} from '../shared/lab-result-assessment.js';
import {saveLabAssessments,saveLabReferenceSnapshot} from "./lab-reference-application.js";
import {registerLabReferenceRoutes} from "./lab-reference-routes.js";
import { registerSupport } from "./support.js";
import "dotenv/config";
import { registerMedicineLocationRoutes } from "./medicine-location-routes.js";
import { deliveryLocation,legacyAvailable,locationQuantity,setLocationQuantity } from "./medicine-locations.js";
import { MedicineStockError } from "./medicine-stock.js";
import { registerMedicineStockRoutes } from "./medicine-stock-routes.js";
import { lockMedicineStock, recordMedicineDeliveryStock } from "./medicine-stock.js";
import { readInvoiceItems, invoiceItemDto } from "./invoice-data.js";
import { registerCompanyBillingRoutes } from "./company-billing-routes.js";
import { syncCompanyCoverage, companyInvoiceBalance, removeUnusedCompanyEntityProfile } from "./company-billing.js";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { combineClinicPermissions, parseClinicTeamRoleIds, type ClinicTeamRoleId } from "../shared/clinic-team-roles.js";
import { registerDoctorServiceRoutes,extraServiceSql,doctorAssignmentSql,patientServiceSql,patientServiceParams } from "./doctor-service-access.js";
import { assignedClinicRoles, writeClinicRoles } from "./clinic-user-roles.js";
import { emptyAccessPermissions, fullAccessPermissions, hasModuleAccess, parseAccessPermissions, type AccessAction, type AccessModuleId, type AccessPermissions } from "../shared/permissions.js";
import pool from "./database.js";
import { referralColumns, examReferral, examFeeExpression, parseExternalReport } from "./exam-referrals.js";
import { readMedicinePrices } from "./medicine-pricing.js";
import { syncAutomaticBilling, syncBillingAfterCare } from "./automatic-billing.js";
import { registerAutomaticBillingRoutes } from "./automatic-billing-routes.js";
import { registerClinicSettingsRoutes } from "./clinic-settings-routes.js";
import { registerExamReferralRoutes } from "./exam-referral-routes.js";
import { getPlanConfigs, getPlanConfig, planConfigFromRow } from "./subscription-plans.js";
import { getSubscription, ensureTrial, writeSubscription, subscriptionFromRow } from "./subscriptions.js";
import { parseSubscriptionInput, subscriptionPermissions, parsePlanConfigInput, subscriptionPlans, subscriptionProgress, type SubscriptionPlan } from "../shared/subscriptions.js";
import { getSuperAdmin } from "./super-admin.js";

const app = express();
const port = Number(process.env.PORT ?? (process.env.NODE_ENV==="production"?3000:3001));
if(!Number.isInteger(port)||port<1||port>65535)throw Error("PORT doit être compris entre 1 et 65535.");
const databaseName = databaseConfig.database;
const jwtSecret = process.env.JWT_SECRET;
const sessionCookie = "eclinic_session";
const superAdminCookie = "eclinic_admin_session";
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const biometricEncryptionKey = process.env.BIOMETRIC_ENCRYPTION_KEY;
const mailFrom = process.env.MAIL_FROM?.trim();
const mailTransport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" }
        : undefined,
    })
  : null;

if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("JWT_SECRET doit contenir au moins 32 caractères.");
}

app.disable("x-powered-by");
if(process.env.TRUST_PROXY!==undefined){const hops=Number(process.env.TRUST_PROXY);if(!Number.isInteger(hops)||hops<0||hops>10)throw Error("TRUST_PROXY doit être un nombre de relais entre 0 et 10.");app.set("trust proxy",hops);}
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const adminAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const invitationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const biometricSearchRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

type UserRole = "clinic_admin" | "clinic_user";

type AuthClaims = {
  sub: string;
  clinicId: string;
  role: UserRole;
  userId?: string;
};

type UserWithClinicRow = RowDataPacket & {
  id: number;
  name: string;
  email: string;
  password_hash: string | null;
  clinic_id: number;
  role: UserRole;
  account_status: "active" | "invited" | "disabled";
  permissions: unknown;
  doctor_id: number | null;
  clinic_name: string;
  clinic_status: "pending" | "active" | "suspended";
};

type UserSessionRow = RowDataPacket & {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  permissions: unknown;
  doctor_id: number | null;
  clinic_id: number;
  clinic_name: string;
  clinic_status: "pending" | "active" | "suspended";
};

type ClinicUserRow = RowDataPacket & {
  id: number;
  name: string;
  email: string;
  role: "clinic_user";
  account_status: "active" | "invited" | "disabled";
  permissions: unknown;
  doctor_id: number | null;
  doctor_name: string | null;
  doctor_specialty: string | null;
  created_at: string;
};

type ClinicProfileRow = RowDataPacket & {
  id: number;
  name: string;
  national_id: string | null;
  rccm: string | null;
  tax_number: string | null;
  phone: string | null;
  address: string | null;
  logo_data: string | null;
};

type PatientRelationType = "parent" | "child" | "spouse";
type AppointmentStatus = "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";

type AppointmentInput = {
  date: string;
  time: string;
  patientId: number;
  doctorId: number;
  reason: string;
};

type PatientInput = {
  email?: string|null;
  name: string;
  gender: "Femme" | "Homme" | "Autre" | "Non renseigné";
  birthDate: string | null;
  address: string | null;
  phone: string | null;
  category: string | null;
  birthPlace: string | null;
  entityCode: number;
  profession: string | null;
  maritalStatus: string | null;
  antecedent: string | null;
  relationships: { patientId: number; type: PatientRelationType }[];
  fingerprintTemplate: string | null | undefined;
  fingerprintConsent: boolean;
};

function validDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) return false;
  return true;
}

function parseAppointmentInput(value: unknown): AppointmentInput | null {
  if (!isRecord(value)) return null;
  const date = value.date;
  const time = value.time;
  const patientId = value.patientId;
  const doctorId = value.doctorId;
  const reason = stringField(value.reason, 500);
  if (
    !validDateOnly(date) ||
    !validTime(time) ||
    !Number.isSafeInteger(patientId) ||
    Number(patientId) <= 0 ||
    !Number.isSafeInteger(doctorId) ||
    Number(doctorId) <= 0 ||
    !reason
  ) return null;
  return { date, time: time.length === 5 ? `${time}:00` : time, patientId: Number(patientId), doctorId: Number(doctorId), reason };
}

function parsePatientInput(value: unknown): PatientInput | null {
  if (!isRecord(value)) return null;
  const name = stringField(value.name, 180);
  const gender = value.gender;
  const birthDate = value.birthDate === null || value.birthDate === "" ? null : value.birthDate;
  const entityCode = value.entityCode;
  const optionalFields = {
    address: optionalStringField(value.address, 255),
    phone: optionalStringField(value.phone, 40),
    category: optionalStringField(value.category, 80),
    birthPlace: optionalStringField(value.birthPlace, 160),
    profession: optionalStringField(value.profession, 140),
    maritalStatus: optionalStringField(value.maritalStatus, 60),
    antecedent: optionalStringField(value.antecedent, 20_000),
  };
  const email=optionalStringField(value.email??null,254);
  if(email===undefined||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return null;
  const relationshipsValue = value.relationships ?? [];
  if (
    !name ||
    (gender !== "Femme" && gender !== "Homme" && gender !== "Autre" && gender !== "Non renseigné") ||
    (birthDate !== null && !validDateOnly(birthDate)) ||
    !Number.isSafeInteger(entityCode) || Number(entityCode) <= 0 ||
    Object.values(optionalFields).some((field) => field === undefined) ||
    !Array.isArray(relationshipsValue) ||
    relationshipsValue.length > 20 ||
    (value.fingerprintTemplate !== undefined && value.fingerprintTemplate !== null && typeof value.fingerprintTemplate !== "string") ||
    (value.fingerprintConsent !== undefined && typeof value.fingerprintConsent !== "boolean")
  ) return null;

  const relationships: { patientId: number; type: PatientRelationType }[] = [];
  const seen = new Set<number>();
  for (const relation of relationshipsValue) {
    if (
      !isRecord(relation) ||
      !Number.isSafeInteger(relation.patientId) ||
      Number(relation.patientId) <= 0 ||
      (relation.type !== "parent" && relation.type !== "child" && relation.type !== "spouse") ||
      seen.has(Number(relation.patientId))
    ) return null;
    seen.add(Number(relation.patientId));
    relationships.push({ patientId: Number(relation.patientId), type: relation.type });
  }

  return {
    name,
    gender,
    birthDate,
    email: value.email===undefined?undefined:email,
    address: optionalFields.address ?? null,
    phone: optionalFields.phone ?? null,
    category: optionalFields.category ?? null,
    birthPlace: optionalFields.birthPlace ?? null,
    entityCode: Number(entityCode),
    profession: optionalFields.profession ?? null,
    maritalStatus: optionalFields.maritalStatus ?? null,
    antecedent: optionalFields.antecedent ?? null,
    relationships,
    fingerprintTemplate: value.fingerprintTemplate as string | null | undefined,
    fingerprintConsent: value.fingerprintConsent === true,
  };
}

function decodeFingerprintTemplate(value: unknown): Buffer | null {
  if (
    typeof value !== "string" ||
    value.length > 140_000 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) return null;
  const decoded = Buffer.from(value, "base64");
  return decoded.length > 0 && decoded.length <= 100_000 && decoded.toString("base64") === value
    ? decoded
    : null;
}

function encryptFingerprintTemplate(template: Buffer): { encrypted: Buffer; digest: Buffer } | null {
  if (!biometricEncryptionKey || !/^[a-fA-F0-9]{64}$/.test(biometricEncryptionKey)) return null;
  const key = Buffer.from(biometricEncryptionKey, "hex");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([nonce, cipher.update(template), cipher.final(), cipher.getAuthTag()]);
  const digest = createHmac("sha256", key).update("eclinic-fingerprint-index:").update(template).digest();
  return { encrypted, digest };
}

function fingerprintDigest(template: Buffer): Buffer | null {
  if (!biometricEncryptionKey || !/^[a-fA-F0-9]{64}$/.test(biometricEncryptionKey)) return null;
  return createHmac("sha256", Buffer.from(biometricEncryptionKey, "hex"))
    .update("eclinic-fingerprint-index:")
    .update(template)
    .digest();
}

function inverseRelation(type: PatientRelationType): PatientRelationType {
  return type === "parent" ? "child" : type === "child" ? "parent" : "spouse";
}

function relationPathExists(children: Map<number, number[]>, start: number, target: number): boolean {
  const pending = [start];
  const visited = new Set<number>();
  while (pending.length) {
    const current = pending.pop();
    if (current === undefined || visited.has(current)) continue;
    if (current === target) return true;
    visited.add(current);
    pending.push(...(children.get(current) ?? []));
  }
  return false;
}

function clinicProfile(row: ClinicProfileRow) {
  return {
    id: row.id,
    name: row.name,
    nationalId: row.national_id,
    rccm: row.rccm,
    taxNumber: row.tax_number,
    phone: row.phone,
    address: row.address,
    logoData: row.logo_data,
  };
}

function validLogoData(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || value.length > 1_400_000) return false;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const data = Buffer.from(match[2], "base64");
  if (data.length === 0 || data.length > 1_000_000) return false;
  if (match[1] === "png") return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (match[1] === "jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9;
  return data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP";
}

function isAuthClaims(value: unknown): value is AuthClaims {
  return isRecord(value)
    && typeof value.sub === "string"
    && typeof value.clinicId === "string"
    && (value.role === "clinic_admin" || value.role === "clinic_user");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maxLength ? normalized : null;
}

function optionalStringField(value: unknown, maxLength: number): string | null | undefined {
  if (value === null || value === "") return null;
  return stringField(value, maxLength) ?? undefined;
}

function isValidEmail(email: string): boolean {
  const isPrintableAscii = [...email].every((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && codePoint >= 33 && codePoint <= 126;
  });
  return isPrintableAscii
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && Buffer.byteLength(email, "utf8") <= 254;
}

function issueSession(user: { id: number; clinicId: number; role: UserRole }, response: Response): void {
  const token = jwt.sign(
    { clinicId: String(user.clinicId), role: user.role },
    jwtSecret as string,
    { subject: String(user.id), expiresIn: "8h" },
  );
  response.cookie(sessionCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: sessionLifetimeMs,
    path: "/",
  });
}

function clearSession(response: Response): void {
  response.clearCookie(sessionCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });
}

function readClaims(token: unknown): AuthClaims | null {
  if (typeof token !== "string") return null;
  try {
    const decoded = jwt.verify(token, jwtSecret as string);
    if (
      typeof decoded === "string" ||
      typeof decoded.sub !== "string" ||
      typeof decoded.clinicId !== "string" ||
      (decoded.role !== "clinic_admin" && decoded.role !== "clinic_user")
    ) return null;
    return { sub: decoded.sub, clinicId: decoded.clinicId, role: decoded.role };
  } catch {
    return null;
  }
}

function userPermissions(role: UserRole, permissions: unknown, roleIds:readonly ClinicTeamRoleId[]=[]): AccessPermissions {
  if (role === "clinic_admin") return fullAccessPermissions();
  return combineClinicPermissions(parseAccessPermissions(permissions) ?? emptyAccessPermissions(),roleIds);
}

function requirePermission(module: AccessModuleId, action: AccessAction) {
  return (_request: Request, response: Response, next: NextFunction): void => {
    const claims: unknown = response.locals.auth;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    const permissions = response.locals.permissions as AccessPermissions | undefined;
    if (!permissions?.[module]?.[action]) {
      response.status(403).json({ error: { code: "permission_denied" } });
      return;
    }
    next();
  };
}

function requirePatientDirectoryRead(_request: Request, response: Response, next: NextFunction): void {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  const permissions = response.locals.permissions as AccessPermissions | undefined;
  const linkedDoctorId = claims.role === "clinic_user"
    && Number.isSafeInteger(response.locals.doctorId)
    && Number(response.locals.doctorId) > 0
    ? Number(response.locals.doctorId)
    : null;
  const canReadPatients = permissions?.patients.read === true;
  const canReadAssignedPatients = linkedDoctorId !== null && permissions?.consultation.read === true;
  if (!canReadPatients && !canReadAssignedPatients) {
    response.status(403).json({ error: { code: "permission_denied" } });
    return;
  }
  response.locals.patientDirectoryDoctorId = linkedDoctorId;
  next();
}

function requireClinicAdmin(_request: Request, response: Response, next: NextFunction): void {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (claims.role !== "clinic_admin") {
    response.status(403).json({ error: { code: "permission_denied" } });
    return;
  }
  next();
}

function doctorIdField(value: unknown): number | null | undefined {
  if (value === null) return null;
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : undefined;
}

async function assertDoctorAssignment(
  connection: PoolConnection,
  clinicId: number,
  doctorId: number | null,
  excludeUserId?: number,
): Promise<void> {
  if (doctorId === null) return;
  const [doctors] = await connection.execute<RowDataPacket[]>(
    "SELECT idmed FROM medecin WHERE idmed = ? LIMIT 1 FOR UPDATE",
    [doctorId],
  );
  if (!doctors.length) throw Object.assign(new Error("doctor_not_found"), { statusCode: 404 });
  const excludeQuery = excludeUserId === undefined ? "" : " AND id <> ?";
  const params: number[] = [clinicId, doctorId];
  if (excludeUserId !== undefined) params.push(excludeUserId);
  const [linkedUsers] = await connection.execute<RowDataPacket[]>(
    `SELECT id FROM users WHERE clinic_id = ? AND doctor_id = ?${excludeQuery} LIMIT 1 FOR UPDATE`,
    params,
  );
  if (linkedUsers.length) throw Object.assign(new Error("doctor_already_linked"), { statusCode: 409 });
}

async function writeAccountService(c:PoolConnection,clinicId:number,userId:number,value:unknown){
 if(value===undefined)return;
 if(value===null){await c.execute('DELETE FROM clinic_user_primary_service WHERE user_id=?',[userId]);return;}
 if(!Number.isSafeInteger(value)||Number(value)<1)throw Object.assign(new Error('invalid_service'),{statusCode:400});
 const [rows]=await c.execute<RowDataPacket[]>('SELECT idSpec FROM specialite WHERE idSpec=? AND (clinic_id=? OR clinic_id IS NULL) FOR UPDATE',[Number(value),clinicId]);
 if(!rows.length)throw Object.assign(new Error('invalid_service'),{statusCode:400});
 await c.execute('INSERT INTO clinic_user_primary_service(user_id,service_id) VALUES(?,?) ON DUPLICATE KEY UPDATE service_id=VALUES(service_id)',[userId,Number(value)]);
}

function invitationTokenHash(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

function emailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

async function sendClinicInvitation(email: string, name: string, token: string): Promise<void> {
  if (!mailTransport || !mailFrom) {
    throw Object.assign(new Error("invitation_mail_not_configured"), { code: "invitation_mail_not_configured" });
  }
  const baseUrl = process.env.APP_BASE_URL ?? "http://127.0.0.1:5173";
  const invitationUrl = new URL("/", baseUrl);
  invitationUrl.searchParams.set("invitation", token);
  const safeName = emailHtml(name);
  await mailTransport.sendMail({
    from: mailFrom,
    to: email,
    subject: "Votre accès à eClinic",
    text: `Bonjour ${name},\n\nUn administrateur de votre clinique vous invite à accéder à eClinic. Définissez votre mot de passe via ce lien, valable 24 heures :\n${invitationUrl.toString()}\n\nSi vous n’attendiez pas cette invitation, ignorez ce message.`,
    html: `<p>Bonjour ${safeName},</p><p>Un administrateur de votre clinique vous invite à accéder à eClinic. Choisissez votre mot de passe à l’aide du lien ci-dessous. Il est valable 24 heures.</p><p><a href="${emailHtml(invitationUrl.toString())}">Accepter l’invitation</a></p><p>Si vous n’attendiez pas cette invitation, ignorez ce message.</p>`,
  });
}

async function requireAuth(request: Request, response: Response, next: NextFunction): Promise<void> {
  const claims = readClaims(request.cookies[sessionCookie]);
  if (!claims) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT c.status, u.role, u.account_status, u.permissions, u.doctor_id FROM users u
       INNER JOIN clinics c ON c.id = u.clinic_id
       WHERE u.id = ? AND u.clinic_id = ? LIMIT 1`,
      [claims.sub, claims.clinicId],
    );
    if (
      rows[0]?.status !== "active" ||
      rows[0]?.account_status !== "active" ||
      rows[0]?.role !== claims.role
    ) {
      clearSession(response);
      response.status(403).json({
        error: {
          code: rows[0]?.status === "pending"
            ? "account_pending"
            : rows[0]?.account_status === "invited"
              ? "invitation_pending"
              : "account_suspended",
        },
      });
      return;
    }
    const subscription = await getSubscription(Number(claims.clinicId));
    if (!subscription || subscription.state !== "active") {
      response.status(403).json({ error: { code: !subscription ? "subscription_required" : "subscription_" + subscription.state } });
      return;
    }
    response.locals.subscription = subscription;
    response.locals.auth = claims;
    const roleIds=claims.role==="clinic_user"?await assignedClinicRoles(Number(claims.clinicId),Number(claims.sub)):[];
    response.locals.roleIds=roleIds;
    response.locals.permissions = subscriptionPermissions(userPermissions(claims.role, rows[0].permissions,roleIds), subscription);
    response.locals.doctorId = rows[0].doctor_id === null ? null : Number(rows[0].doctor_id);
    next();
  } catch (error) {
    next(error);
  }
}

function clearSuperAdminSession(response: Response): void {
  response.clearCookie(superAdminCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });
}

function issueSuperAdminSession(admin: NonNullable<Awaited<ReturnType<typeof getSuperAdmin>>>, response: Response): void {
  const token = jwt.sign({ role: "super_admin", version: admin.session_version }, jwtSecret as string, {
    subject: admin.email,
    expiresIn: "8h",
  });
  response.cookie(superAdminCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: sessionLifetimeMs,
    path: "/",
  });
  response.json({ role: "super_admin", email: admin.email });
}

async function requireSuperAdmin(request: Request, response: Response, next: NextFunction): Promise<void> {
  const token: unknown = request.cookies[superAdminCookie];
  if (typeof token !== "string") {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const decoded = jwt.verify(token, jwtSecret as string);
    const admin = await getSuperAdmin();
    if (
      !admin ||
      typeof decoded === "string" ||
      decoded.role !== "super_admin" ||
      decoded.sub !== admin?.email ||
      decoded.version !== admin?.session_version
    ) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    response.locals.superAdminEmail = admin!.email;
    next();
  } catch {
    response.status(401).json({ error: { code: "unauthenticated" } });
  }
}

registerSupport(app,requireAuth,requireSuperAdmin);
registerLabCriticalCareRoutes(app,requireAuth,requirePermission('consultation','read'),requirePermission('consultation','update'),requireLinkedDoctor);
registerClinicalDiagnosesRoutes(app,{auth:requireAuth,read:requirePermission('consultation','read'),update:requirePermission('consultation','update'),linked:requireLinkedDoctor,report:requirePermission('consultationReport','read')});
registerConsultedPatientsRoutes(app,{auth:requireAuth,read:requirePermission('consultation','read'),write:requirePermission('consultation','update'),linked:requireLinkedDoctor});
registerLabReferenceRoutes(app,requireAuth,requirePermission("examResults","read"),requirePermission("examResults","update"));
registerMedicineStockRoutes(app,{auth:requireAuth,stockRead:requirePermission("pharmacyDelivery","read"),read:requirePermission("medicineStock","read"),create:requirePermission("medicineStock","create"),update:requirePermission("medicineStock","update"),remove:requirePermission("medicineStock","delete")});
registerMedicineLocationRoutes(app,{auth:requireAuth,read:requirePermission("medicineStock","read"),create:requirePermission("medicineStock","create"),update:requirePermission("medicineStock","update"),admin:requireClinicAdmin,stockRead:requirePermission("pharmacyDelivery","read")});
registerDoctorServiceRoutes(app,{auth:requireAuth,admin:requireClinicAdmin,consult:requirePermission("consultation","read"),linked:requireLinkedDoctor});
registerCompanyBillingRoutes(app,{auth:requireAuth,admin:requireClinicAdmin,read:requirePermission("invoicePayment","read"),pay:requirePermission("invoicePayment","update"),remove:requirePermission("invoicePayment","delete")});
registerAutomaticBillingRoutes(app,{auth:requireAuth,read:requirePermission("invoicePayment","read"),write:requirePermission("invoicePayment","create")});
registerClinicSettingsRoutes(app,{auth:requireAuth,admin:requireClinicAdmin});
registerExamReferralRoutes(app, { auth: requireAuth, recommend: requirePermission("examRecommendation", "create"), linkedDoctor: requireLinkedDoctor, invoiceWrite: requirePermission("invoicePayment", "create") });

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.get("/api/notifications/tasks", requireAuth, async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  const permissions = response.locals.permissions as AccessPermissions | undefined;
  const canRead = (module: AccessModuleId) =>
    permissions !== undefined && hasModuleAccess(permissions, module, "read");
  const clinicId = Number(claims.clinicId);
  const doctorId = response.locals.doctorId === null ? null : Number(response.locals.doctorId);
  const doctorConsultationTasks = claims.role === "clinic_user"
    && doctorId !== null
    && canRead("consultation");
  const tasks: {
    id: string;
    kind: "consultation" | "appointment" | "invitation" | "vitals" | "pharmacy";
    count: number;
    view: "consultation" | "appointments" | "users" | "vitalsIntake" | "pharmacyDelivery";
    time?: string;
    patientName?: string;
    reason?: string;
  }[] = [];

  try {
    if (canRead("vitalsIntake")) {
      const [rows] = await pool.execute<RowDataPacket[]>("SELECT COUNT(*) AS task_count FROM vitals_intake_requests WHERE clinic_id=? AND status='pending'", [clinicId]);
      const count = Number(rows[0]?.task_count ?? 0);
      if (count > 0) tasks.push({ id: "vitals:pending", kind: "vitals", count, view: "vitalsIntake" });
    }
    if (canRead("pharmacyDelivery")) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS task_count
         FROM tcommande tc INNER JOIN tligne_commande tl ON tl.num_cde=tc.num_cde
         INNER JOIN consultation c ON c.IDCons=tc.IDCons AND c.clinic_id=?
         LEFT JOIN pharmacy_delivery_events ev ON ev.id=(SELECT MAX(ev2.id) FROM pharmacy_delivery_events ev2 WHERE ev2.clinic_id=c.clinic_id AND ev2.line_item=tl.item)
         WHERE tc.statutPres='1' AND (ev.event_type IS NULL OR ev.event_type='not_delivered') AND COALESCE(tl.subtitution, '')=''`,
        [clinicId],
      );
      const count = Number(rows[0]?.task_count ?? 0);
      if (count > 0) tasks.push({ id: "pharmacy:pending", kind: "pharmacy", count, view: "pharmacyDelivery" });
    }
    if (doctorConsultationTasks) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT r.IDRDV, TIME_FORMAT(r.HeureRDV, '%H:%i') AS appointment_time,
                p.NomPat, r.motifRDV
         FROM rendezvous r
         INNER JOIN patient p ON p.clinic_id = r.clinic_id AND p.IdPat = r.IdPat
         INNER JOIN medecin assigned_doctor ON assigned_doctor.idmed = r.idmed
         INNER JOIN medecin linked_doctor ON linked_doctor.idmed = ?
         WHERE r.clinic_id = ? AND r.DateRDV = CURRENT_DATE
           AND (r.idmed = ? OR assigned_doctor.idspec = linked_doctor.idspec OR ${extraServiceSql("r.clinic_id","assigned_doctor.idspec","linked_doctor.idmed")})
           AND r.StatutRDV IN ('scheduled', 'confirmed')
           AND NOT EXISTS (
             SELECT 1 FROM consultation c
             WHERE c.clinic_id = r.clinic_id AND c.IDRDV = r.IDRDV
           )
         ORDER BY r.HeureRDV, r.IDRDV
         LIMIT 50`,
        [doctorId, clinicId, doctorId],
      );
      for (const row of rows) {
        tasks.push({
          id: `consultation:${Number(row.IDRDV)}`,
          kind: "consultation",
          count: 1,
          view: "consultation",
          time: String(row.appointment_time),
          patientName: String(row.NomPat),
          reason: String(row.motifRDV),
        });
      }
    }

    if (canRead("appointments") && !doctorConsultationTasks) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS task_count,
                MIN(TIME_FORMAT(r.HeureRDV, '%H:%i')) AS next_time
         FROM rendezvous r
         WHERE r.clinic_id = ? AND r.DateRDV = CURRENT_DATE
           AND r.StatutRDV IN ('scheduled', 'confirmed')`,
        [clinicId],
      );
      const count = Number(rows[0]?.task_count ?? 0);
      if (count > 0) {
        tasks.push({
          id: "appointments:today",
          kind: "appointment",
          count,
          view: "appointments",
          time: String(rows[0].next_time),
        });
      }
    }

    if (claims.role === "clinic_admin") {
      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) AS task_count FROM users WHERE clinic_id = ? AND role = 'clinic_user' AND account_status = 'invited'",
        [clinicId],
      );
      const count = Number(rows[0]?.task_count ?? 0);
      if (count > 0) {
        tasks.push({
          id: "invitations:pending",
          kind: "invitation",
          count,
          view: "users",
        });
      }
    }

    response.json({ tasks });
  } catch (error) {
    next(error);
  }
});

registerPublicContact(app,mailTransport,mailFrom,pool);
registerContactAdministration(app,requireSuperAdmin,pool,mailTransport,mailFrom);
registerRegistrationRoutes(app,{db:pool,limit:authRateLimit,mail:mailTransport,from:mailFrom,baseUrl:process.env.APP_BASE_URL??(process.env.NODE_ENV==="production"?"https://hospelyvia.chlagrace-fogra.com":"http://127.0.0.1:5173"),ensureTrial});

app.post("/api/auth/login", authRateLimit, async (request, response, next) => {
  const body: unknown = request.body;
  if (!isRecord(body)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const emailValue = stringField(body.email, 254);
  const password = typeof body.password === "string" ? body.password : "";
  const email = emailValue?.toLocaleLowerCase("en-US") ?? "";
  if (!emailValue || !isValidEmail(email) || password.length === 0 || Buffer.byteLength(password, "utf8") > 72) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }

  try {
    const admin = await getSuperAdmin();
    if (admin && admin.email === email) {
      adminAuthRateLimit(request, response, (error?: unknown) => {
        if (error) { next(error); return; }
        void (async () => {
          if (!(await bcrypt.compare(password, admin.password_hash))) {
            response.status(401).json({ error: { code: "invalid_credentials" } });
            return;
          }
          issueSuperAdminSession(admin, response);
        })().catch(next);
      });
      return;
    }

    const [rows] = await pool.execute<UserWithClinicRow[]>(
      `SELECT u.id, u.name, u.email, u.password_hash, u.clinic_id, u.role,
              u.account_status, u.permissions, u.doctor_id,
              c.name AS clinic_name, c.status AS clinic_status
       FROM users u
       INNER JOIN clinics c ON c.id = u.clinic_id
       WHERE u.email = ? AND u.role IN ('clinic_admin', 'clinic_user')
       LIMIT 1`,
      [email],
    );
    const user = rows[0];
    if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      response.status(401).json({ error: { code: "invalid_credentials" } });
      return;
    }
    const [registration] = await pool.execute<RowDataPacket[]>("SELECT requested_plan,verified_at FROM clinic_registrations WHERE user_id=?",[user.id]);
    if(registration[0]?.requested_plan==="trial"&&!registration[0].verified_at){response.status(403).json({error:{code:"email_confirmation_required"}});return;}
    if (user.account_status === "invited") {
      response.status(403).json({ error: { code: "invitation_pending" } });
      return;
    }
    if (user.account_status === "disabled") {
      response.status(403).json({ error: { code: "account_suspended" } });
      return;
    }
    if (user.clinic_status === "pending") {
      response.status(403).json({ error: { code: "account_pending" } });
      return;
    }
    if (user.clinic_status === "suspended") {
      response.status(403).json({ error: { code: "account_suspended" } });
      return;
    }

    const subscription = await getSubscription(user.clinic_id);
    if (!subscription || subscription.state !== "active") {
      response.status(403).json({ error: { code: !subscription ? "subscription_required" : "subscription_" + subscription.state } });
      return;
    }
    const roleIds=user.role==="clinic_user"?await assignedClinicRoles(Number(user.clinic_id),Number(user.id)):[];
    issueSession({ id: user.id, clinicId: user.clinic_id, role: user.role }, response);
    response.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        roleIds,
        permissions: subscriptionPermissions(userPermissions(user.role, user.permissions,roleIds), subscription),
        doctorId: user.doctor_id === null ? null : Number(user.doctor_id),
      },
      clinic: await getClinicProfile(user.clinic_id),
      subscription,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/accept-invitation", invitationRateLimit, async (request, response, next) => {
  const body: unknown = request.body;
  const token = isRecord(body) && typeof body.token === "string" ? body.token : "";
  const password = isRecord(body) && typeof body.password === "string" ? body.password : "";
  if (
    !/^[A-Za-z0-9_-]{40,50}$/.test(token) ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT u.id, u.name, u.email, u.clinic_id, u.permissions, u.doctor_id,
              c.status AS clinic_status
       FROM clinic_user_invitations i
       INNER JOIN users u ON u.id = i.user_id
       INNER JOIN clinics c ON c.id = u.clinic_id
       WHERE i.token_hash = ? AND i.expires_at > CURRENT_TIMESTAMP
         AND u.role = 'clinic_user' AND u.account_status = 'invited'
       LIMIT 1 FOR UPDATE`,
      [invitationTokenHash(token)],
    );
    const invitedUser = rows[0];
    if (!invitedUser || invitedUser.clinic_status !== "active") {
      await connection.rollback();
      response.status(400).json({ error: { code: "invitation_invalid_or_expired" } });
      return;
    }
    const subscription = await getSubscription(Number(invitedUser.clinic_id));
    if (!subscription || subscription.state !== "active") {
      await connection.rollback();
      response.status(403).json({ error: { code: !subscription ? "subscription_required" : "subscription_" + subscription.state } });
      return;
    }
    const roleIds=await assignedClinicRoles(Number(invitedUser.clinic_id),Number(invitedUser.id),connection);
    const passwordHash = await bcrypt.hash(password, 12);
    await connection.execute<ResultSetHeader>(
      "UPDATE users SET password_hash = ?, account_status = 'active' WHERE id = ? AND clinic_id = ?",
      [passwordHash, invitedUser.id, invitedUser.clinic_id],
    );
    await connection.execute<ResultSetHeader>(
      "DELETE FROM clinic_user_invitations WHERE user_id = ?",
      [invitedUser.id],
    );
    await connection.commit();
    issueSession({ id: Number(invitedUser.id), clinicId: Number(invitedUser.clinic_id), role: "clinic_user" }, response);
    response.json({
      user: {
        id: Number(invitedUser.id),
        name: String(invitedUser.name),
        email: String(invitedUser.email),
        role: "clinic_user",
        roleIds,
        permissions: subscriptionPermissions(userPermissions("clinic_user", invitedUser.permissions,roleIds), subscription),
        doctorId: invitedUser.doctor_id === null ? null : Number(invitedUser.doctor_id),
      },
      clinic: await getClinicProfile(Number(invitedUser.clinic_id)),
      subscription,
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.post("/api/super-admin/login", adminAuthRateLimit, async (request, response, next) => {
  const body: unknown = request.body;
  if (!isRecord(body)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const email = typeof body.email === "string" ? body.email.trim().toLocaleLowerCase("en-US") : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (email.length > 254 || Buffer.byteLength(password, "utf8") > 72) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const admin = await getSuperAdmin();
    if (!admin) {
      response.status(503).json({ error: { code: "admin_not_configured" } });
      return;
    }
    const superAdminEmail = admin.email;
    const validPassword = await bcrypt.compare(password, admin.password_hash);
    if (email !== superAdminEmail || !validPassword) {
      response.status(401).json({ error: { code: "invalid_credentials" } });
      return;
    }
    issueSuperAdminSession(admin, response);
  } catch (error) {
    next(error);
  }
});

app.get("/api/super-admin/session", requireSuperAdmin, (request, response) => {
  response.json({ email: response.locals.superAdminEmail });
});

app.post("/api/super-admin/logout", (_request, response) => {
  clearSuperAdminSession(response);
  response.status(204).end();
});

app.post("/api/super-admin/clinics", requireSuperAdmin, async (request, response, next) => {
  const body: unknown = request.body;
  if (!isRecord(body)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const name = stringField(body.clinicName, 160);
  const adminName = stringField(body.adminName, 140);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const nationalId = optionalStringField(body.nationalId ?? null, 80);
  const rccm = optionalStringField(body.rccm ?? null, 80);
  const taxNumber = optionalStringField(body.taxNumber ?? null, 80);
  const phone = optionalStringField(body.phone ?? null, 40);
  const address = optionalStringField(body.address ?? null, 255);
  const logoData = body.logoData ?? null;
  const status = body.status;
  const subscription = parseSubscriptionInput(body.subscription);
  if (!name || !adminName || email.length > 254 || !isValidEmail(email) || password.length < 12 || Buffer.byteLength(password, "utf8") > 72 ||
      [nationalId, rccm, taxNumber, phone, address].some(value => value === undefined) || !validLogoData(logoData) ||
      (status !== "active" && status !== "pending") || !subscription) {
    response.status(400).json({ error: { code: "invalid_input" } }); return;
  }
  const connection = await pool.getConnection();
  try {
    const hash = await bcrypt.hash(password, 12);
    await connection.beginTransaction();
    const [configs] = await connection.execute<RowDataPacket[]>("SELECT * FROM subscription_plans WHERE id = ? LOCK IN SHARE MODE", [subscription.plan]);
    if (!configs.length || !parseSubscriptionInput(body.subscription, planConfigFromRow(configs[0]).modules)) {
      await connection.rollback(); response.status(400).json({ error: { code: "invalid_subscription" } }); return;
    }
    const actor = response.locals.superAdminEmail;
    const [clinic] = await connection.execute<ResultSetHeader>(
      "INSERT INTO clinics (name,national_id,rccm,tax_number,phone,address,logo_data,status,reviewed_at,reviewed_by) VALUES (?,?,?,?,?,?,?,?,IF(?='active',CURRENT_TIMESTAMP,NULL),?)",
      [name,nationalId,rccm,taxNumber,phone,address,logoData,status,status,status === "active" ? actor : null]);
    await connection.execute("INSERT INTO users (clinic_id,name,email,password_hash,role,account_status) VALUES (?,?,?,?,'clinic_admin','active')", [clinic.insertId,adminName,email,hash]);
    await connection.execute("INSERT INTO entite (clinic_id,nom_entite) VALUES (?, 'Privé')", [clinic.insertId]);
    await writeSubscription(connection, clinic.insertId, { ...subscription, note: "Création de la clinique par le super administrateur" }, actor);
    await connection.commit();
    response.status(201).json({ id: clinic.insertId, name, status });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") { response.status(409).json({ error: { code: "email_exists" } }); return; }
    next(error);
  } finally { connection.release(); }
});

app.get("/api/super-admin/clinics/:id/profile", requireSuperAdmin, async (request, response, next) => {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [rows] = await pool.execute<ClinicProfileRow[]>("SELECT id,name,national_id,rccm,tax_number,phone,address,logo_data FROM clinics WHERE id=?", [id]);
    if (!rows.length) { response.status(404).json({ error: { code: "clinic_not_found" } }); return; }
    response.json({ clinic: clinicProfile(rows[0]) });
  } catch (error) { next(error); }
});

app.put("/api/super-admin/clinics/:id/profile", requireSuperAdmin, async (request, response, next) => {
  const id = Number(request.params.id);
  const body: unknown = request.body;
  if (!Number.isSafeInteger(id) || id <= 0 || !isRecord(body) || !isRecord(body.original)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const name = stringField(body.name, 160);
  const nationalId = optionalStringField(body.nationalId, 80);
  const rccm = optionalStringField(body.rccm, 80);
  const taxNumber = optionalStringField(body.taxNumber, 80);
  const phone = optionalStringField(body.phone, 40);
  const address = optionalStringField(body.address, 255);
  if (!name || nationalId === undefined || rccm === undefined || taxNumber === undefined || phone === undefined || address === undefined || !validLogoData(body.logoData)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<ClinicProfileRow[]>("SELECT id,name,national_id,rccm,tax_number,phone,address,logo_data FROM clinics WHERE id=? FOR UPDATE", [id]);
    if (!rows.length) { await connection.rollback(); response.status(404).json({ error: { code: "clinic_not_found" } }); return; }
    const current = clinicProfile(rows[0]);
    const original = body.original;
    if (Object.entries(current).some(([key,value]) => original[key] !== value)) { await connection.rollback(); response.status(409).json({ error: { code: "clinic_profile_changed" } }); return; }
    await connection.execute("UPDATE clinics SET name=?,national_id=?,rccm=?,tax_number=?,phone=?,address=?,logo_data=? WHERE id=?", [name,nationalId,rccm,taxNumber,phone,address,body.logoData,id]);
    await connection.commit();
    response.json({ clinic: { id,name,nationalId,rccm,taxNumber,phone,address,logoData:body.logoData } });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

app.get("/api/public/subscription-plans", async (_request, response, next) => {
  try {
    const plans = await getPlanConfigs();
    response.set("Cache-Control", "no-store");
    response.json({ plans: plans.map(({ id, modules, priceUsd, billingPeriod }) => ({ id, modules, priceUsd, billingPeriod })) });
  } catch (error) { next(error); }
});

app.get("/api/clinic/subscription", requireAuth, requireClinicAdmin, async (_request, response, next) => {
  const claims = response.locals.auth as AuthClaims;
  try {
    const subscription = response.locals.subscription;
    const [rows] = await pool.execute<RowDataPacket[]>("SELECT id,plan,DATE_FORMAT(starts_on,'%Y-%m-%d') AS starts_on,DATE_FORMAT(ends_on,'%Y-%m-%d') AS ends_on,status,modules,created_at AS updated_at FROM clinic_subscription_events WHERE clinic_id=? ORDER BY id DESC LIMIT 20", [Number(claims.clinicId)]);
    response.set("Cache-Control", "private, no-store");
    response.json({ subscription, progress: subscriptionProgress(subscription), history: rows.map(row => {
      const event = subscriptionFromRow(row);
      return { id: Number(row.id), plan: event.plan, startsOn: event.startsOn, endsOn: event.endsOn, status: event.status, modules: event.modules, updatedAt: event.updatedAt };
    }) });
  } catch (error) { next(error); }
});

app.get("/api/super-admin/subscription-plans", requireSuperAdmin, async (_request, response, next) => {
  try { response.json({ plans: await getPlanConfigs() }); } catch (error) { next(error); }
});

app.put("/api/super-admin/subscription-plans/:plan", requireSuperAdmin, async (request, response, next) => {
  const plan = request.params.plan as SubscriptionPlan;
  const input = parsePlanConfigInput(request.body);
  if (!subscriptionPlans.some(item => item.id === plan) || !input || (plan === "trial" && (input.priceUsd !== "0.00" || input.billingPeriod !== "subscription"))) { response.status(400).json({ error: { code: "invalid_plan_config" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>("SELECT * FROM subscription_plans WHERE id = ? FOR UPDATE", [plan]);
    if (!rows.length) { await connection.rollback(); response.status(404).json({ error: { code: "plan_not_found" } }); return; }
    const previous = planConfigFromRow(rows[0]);
    if (previous.version !== input.version) { await connection.rollback(); response.status(409).json({ error: { code: "plan_config_changed" } }); return; }
    await connection.execute("UPDATE subscription_plans SET modules=?, price_usd=?, billing_period=?, version=version+1, updated_by=? WHERE id=?", [JSON.stringify(input.modules), input.priceUsd, input.billingPeriod, response.locals.superAdminEmail, plan]);
    await connection.execute("INSERT INTO subscription_plan_events (plan, modules, price_usd, billing_period, version, updated_by) VALUES (?, ?, ?, ?, ?, ?)", [plan, JSON.stringify(input.modules), input.priceUsd, input.billingPeriod, input.version + 1, response.locals.superAdminEmail]);
    const [subscriptions] = await connection.execute<RowDataPacket[]>("SELECT clinic_id, plan, DATE_FORMAT(starts_on,'%Y-%m-%d') AS starts_on, DATE_FORMAT(ends_on,'%Y-%m-%d') AS ends_on, status, modules, updated_by, updated_at FROM clinic_subscriptions WHERE plan=? FOR UPDATE", [plan]);
    for (const row of subscriptions) {
      const current = subscriptionFromRow(row);
      const inheritsAll = current.modules.length === previous.modules.length && previous.modules.every(module => current.modules.includes(module));
      const modules = plan === "trial" || inheritsAll ? input.modules : current.modules.filter(module => input.modules.includes(module));
      await writeSubscription(connection, Number(row.clinic_id), { ...current, modules, note: "Mise à jour de l’offre : modules et tarif USD" }, response.locals.superAdminEmail);
    }
    await connection.commit();
    response.json({ plan: await getPlanConfig(plan), affectedClinics: subscriptions.length });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

app.get("/api/super-admin/clinics", requireSuperAdmin, async (request, response, next) => {
  const query = typeof request.query.q === "string" ? request.query.q.trim() : "";
  if (query.length > 160) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT c.id, c.name, c.status, c.created_at, c.reviewed_at, c.reviewed_by,
              u.name AS admin_name, u.email AS admin_email, r.requested_plan, r.verified_at AS registration_verified_at
       FROM clinics c
       LEFT JOIN users u ON u.clinic_id = c.id AND u.role = 'clinic_admin'
       LEFT JOIN clinic_registrations r ON r.clinic_id=c.id
       WHERE (? = '' OR LOCATE(?, c.name) > 0 OR CAST(c.id AS CHAR) = ? OR LOCATE(?, CONVERT(COALESCE(u.email, '') USING utf8mb4)) > 0 OR LOCATE(?, COALESCE(u.name, '')) > 0)
       ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
                c.created_at DESC
       LIMIT 500`,
      [query, query, query, query, query],
    );
    response.json({
      clinics: await Promise.all(rows.map(async (clinic) => ({
        id: Number(clinic.id),
        name: clinic.name,
        status: clinic.status,
        createdAt: clinic.created_at,
        reviewedAt: clinic.reviewed_at,
        reviewedBy: clinic.reviewed_by,
        adminName: clinic.admin_name,
        adminEmail: clinic.admin_email,
        requestedPlan: clinic.requested_plan??null, emailConfirmed: Boolean(clinic.registration_verified_at),
        subscription: await getSubscription(Number(clinic.id)),
      }))),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/super-admin/clinics/:id/status", requireSuperAdmin, async (request, response, next) => {
  const clinicIdText = typeof request.params.id === "string" ? request.params.id : "";
  const body: unknown = request.body;
  const status = isRecord(body) ? body.status : undefined;
  const clinicId = /^\d+$/.test(clinicIdText) ? Number(clinicIdText) : Number.NaN;
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0 || (status !== "active" && status !== "suspended")) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [clinics] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinics WHERE id = ? FOR UPDATE", [clinicId]);
    if (!clinics.length) { await connection.rollback(); response.status(404).json({ error: { code: "clinic_not_found" } }); return; }
    await connection.execute("UPDATE clinics SET status = ?, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = ? WHERE id = ?", [status, response.locals.superAdminEmail, clinicId]);
    if(status==="active"){
      const [registration]=await connection.execute<RowDataPacket[]>("SELECT requested_plan,verified_at FROM clinic_registrations WHERE clinic_id=? FOR UPDATE",[clinicId]);
      const entry=registration[0];
      if(entry?.requested_plan==='trial'&&!entry.verified_at){await connection.rollback();response.status(409).json({error:{code:'email_confirmation_required'}});return;}
      if(entry&&entry.requested_plan!=='trial'){
        const subscription=await getSubscription(clinicId);
        if(!subscription||subscription.plan!==entry.requested_plan||subscription.state!=='active'){await connection.rollback();response.status(409).json({error:{code:'registration_subscription_required'}});return;}
      }else await ensureTrial(connection,clinicId,response.locals.superAdminEmail);
    }
    await connection.commit();
    response.json({ id: clinicId, status });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

app.put("/api/super-admin/clinics/:id/subscription", requireSuperAdmin, async (request, response, next) => {
  const clinicId = Number(request.params.id);
  const input = parseSubscriptionInput(request.body);
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0 || !input) { response.status(400).json({ error: { code: "invalid_subscription" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [configs] = await connection.execute<RowDataPacket[]>("SELECT * FROM subscription_plans WHERE id = ? LOCK IN SHARE MODE", [input.plan]);
    const config = configs.length ? planConfigFromRow(configs[0]) : null;
    if (!config || !parseSubscriptionInput(request.body, config.modules)) { await connection.rollback(); response.status(400).json({ error: { code: "invalid_subscription" } }); return; }
    const [clinics] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinics WHERE id = ? FOR UPDATE", [clinicId]);
    if (!clinics.length) { await connection.rollback(); response.status(404).json({ error: { code: "clinic_not_found" } }); return; }
    await writeSubscription(connection, clinicId, input, response.locals.superAdminEmail);
    await connection.commit();
    response.json({ subscription: await getSubscription(clinicId) });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

app.get("/api/super-admin/clinics/:id/subscription/history", requireSuperAdmin, async (request, response, next) => {
  const clinicId = Number(request.params.id);
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT id, plan, DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on, DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on, status, modules, updated_by, created_at AS updated_at, note FROM clinic_subscription_events WHERE clinic_id = ? ORDER BY id DESC LIMIT 20", [clinicId]);
    response.json({ history: rows.map(row => ({ ...subscriptionFromRow(row), id: Number(row.id), note: row.note })) });
  } catch (error) { next(error); }
});

async function loadPatients(clinicId: number, doctorId?: number) {
  const assignedPatientFilter=doctorId===undefined?"":` AND ${patientServiceSql("p")}`;
  const [patientRows] = await pool.execute<RowDataPacket[]>(
    `SELECT p.IdPat, p.NomPat, p.SexePat,
            DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS DateNaisPat,
            p.AdressePat, p.TelephonePat, p.contact_email, p.categorie, p.Lieunais,
            p.code_entite, e.nom_entite, p.Profession, p.etatCivil, p.antecedent,
            p.idParent, (p.fingerprint_template IS NOT NULL) AS hasFingerprint,
            DATE_FORMAT(p.created_at, '%Y-%m-%dT%H:%i:%s') AS createdAt
     FROM patient p
     INNER JOIN entite e ON e.code_entite = p.code_entite AND e.clinic_id = p.clinic_id
     WHERE p.clinic_id = ?${assignedPatientFilter}
     ORDER BY p.created_at DESC, p.IdPat DESC`,
    doctorId === undefined ? [clinicId] : [clinicId, ...patientServiceParams(doctorId)],
  );
  const assignedRelationFilter=doctorId===undefined?"":` AND EXISTS(SELECT 1 FROM patient allowed_patient WHERE allowed_patient.clinic_id=r.clinic_id AND allowed_patient.IdPat=r.patient_id AND ${patientServiceSql("allowed_patient")}) AND EXISTS(SELECT 1 FROM patient allowed_related WHERE allowed_related.clinic_id=r.clinic_id AND allowed_related.IdPat=r.related_patient_id AND ${patientServiceSql("allowed_related")})`;
  const [relationRows] = await pool.execute<RowDataPacket[]>(
    `SELECT r.patient_id, r.related_patient_id, r.relation_type, p.NomPat AS related_name
     FROM patient_relations r
     INNER JOIN patient p ON p.IdPat = r.related_patient_id AND p.clinic_id = r.clinic_id
     WHERE r.clinic_id = ?${assignedRelationFilter}
     ORDER BY r.id`,
    doctorId === undefined ? [clinicId] : [clinicId,...patientServiceParams(doctorId),...patientServiceParams(doctorId)],
  );
  const relationsByPatient = new Map<number, { patientId: number; name: string; type: PatientRelationType }[]>();
  for (const relation of relationRows) {
    const patientId = Number(relation.patient_id);
    const relations = relationsByPatient.get(patientId) ?? [];
    relations.push({
      patientId: Number(relation.related_patient_id),
      name: String(relation.related_name),
      type: relation.relation_type as PatientRelationType,
    });
    relationsByPatient.set(patientId, relations);
  }
  return patientRows.map((patient) => ({
    id: Number(patient.IdPat),
    name: patient.NomPat,
    gender: patient.SexePat,
    birthDate: patient.DateNaisPat,
    email: patient.contact_email??null,
    address: patient.AdressePat,
    phone: patient.TelephonePat,
    category: patient.categorie,
    birthPlace: patient.Lieunais,
    entityCode: Number(patient.code_entite),
    entityName: patient.nom_entite,
    profession: patient.Profession,
    maritalStatus: patient.etatCivil,
    antecedent: patient.antecedent,
    parentId: patient.idParent === null ? null : Number(patient.idParent),
    hasFingerprint: Boolean(patient.hasFingerprint),
    createdAt: String(patient.createdAt),
    relationships: relationsByPatient.get(Number(patient.IdPat)) ?? [],
  }));
}

async function savePatient(
  connection: PoolConnection,
  clinicId: number,
  input: PatientInput,
  patientId?: number,
): Promise<number> {
  const [entities] = await connection.execute<RowDataPacket[]>(
    "SELECT code_entite FROM entite WHERE clinic_id = ? AND code_entite = ? LIMIT 1",
    [clinicId, input.entityCode],
  );
  if (!entities.length) throw Object.assign(new Error("invalid_entity"), { statusCode: 400 });

  const relationIds = input.relationships.map((relation) => relation.patientId);
  if (patientId !== undefined && relationIds.includes(patientId)) {
    throw Object.assign(new Error("invalid_relation"), { statusCode: 400 });
  }
  if (relationIds.length) {
    const placeholders = relationIds.map(() => "?").join(", ");
    const [relatedPatients] = await connection.execute<RowDataPacket[]>(
      `SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat IN (${placeholders})`,
      [clinicId, ...relationIds],
    );
    if (relatedPatients.length !== relationIds.length) {
      throw Object.assign(new Error("invalid_relation"), { statusCode: 400 });
    }
  }
  if (patientId !== undefined) {
    const [parentChildRows] = await connection.execute<RowDataPacket[]>(
      `SELECT patient_id, related_patient_id FROM patient_relations
       WHERE clinic_id = ? AND relation_type = 'child'`,
      [clinicId],
    );
    const children = new Map<number, number[]>();
    for (const edge of parentChildRows) {
      const parentId = Number(edge.patient_id);
      const childId = Number(edge.related_patient_id);
      if (parentId === patientId || childId === patientId) continue;
      const existingChildren = children.get(parentId) ?? [];
      existingChildren.push(childId);
      children.set(parentId, existingChildren);
    }
    for (const relation of input.relationships) {
      if (relation.type === "spouse") continue;
      const parentId = relation.type === "parent" ? relation.patientId : patientId;
      const childId = relation.type === "parent" ? patientId : relation.patientId;
      if (relationPathExists(children, childId, parentId)) {
        throw Object.assign(new Error("invalid_relation_cycle"), { statusCode: 400 });
      }
      const existingChildren = children.get(parentId) ?? [];
      existingChildren.push(childId);
      children.set(parentId, existingChildren);
    }
  }

  const template = input.fingerprintTemplate === undefined
    ? undefined
    : input.fingerprintTemplate === null
      ? null
      : decodeFingerprintTemplate(input.fingerprintTemplate);
  if (input.fingerprintTemplate !== undefined && input.fingerprintTemplate !== null && !template) {
    throw Object.assign(new Error("invalid_fingerprint_template"), { statusCode: 400 });
  }
  if (template && !input.fingerprintConsent) {
    throw Object.assign(new Error("fingerprint_consent_required"), { statusCode: 400 });
  }
  const encryptedFingerprint = template ? encryptFingerprintTemplate(template) : null;
  if (template && !encryptedFingerprint) {
    throw Object.assign(new Error("biometric_not_configured"), { statusCode: 503 });
  }

  const parentId = input.relationships.find((relation) => relation.type === "parent")?.patientId ?? null;
  const values = [
    input.name, input.gender, input.birthDate, input.address, input.phone,
    input.category, input.birthPlace, input.entityCode, input.profession,
    input.maritalStatus, input.antecedent, parentId,
  ];
  let savedPatientId = patientId;
  if (patientId === undefined) {
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO patient
       (clinic_id, NomPat, SexePat, DateNaisPat, AdressePat, TelephonePat, categorie,
        Lieunais, code_entite, Profession, etatCivil, antecedent, idParent,
       fingerprint_template, fingerprint_hash, fingerprint_consent, fingerprint_consent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(?, CURRENT_TIMESTAMP, NULL))`,
      [
        clinicId, ...values,
        encryptedFingerprint?.encrypted ?? null,
        encryptedFingerprint?.digest ?? null,
        input.fingerprintConsent && Boolean(template),
       input.fingerprintConsent && Boolean(template),
      ],
    );
    savedPatientId = Number(result.insertId);
  } else {
    const [existingPatients] = await connection.execute<RowDataPacket[]>(
      "SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1",
      [clinicId, patientId],
    );
    if (!existingPatients.length) throw Object.assign(new Error("patient_not_found"), { statusCode: 404 });
    const fingerprintSql = input.fingerprintTemplate === undefined
      ? ""
      : ", fingerprint_template = ?, fingerprint_hash = ?, fingerprint_consent = ?, fingerprint_consent_at = IF(?, CURRENT_TIMESTAMP, NULL)";
    const updateValues: (string | number | boolean | Buffer | null)[] = [...values];
    if (input.fingerprintTemplate !== undefined) {
      updateValues.push(
        encryptedFingerprint?.encrypted ?? null,
        encryptedFingerprint?.digest ?? null,
        Boolean(template) && input.fingerprintConsent,
        Boolean(template) && input.fingerprintConsent,
      );
    }
    updateValues.push(clinicId, patientId);
    await connection.execute<ResultSetHeader>(
      `UPDATE patient SET
       NomPat = ?, SexePat = ?, DateNaisPat = ?, AdressePat = ?, TelephonePat = ?,
       categorie = ?, Lieunais = ?, code_entite = ?, Profession = ?, etatCivil = ?,
       antecedent = ?, idParent = ?${fingerprintSql}
       WHERE clinic_id = ? AND IdPat = ?`,
      updateValues,
    );
  }

  if(input.email!==undefined)await connection.execute("UPDATE patient SET contact_email=? WHERE clinic_id=? AND IdPat=?",[input.email??null,clinicId,savedPatientId??patientId??0]);
  if (savedPatientId === undefined) throw new Error("Échec inattendu de création du patient.");
  await connection.execute(
    "DELETE FROM patient_relations WHERE clinic_id = ? AND (patient_id = ? OR related_patient_id = ?)",
    [clinicId, savedPatientId, savedPatientId],
  );
  for (const relation of input.relationships) {
    await connection.execute(
      `INSERT INTO patient_relations (clinic_id, patient_id, related_patient_id, relation_type)
       VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
      [
        clinicId, savedPatientId, relation.patientId, relation.type,
        clinicId, relation.patientId, savedPatientId, inverseRelation(relation.type),
      ],
    );
  }
  return savedPatientId;
}

app.get("/api/clinic/users", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const [rows] = await pool.execute<ClinicUserRow[]>(
      `SELECT u.id, u.name, u.email, u.role, u.account_status, u.permissions,
              u.doctor_id, ps.service_id, linked_service.libelle_spec AS service_name, m.noms_med AS doctor_name, s.libelle_spec AS doctor_specialty,
              DATE_FORMAT(u.created_at, '%Y-%m-%dT%H:%i:%s') AS created_at
       FROM users u
       LEFT JOIN medecin m ON m.idmed = u.doctor_id
       LEFT JOIN specialite s ON s.idSpec = m.idspec
       LEFT JOIN clinic_user_primary_service ps ON ps.user_id=u.id
       LEFT JOIN specialite linked_service ON linked_service.idSpec=ps.service_id
       WHERE u.clinic_id = ? AND u.role = 'clinic_user'
       ORDER BY u.created_at DESC, u.id DESC`,
      [Number(claims.clinicId)],
    );
    const [roleRows]=await pool.execute<RowDataPacket[]>("SELECT user_id,role_code FROM clinic_user_roles WHERE clinic_id=? ORDER BY role_code",[Number(claims.clinicId)]);
    const rolesByUser=new Map<number,ClinicTeamRoleId[]>();for(const row of roleRows){const id=Number(row.user_id);rolesByUser.set(id,[...(rolesByUser.get(id)??[]),...(parseClinicTeamRoleIds([row.role_code])??[])]);}
    response.json({
      users: rows.map((user) => ({
        id: Number(user.id),
        name: user.name,
        email: user.email,
        status: user.account_status,
        permissions: userPermissions("clinic_user", user.permissions),
        roleIds:rolesByUser.get(Number(user.id))??[],
        effectivePermissions:userPermissions("clinic_user",user.permissions,rolesByUser.get(Number(user.id))??[]),
        doctorId: user.doctor_id === null ? null : Number(user.doctor_id),
        serviceId: user.service_id===null?null:Number(user.service_id),serviceName:user.service_name??null,
        doctorName: user.doctor_name === null ? null : String(user.doctor_name),
        doctorSpecialty: user.doctor_specialty === null ? null : String(user.doctor_specialty),
        createdAt: String(user.created_at),
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/clinic/users", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!isRecord(body)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const name = stringField(body.name, 140);
  const emailValue = stringField(body.email, 254);
  const email = emailValue?.toLocaleLowerCase("en-US") ?? "";
  const permissions = parseAccessPermissions(body.permissions);
  const roleIds=body.roleIds===undefined?[]:parseClinicTeamRoleIds(body.roleIds);
  const doctorId = doctorIdField(body.doctorId ?? null);
  if (!name || !emailValue || !isValidEmail(email) || !permissions || !roleIds || doctorId === undefined) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  if (!mailTransport || !mailFrom) {
    response.status(503).json({ error: { code: "invitation_mail_not_configured" } });
    return;
  }

  const clinicId = Number(claims.clinicId);
  const token = randomBytes(32).toString("base64url");
  const connection = await pool.getConnection();
  let userId: number;
  try {
    await connection.beginTransaction();
    await assertDoctorAssignment(connection, clinicId, doctorId);
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO users (clinic_id, name, email, password_hash, role, account_status, permissions, doctor_id)
       VALUES (?, ?, ?, NULL, 'clinic_user', 'invited', ?, ?)`,
      [clinicId, name, email, JSON.stringify(permissions), doctorId],
    );
    userId = Number(result.insertId);
    await writeAccountService(connection,clinicId,userId,body.serviceId);
    await writeClinicRoles(connection,clinicId,userId,roleIds,Number(claims.sub));
    await connection.execute<ResultSetHeader>(
      "INSERT INTO clinic_user_invitations (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))",
      [userId, invitationTokenHash(token)],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      const duplicateCode = String(error.message).includes("users_clinic_doctor_unique")
        ? "doctor_already_linked"
        : "email_exists";
      response.status(409).json({ error: { code: duplicateCode } });
      return;
    }
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    next(error);
    return;
  } finally {
    connection.release();
  }

  try {
    await sendClinicInvitation(email, name, token);
    response.status(201).json({
      user: { id: userId, name, email, status: "invited", permissions,roleIds },
      invitationSent: true,
    });
  } catch (error) {
    console.error("L’envoi de l’invitation eClinic a échoué.", error);
    response.status(502).json({ error: { code: "invitation_email_failed" } });
  }
});

app.put("/api/clinic/users/:id", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0 || !isRecord(body)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const name = stringField(body.name, 140);
  const emailValue = stringField(body.email, 254);
  const email = emailValue?.toLocaleLowerCase("en-US") ?? "";
  const permissions = parseAccessPermissions(body.permissions);
  const roleIds=body.roleIds===undefined?undefined:parseClinicTeamRoleIds(body.roleIds);
  const doctorId = doctorIdField(body.doctorId);
  if (!name || !emailValue || !isValidEmail(email) || !permissions || roleIds===null || doctorId === undefined) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const token = randomBytes(32).toString("base64url");
  const connection = await pool.getConnection();
  let emailChanged = false;
  let invitationNeedsResend = false;
  let userStatus: "active" | "invited" | "disabled";
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute<RowDataPacket[]>(
      "SELECT email, account_status FROM users WHERE id = ? AND clinic_id = ? AND role = 'clinic_user' LIMIT 1 FOR UPDATE",
      [id, clinicId],
    );
    if (!existing.length) {
      await connection.rollback();
      response.status(404).json({ error: { code: "clinic_user_not_found" } });
      return;
    }
    emailChanged = String(existing[0].email).toLocaleLowerCase("en-US") !== email;
    invitationNeedsResend = emailChanged || existing[0].account_status === "invited";
    if (invitationNeedsResend && (!mailTransport || !mailFrom)) {
      await connection.rollback();
      response.status(503).json({ error: { code: "invitation_mail_not_configured" } });
      return;
    }
    await writeAccountService(connection,clinicId,id,body.serviceId);
    await assertDoctorAssignment(connection, clinicId, doctorId, id);
    userStatus = emailChanged ? "invited" : existing[0].account_status as "active" | "invited" | "disabled";
    await connection.execute<ResultSetHeader>(
      `UPDATE users SET name = ?, email = ?, permissions = ?,
       account_status = ?, password_hash = ${emailChanged ? "NULL" : "password_hash"}, doctor_id = ?
       WHERE id = ? AND clinic_id = ? AND role = 'clinic_user'`,
      [name, email, JSON.stringify(permissions), userStatus, doctorId, id, clinicId],
    );
    if(roleIds!==undefined)await writeClinicRoles(connection,clinicId,id,roleIds,Number(claims.sub));
    if (invitationNeedsResend) {
      await connection.execute<ResultSetHeader>(
        `INSERT INTO clinic_user_invitations (user_id, token_hash, expires_at)
         VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))
         ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expires_at = VALUES(expires_at), created_at = CURRENT_TIMESTAMP`,
        [id, invitationTokenHash(token)],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      const duplicateCode = String(error.message).includes("users_clinic_doctor_unique")
        ? "doctor_already_linked"
        : "email_exists";
      response.status(409).json({ error: { code: duplicateCode } });
      return;
    }
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    next(error);
    return;
  } finally {
    connection.release();
  }

  if (invitationNeedsResend) {
    try {
      await sendClinicInvitation(email, name, token);
    } catch (error) {
      console.error("L’envoi de l’invitation eClinic après modification du compte a échoué.", error);
      response.status(502).json({ error: { code: "invitation_email_failed" } });
      return;
    }
  }
  response.json({
    user: { id, name, email, status: userStatus, permissions, doctorId },
    invitationSent: invitationNeedsResend,
  });
});

app.put("/api/clinic/users/:id/roles",requireAuth,requireClinicAdmin,async(request,response,next)=>{
  const clinicId=Number(response.locals.auth.clinicId),actorId=Number(response.locals.auth.sub),id=Number(request.params.id);
  const ids=parseClinicTeamRoleIds(request.body?.roleIds);
  if(!Number.isSafeInteger(id)||id<1||!ids){response.status(400).json({error:{code:"invalid_roles"}});return;}
  const connection=await pool.getConnection();
  try{
    await connection.beginTransaction();
    const [users]=await connection.execute<RowDataPacket[]>("SELECT permissions FROM users WHERE id=? AND clinic_id=? AND role='clinic_user' FOR UPDATE",[id,clinicId]);
    if(!users.length){await connection.rollback();response.status(404).json({error:{code:"clinic_user_not_found"}});return;}
    await writeClinicRoles(connection,clinicId,id,ids,actorId);
    await connection.commit();
    response.json({saved:true,roleIds:ids,effectivePermissions:userPermissions("clinic_user",users[0].permissions,ids)});
  }catch(error){await connection.rollback();next(error);}finally{connection.release();}
});

app.patch("/api/clinic/users/:id/status", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const body: unknown = request.body;
  const status = isRecord(body) ? body.status : undefined;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0 || (status !== "active" && status !== "disabled")) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE users SET account_status = ?
       WHERE id = ? AND clinic_id = ? AND role = 'clinic_user'
         AND account_status IN ('active', 'disabled')`,
      [status, id, Number(claims.clinicId)],
    );
    if (!result.affectedRows) {
      response.status(404).json({ error: { code: "clinic_user_not_found" } });
      return;
    }
    response.json({ id, status });
  } catch (error) {
    next(error);
  }
});

app.post("/api/clinic/users/:id/invitation", requireAuth, requireClinicAdmin, async (request, response) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  if (!mailTransport || !mailFrom) {
    response.status(503).json({ error: { code: "invitation_mail_not_configured" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const token = randomBytes(32).toString("base64url");
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT name, email FROM users
       WHERE id = ? AND clinic_id = ? AND role = 'clinic_user' AND account_status = 'invited'
       LIMIT 1`,
      [id, clinicId],
    );
    if (!rows.length) {
      response.status(404).json({ error: { code: "invitation_not_found" } });
      return;
    }
    await pool.execute<ResultSetHeader>(
      `INSERT INTO clinic_user_invitations (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))
       ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expires_at = VALUES(expires_at), created_at = CURRENT_TIMESTAMP`,
      [id, invitationTokenHash(token)],
    );
    await sendClinicInvitation(String(rows[0].email), String(rows[0].name), token);
    response.json({ id, status: "invited" });
  } catch (error) {
    if (isRecord(error) && error.code === "invitation_mail_not_configured") {
      response.status(503).json({ error: { code: "invitation_mail_not_configured" } });
      return;
    }
    console.error("Le renvoi de l’invitation eClinic a échoué.", error);
    response.status(502).json({ error: { code: "invitation_email_failed" } });
  }
});

app.delete("/api/clinic/users/:id", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [result] = await pool.execute<ResultSetHeader>(
      "DELETE FROM users WHERE id = ? AND clinic_id = ? AND role = 'clinic_user'",
      [id, Number(claims.clinicId)],
    );
    if (!result.affectedRows) {
      response.status(404).json({ error: { code: "clinic_user_not_found" } });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/entites", requireAuth, requirePermission("patients", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT code_entite, nom_entite FROM entite WHERE clinic_id = ? ORDER BY nom_entite",
      [Number(claims.clinicId)],
    );
    response.json({
      entites: rows.map((row) => ({ code: Number(row.code_entite), name: row.nom_entite, isDefault: row.nom_entite === "Privé" })),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/entites", requireAuth, requirePermission("patients", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  const name = isRecord(body) ? stringField(body.name, 160) : null;
  if (!name) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [result] = await pool.execute<ResultSetHeader>(
      "INSERT INTO entite (clinic_id, nom_entite) VALUES (?, ?)",
      [Number(claims.clinicId), name],
    );
    response.status(201).json({ code: Number(result.insertId), name, isDefault: false });
  } catch (error) {
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      response.status(409).json({ error: { code: "entity_exists" } });
      return;
    }
    next(error);
  }
});

app.put("/api/entites/:code", requireAuth, requirePermission("patients", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const codeText = typeof request.params.code === "string" ? request.params.code : "";
  const code = /^\d+$/.test(codeText) ? Number(codeText) : Number.NaN;
  const body: unknown = request.body;
  const name = isRecord(body) ? stringField(body.name, 160) : null;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(code) || code <= 0 || !name) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [existingEntities] = await pool.execute<RowDataPacket[]>(
      "SELECT code_entite FROM entite WHERE clinic_id = ? AND code_entite = ? AND nom_entite <> 'Privé' LIMIT 1",
      [Number(claims.clinicId), code],
    );
    if (!existingEntities.length) {
      response.status(404).json({ error: { code: "entity_not_found_or_protected" } });
      return;
    }
    await pool.execute<ResultSetHeader>(
      `UPDATE entite SET nom_entite = ?
       WHERE clinic_id = ? AND code_entite = ? AND nom_entite <> 'Privé'`,
      [name, Number(claims.clinicId), code],
    );
    response.json({ code, name, isDefault: false });
  } catch (error) {
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      response.status(409).json({ error: { code: "entity_exists" } });
      return;
    }
    next(error);
  }
});

app.delete("/api/entites/:code", requireAuth, requirePermission("patients", "delete"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const codeText = typeof request.params.code === "string" ? request.params.code : "";
  const code = /^\d+$/.test(codeText) ? Number(codeText) : Number.NaN;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(code) || code <= 0) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const connection=await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[Number(claims.clinicId)]);
    if(!await removeUnusedCompanyEntityProfile(connection,Number(claims.clinicId),code)){await connection.rollback();response.status(409).json({error:{code:"entity_in_use"}});return;}
    const [result] = await connection.execute<ResultSetHeader>(
      "DELETE FROM entite WHERE clinic_id = ? AND code_entite = ? AND nom_entite <> 'Privé'",
      [Number(claims.clinicId), code],
    );
    if (!result.affectedRows) {
      await connection.rollback();
      response.status(404).json({ error: { code: "entity_not_found_or_protected" } });
      return;
    }
    await connection.commit();
    response.status(204).end();
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && error.code === "ER_ROW_IS_REFERENCED_2") {
      response.status(409).json({ error: { code: "entity_in_use" } });
      return;
    }
    next(error);
  } finally {connection.release();}
});

app.get("/api/patients", requireAuth, requirePatientDirectoryRead, async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const doctorId = response.locals.patientDirectoryDoctorId;
    response.json({
      patients: await loadPatients(
        Number(claims.clinicId),
        typeof doctorId === "number" ? doctorId : undefined,
      ),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/patients/:id/dossier", requireAuth, requirePatientDirectoryRead, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const patientId = Number(request.params.id);
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    const permissions = response.locals.permissions as AccessPermissions | undefined;
    const canRead = (module: AccessModuleId) => permissions?.[module]?.read === true;
    const doctorId = response.locals.patientDirectoryDoctorId;
    if (typeof doctorId === "number" && !canRead("patients")) {
      const [assigned] = await pool.execute<RowDataPacket[]>(
        `SELECT 1 FROM patient p WHERE p.clinic_id=? AND p.IdPat=? AND ${patientServiceSql("p")} LIMIT 1`,[clinicId,patientId,...patientServiceParams(doctorId)],
      );
      if (!assigned.length) { response.status(403).json({ error: { code: "patient_not_assigned" } }); return; }
    }
    const [patientRows] = await pool.execute<RowDataPacket[]>(
      `SELECT p.IdPat AS id, p.NomPat AS name, p.SexePat AS gender, DATE_FORMAT(p.DateNaisPat,'%Y-%m-%d') AS birthDate,
              p.TelephonePat AS phone, p.AdressePat AS address, p.antecedent, e.nom_entite AS affiliation
       FROM patient p INNER JOIN entite e ON e.clinic_id=p.clinic_id AND e.code_entite=p.code_entite
       WHERE p.clinic_id=? AND p.IdPat=? LIMIT 1`, [clinicId, patientId],
    );
    if (!patientRows.length) { response.status(404).json({ error: { code: "patient_not_found" } }); return; }
    const dossier: Record<string, unknown> = { patient: { id: Number(patientRows[0].id), name: String(patientRows[0].name), gender: String(patientRows[0].gender), birthDate: patientRows[0].birthDate === null ? null : String(patientRows[0].birthDate), phone: patientRows[0].phone === null ? null : String(patientRows[0].phone), address: patientRows[0].address === null ? null : String(patientRows[0].address), antecedent: patientRows[0].antecedent === null ? null : String(patientRows[0].antecedent), affiliation: String(patientRows[0].affiliation) }, sections: {} };
    const sections = dossier.sections as Record<string, unknown>;
    if (canRead("appointments")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT r.IDRDV AS id,r.IDRDV AS appointmentId,DATE_FORMAT(r.DateRDV,'%Y-%m-%d') AS date,TIME_FORMAT(r.HeureRDV,'%H:%i') AS time,r.motifRDV AS reason,r.StatutRDV AS status,m.noms_med AS doctor FROM rendezvous r INNER JOIN medecin m ON m.idmed=r.idmed WHERE r.clinic_id=? AND r.IdPat=? ORDER BY r.DateRDV DESC,r.HeureRDV DESC,r.IDRDV DESC`, [clinicId, patientId]);
      sections.appointments = rows.map((row) => ({ id: Number(row.id), appointmentId: Number(row.appointmentId), date: String(row.date), time: String(row.time), reason: String(row.reason), status: String(row.status), doctor: String(row.doctor) }));
    }
    if (canRead("consultation")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT c.IDCons AS id,c.IDRDV AS appointmentId,DATE_FORMAT(c.dateCons,'%Y-%m-%d') AS date,TIME_FORMAT(c.HeureCons,'%H:%i') AS time,c.author_name AS doctor,c.plainte AS complaint,c.examenClinique AS clinicalExam,c.Diagnostic AS diagnosis,c.trait_soins AS treatment,c.hma,c.CA FROM consultation c WHERE c.clinic_id=? AND c.IdPat=? ORDER BY c.dateCons DESC,c.HeureCons DESC,c.IDCons DESC`, [clinicId, patientId]);
      sections.consultations = rows.map((row) => ({ id: Number(row.id), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), origin: row.appointmentId === null ? "Consultation directe (sans rendez-vous)" : `Rendez-vous #${Number(row.appointmentId)}`, date: String(row.date), time: String(row.time), doctor: String(row.doctor), complaint: String(row.complaint), clinicalExam: String(row.clinicalExam), diagnosis: String(row.diagnosis), treatment: String(row.treatment), hma: String(row.hma), ca: String(row.CA) }));
    }
    if (canRead("hospitalization")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT h.IdAdm AS id,h.IDCons AS consultationId,c.IDRDV AS appointmentId,DATE_FORMAT(h.DateAdm,'%Y-%m-%d') AS admissionDate,TIME_FORMAT(h.HeureAdm,'%H:%i') AS admissionTime,h.TypeAdm AS type,h.MotifAdm AS reason,ch.NomCh AS room,DATE_FORMAT(h.DateSortie,'%Y-%m-%d') AS dischargeDate,TIME_FORMAT(h.HeureSortie,'%H:%i') AS dischargeTime,h.MotifSortie AS dischargeReason,h.Observation AS observation,m.noms_med AS doctor FROM hospitalisation h INNER JOIN chambre ch ON ch.clinic_id=h.clinic_id AND ch.IdCh=h.IdCh INNER JOIN medecin m ON m.idmed=h.idmed LEFT JOIN consultation c ON c.clinic_id=h.clinic_id AND c.IDCons=h.IDCons WHERE h.clinic_id=? AND h.IdPat=? ORDER BY h.DateAdm DESC,h.IdAdm DESC`, [clinicId, patientId]);
      sections.hospitalizations = rows.map((row) => ({ id: Number(row.id), consultationId: row.consultationId === null ? null : Number(row.consultationId), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), origin: row.consultationId === null ? "Aucune consultation associée" : row.appointmentId === null ? `Consultation directe #${Number(row.consultationId)}` : `Consultation #${Number(row.consultationId)} · Rendez-vous #${Number(row.appointmentId)}`, admissionDate: String(row.admissionDate), admissionTime: String(row.admissionTime), type: String(row.type), reason: String(row.reason), room: String(row.room), dischargeDate: row.dischargeDate === null ? null : String(row.dischargeDate), dischargeTime: row.dischargeTime === null ? null : String(row.dischargeTime), dischargeReason: row.dischargeReason === null ? null : String(row.dischargeReason), observation: row.observation === null ? null : String(row.observation), doctor: String(row.doctor) }));
    }
    if (canRead("vitalsMonitoring") || canRead("vitalsIntake")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT v.IdPrel AS id,v.IDRDV AS appointmentId,v.IDCons AS consultationId,DATE_FORMAT(r.DateRDV,'%Y-%m-%d') AS appointmentDate,TIME_FORMAT(r.HeureRDV,'%H:%i') AS appointmentTime,DATE_FORMAT(v.DatePrel,'%Y-%m-%d') AS date,TIME_FORMAT(v.HeurePrel,'%H:%i') AS time,v.Temperature AS temperature,v.poids AS weight,v.taille AS height,v.pt,v.ta_systolique AS systolic,v.ta_diastolique AS diastolic,v.pouls AS pulse FROM preleverecept v LEFT JOIN rendezvous r ON r.clinic_id=v.clinic_id AND r.IDRDV=v.IDRDV WHERE v.clinic_id=? AND v.IdPat=? ORDER BY v.DatePrel DESC,v.HeurePrel DESC,v.IdPrel DESC LIMIT 200`, [clinicId, patientId]);
      sections.vitals = rows.map((row) => ({ id: Number(row.id), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), consultationId: row.consultationId === null ? null : Number(row.consultationId), appointmentDate: row.appointmentDate === null ? null : String(row.appointmentDate), appointmentTime: row.appointmentTime === null ? null : String(row.appointmentTime), visitLink: row.appointmentId !== null ? `Rendez-vous #${Number(row.appointmentId)}` : row.consultationId !== null ? `Consultation directe #${Number(row.consultationId)}` : "Prélèvement non rattaché à un rendez-vous ou une consultation", date: String(row.date), time: String(row.time), temperature: row.temperature === null ? null : Number(row.temperature), weight: row.weight === null ? null : Number(row.weight), height: row.height === null ? null : Number(row.height), pt: row.pt === null ? null : Number(row.pt), systolic: row.systolic === null ? null : Number(row.systolic), diastolic: row.diastolic === null ? null : Number(row.diastolic), pulse: row.pulse === null ? null : Number(row.pulse) }));
    }
    if (canRead("examResults")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT e.examenID AS id,${referralColumns},c.IDCons AS consultationId,c.IDRDV AS appointmentId,DATE_FORMAT(e.dateExamen,'%Y-%m-%d') AS date,TIME_FORMAT(e.HeurExamen,'%H:%i') AS time,COALESCE(NULLIF(e.designationExamen,''),el.LIBELLE,e.typeExamen) AS name,el.categorieExam AS category,e.statut AS status,r.description AS result,DATE_FORMAT(r.dateResultat,'%Y-%m-%d') AS resultDate,TIME_FORMAT(r.heureResultat,'%H:%i') AS resultTime FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons AND c.clinic_id=? LEFT JOIN examenlabo el ON el.id=e.idExamenLabo LEFT JOIN resultat r ON r.examenID=e.examenID WHERE c.IdPat=? ORDER BY e.dateExamen DESC,e.examenID DESC`, [clinicId, patientId]);
      sections.exams = rows.map((row) => ({ ...examReferral(row), id: Number(row.id), consultationId: Number(row.consultationId), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), origin: row.appointmentId === null ? `Consultation directe #${Number(row.consultationId)}` : `Consultation #${Number(row.consultationId)} · Rendez-vous #${Number(row.appointmentId)}`, date: String(row.date), time: String(row.time), name: String(row.name), category: row.category === null ? null : String(row.category), status: String(row.status), result: row.result === null ? null : String(row.result), resultDate: row.resultDate === null ? null : String(row.resultDate), resultTime: row.resultTime === null ? null : String(row.resultTime) }));
    }
    if (canRead("prescription")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT tc.IDCons AS consultationId,tc.IdAdm AS hospitalizationId,c.IDRDV AS appointmentId,tc.num_cde AS orderNumber,DATE_FORMAT(tc.date_cde,'%Y-%m-%d') AS date,tp.lib_prod AS medicine,tp.emb_prod AS packaging,tl.qte_cde AS quantity,tl.ModEmploi AS instructions FROM tcommande tc LEFT JOIN consultation c ON c.IDCons=tc.IDCons LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm INNER JOIN tligne_commande tl ON tl.num_cde=tc.num_cde INNER JOIN tproduit tp ON tp.code_prod=tl.code_prod WHERE COALESCE(c.clinic_id,h.clinic_id)=? AND COALESCE(c.IdPat,h.IdPat)=? AND tc.statutPres='1' ORDER BY tc.date_cde DESC,tl.item`, [clinicId, patientId]);
      sections.prescriptions = rows.map((row) => ({ consultationId: row.consultationId === null ? null : Number(row.consultationId), hospitalizationId: row.hospitalizationId === null ? null : Number(row.hospitalizationId), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), origin: row.consultationId !== null ? row.appointmentId === null ? `Consultation directe #${Number(row.consultationId)}` : `Consultation #${Number(row.consultationId)} · Rendez-vous #${Number(row.appointmentId)}` : `Hospitalisation #${Number(row.hospitalizationId)}`, orderNumber: String(row.orderNumber), date: String(row.date), medicine: String(row.medicine), packaging: row.packaging === null ? null : String(row.packaging), quantity: Number(row.quantity), instructions: row.instructions === null ? null : String(row.instructions) }));
    }
    if (canRead("pharmacyDelivery")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT tl.item AS lineId,tc.IDCons AS consultationId,tc.IdAdm AS hospitalizationId,c.IDRDV AS appointmentId,tc.num_cde AS orderNumber,DATE_FORMAT(tc.date_cde,'%Y-%m-%d') AS date,tp.lib_prod AS medicine,tl.qte_cde AS quantity,ev.event_type AS status,COALESCE(ev.delivered_product_name,NULLIF(tl.subtitution,'')) AS deliveredName,COALESCE(ev.reason,NULLIF(tl.NonLivre,'')) AS reason FROM tcommande tc LEFT JOIN consultation c ON c.IDCons=tc.IDCons LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm INNER JOIN tligne_commande tl ON tl.num_cde=tc.num_cde INNER JOIN tproduit tp ON tp.code_prod=tl.code_prod LEFT JOIN pharmacy_delivery_events ev ON ev.id=(SELECT MAX(ev2.id) FROM pharmacy_delivery_events ev2 WHERE ev2.clinic_id=COALESCE(c.clinic_id,h.clinic_id) AND ev2.line_item=tl.item) WHERE COALESCE(c.clinic_id,h.clinic_id)=? AND COALESCE(c.IdPat,h.IdPat)=? AND tc.statutPres='1' ORDER BY tc.date_cde DESC,tl.item DESC`, [clinicId, patientId]);
      sections.pharmacy = rows.map((row) => ({ lineId: Number(row.lineId), consultationId: row.consultationId === null ? null : Number(row.consultationId), hospitalizationId: row.hospitalizationId === null ? null : Number(row.hospitalizationId), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), origin: row.consultationId !== null ? row.appointmentId === null ? `Consultation directe #${Number(row.consultationId)}` : `Consultation #${Number(row.consultationId)} · Rendez-vous #${Number(row.appointmentId)}` : `Hospitalisation #${Number(row.hospitalizationId)}`, orderNumber: String(row.orderNumber), date: String(row.date), medicine: String(row.medicine), quantity: Number(row.quantity), status: row.status === null ? "pending" : String(row.status), deliveredName: row.deliveredName === null ? null : String(row.deliveredName), reason: row.reason === null ? null : String(row.reason) }));
    }
    if (canRead("maternity")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT e.id,DATE_FORMAT(e.last_menstrual_date,'%Y-%m-%d') AS lastMenstrualDate,DATE_FORMAT(e.estimated_delivery_date,'%Y-%m-%d') AS estimatedDeliveryDate,e.gravida,e.parity,e.status,DATE_FORMAT(e.delivery_date,'%Y-%m-%d') AS deliveryDate,e.delivery_outcome AS deliveryOutcome,v.id AS visitId,DATE_FORMAT(v.visit_date,'%Y-%m-%d') AS visitDate,v.gestational_weeks AS gestationalWeeks,v.weight,v.systolic,v.diastolic,v.fetal_heart_rate AS fetalHeartRate,v.fundal_height AS fundalHeight,v.assessment,v.plan FROM maternity_episodes e LEFT JOIN maternity_visits v ON v.clinic_id=e.clinic_id AND v.episode_id=e.id WHERE e.clinic_id=? AND e.patient_id=? ORDER BY COALESCE(v.visit_date,e.delivery_date,e.estimated_delivery_date,e.last_menstrual_date) DESC,e.id DESC,v.visit_date DESC,v.id DESC`, [clinicId, patientId]);
      sections.maternity = rows.map((row) => ({ id: Number(row.id), lastMenstrualDate: row.lastMenstrualDate === null ? null : String(row.lastMenstrualDate), estimatedDeliveryDate: row.estimatedDeliveryDate === null ? null : String(row.estimatedDeliveryDate), gravida: row.gravida === null ? null : Number(row.gravida), parity: row.parity === null ? null : Number(row.parity), status: String(row.status), deliveryDate: row.deliveryDate === null ? null : String(row.deliveryDate), deliveryOutcome: row.deliveryOutcome === null ? null : String(row.deliveryOutcome), visitId: row.visitId === null ? null : Number(row.visitId), visitDate: row.visitDate === null ? null : String(row.visitDate), gestationalWeeks: row.gestationalWeeks === null ? null : Number(row.gestationalWeeks), weight: row.weight === null ? null : Number(row.weight), systolic: row.systolic === null ? null : Number(row.systolic), diastolic: row.diastolic === null ? null : Number(row.diastolic), fetalHeartRate: row.fetalHeartRate === null ? null : Number(row.fetalHeartRate), fundalHeight: row.fundalHeight === null ? null : Number(row.fundalHeight), assessment: row.assessment === null ? null : String(row.assessment), plan: row.plan === null ? null : String(row.plan) }));
    }
    if (canRead("invoicePayment")) {
      const [rows] = await pool.execute<RowDataPacket[]>(`SELECT i.id,i.invoice_number AS invoiceNumber,DATE_FORMAT(i.invoice_date,'%Y-%m-%d') AS date,i.status,i.total_amount AS total,COALESCE(SUM(pay.amount),0) AS paid FROM clinic_invoices i LEFT JOIN clinic_invoice_payments pay ON pay.clinic_id=i.clinic_id AND pay.invoice_id=i.id WHERE i.clinic_id=? AND i.patient_id=? GROUP BY i.id ORDER BY i.invoice_date DESC,i.id DESC`, [clinicId, patientId]);
      sections.invoices = rows.map((row) => ({ id: Number(row.id), invoiceNumber: String(row.invoiceNumber), date: String(row.date), status: String(row.status), total: Number(row.total), paid: Number(row.paid), balance: Math.max(0, Number(row.total)-Number(row.paid)) }));
    }
    response.json({ dossier });
  } catch (error) { next(error); }
});

app.post("/api/patients/fingerprint-search", requireAuth, requirePatientDirectoryRead, biometricSearchRateLimit, async (request, response) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  const template = isRecord(body) ? decodeFingerprintTemplate(body.template) : null;
  if (!template) {
    response.status(400).json({ error: { code: "invalid_fingerprint_template" } });
    return;
  }
  const digest = fingerprintDigest(template);
  if (!digest) {
    response.status(503).json({ error: { code: "biometric_not_configured" } });
    return;
  }
  try {
    const doctorId = response.locals.patientDirectoryDoctorId;
    const assignmentFilter = typeof doctorId === "number"
      ? ` AND EXISTS (
            SELECT 1 FROM rendezvous assigned
            WHERE assigned.clinic_id = patient.clinic_id
              AND assigned.IdPat = patient.IdPat AND ${doctorAssignmentSql("assigned.idmed","assigned.clinic_id")}
          )`
      : "";
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT patient.IdPat FROM patient
       WHERE patient.clinic_id = ? AND patient.fingerprint_hash = ?${assignmentFilter}
       LIMIT 1`,
      typeof doctorId === "number" ? [Number(claims.clinicId), digest, doctorId,doctorId] : [Number(claims.clinicId), digest],
    );
    response.json({ patientId: rows.length ? Number(rows[0].IdPat) : null });
  } catch (error) {
    console.error("La recherche biométrique a échoué.", error);
    response.status(500).json({ error: { code: "server_error" } });
  }
});

app.post("/api/patients", requireAuth, requirePermission("patients", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const input = parsePatientInput(request.body);
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!input) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const id = await savePatient(connection, clinicId, input);
    await connection.commit();
    response.status(201).json({ patient: (await loadPatients(clinicId)).find((patient) => patient.id === id) });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      response.status(409).json({ error: { code: "fingerprint_already_registered" } });
      return;
    }
    next(error);
  } finally {
    connection.release();
  }
});

app.put("/api/patients/:id", requireAuth, requirePermission("patients", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const input = parsePatientInput(request.body);
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0 || !input) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await savePatient(connection, clinicId, input, id);
    await connection.commit();
    response.json({ patient: (await loadPatients(clinicId)).find((patient) => patient.id === id) });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      response.status(409).json({ error: { code: "fingerprint_already_registered" } });
      return;
    }
    next(error);
  } finally {
    connection.release();
  }
});

app.delete("/api/patients/:id", requireAuth, requirePermission("patients", "delete"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [result] = await pool.execute<ResultSetHeader>(
      "DELETE FROM patient WHERE clinic_id = ? AND IdPat = ?",
      [Number(claims.clinicId), id],
    );
    if (!result.affectedRows) {
      response.status(404).json({ error: { code: "patient_not_found" } });
      return;
    }
    response.status(204).end();
  } catch (error) {
    if (isRecord(error) && error.code === "ER_ROW_IS_REFERENCED_2") {
      response.status(409).json({ error: { code: "patient_has_appointments" } });
      return;
    }
    next(error);
  }
});

async function loadAppointments(clinicId: number, date?: string, toDate?: string) {
  const dateFilter = date && toDate ? " AND r.DateRDV BETWEEN ? AND ?" : date ? " AND r.DateRDV = ?" : "";
  const dateParameters = date ? (toDate ? [date, toDate] : [date]) : [];
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT r.IDRDV, DATE_FORMAT(r.DateRDV, '%Y-%m-%d') AS DateRDV,
            TIME_FORMAT(r.HeureRDV, '%H:%i') AS HeureRDV, r.IdPat,
            p.NomPat, r.idmed, m.noms_med, s.libelle_spec,
            r.motifRDV, r.StatutRDV, r.RescheduledFromID,
            DATE_FORMAT(r.DateRealisee, '%Y-%m-%dT%H:%i:%s') AS DateRealisee,
            DATE_FORMAT(r.created_at, '%Y-%m-%dT%H:%i:%s') AS createdAt
     FROM rendezvous r
     INNER JOIN patient p ON p.clinic_id = r.clinic_id AND p.IdPat = r.IdPat
     INNER JOIN medecin m ON m.idmed = r.idmed
     INNER JOIN specialite s ON s.idSpec = m.idspec
     WHERE r.clinic_id = ?${dateFilter}
     ORDER BY r.DateRDV, r.HeureRDV, r.IDRDV
     LIMIT ${toDate ? 5000 : 500}`,
    [clinicId, ...dateParameters],
  );
  return rows.map((row) => ({
    id: Number(row.IDRDV),
    date: String(row.DateRDV),
    time: String(row.HeureRDV),
    patientId: Number(row.IdPat),
    patientName: String(row.NomPat),
    doctorId: Number(row.idmed),
    doctor: row.noms_med === null ? `Médecin #${Number(row.idmed)}` : String(row.noms_med),
    specialty: row.libelle_spec === null ? "—" : String(row.libelle_spec),
    reason: String(row.motifRDV),
    status: row.StatutRDV as AppointmentStatus,
    realizedAt: row.DateRealisee === null ? null : String(row.DateRealisee),
    createdAt: String(row.createdAt),
    rescheduledFromId: row.RescheduledFromID === null ? null : Number(row.RescheduledFromID),
  }));
}

async function ensurePatientSlotAvailable(
  connection: PoolConnection,
  clinicId: number,
  input: AppointmentInput,
  excludeAppointmentId?: number,
): Promise<void> {
  const params: (number | string)[] = [clinicId, input.patientId, input.date, input.time];
  const excludeQuery = excludeAppointmentId === undefined ? "" : " AND IDRDV <> ?";
  if (excludeAppointmentId !== undefined) params.push(excludeAppointmentId);
  const [conflicts] = await connection.execute<RowDataPacket[]>(
    `SELECT IDRDV FROM rendezvous FORCE INDEX (rendezvous_patient_date_index)
     WHERE clinic_id = ? AND IdPat = ? AND DateRDV = ? AND HeureRDV = ?
       AND StatutRDV IN ('scheduled', 'confirmed', 'completed')${excludeQuery}
     LIMIT 1 FOR UPDATE`,
    params,
  );
  if (conflicts.length) throw Object.assign(new Error("patient_slot_unavailable"), { statusCode: 409 });
}

app.get("/api/medecins", requireAuth, requirePermission("appointments", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const rows = await appointmentDoctors(pool,Number(claims.clinicId));
    response.json({
      doctors: rows.map((row) => ({
        id: Number(row.idmed),
        serviceId: Number(row.serviceId),
        name: String(row.noms_med),
        specialty: String(row.libelle_spec),
      })),
    });
  } catch (error) {
    next(error);
  }
});

function hospitalStayFromRow(row: RowDataPacket) {
  return {
    id: Number(row.IdAdm), patientId: Number(row.IdPat), patientName: String(row.NomPat),
    consultationId: row.IDCons === null ? null : Number(row.IDCons), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId),
    doctorId: Number(row.idmed), doctorName: row.noms_med === null ? `Médecin #${Number(row.idmed)}` : String(row.noms_med),
    roomId: Number(row.IdCh), roomName: row.NomCh === null ? "—" : String(row.NomCh),
    admissionDate: String(row.DateAdm), admissionTime: String(row.HeureAdm),
    admissionType: String(row.TypeAdm), admissionReason: String(row.MotifAdm),
    companionName: row.NomAccompagnant === null ? null : String(row.NomAccompagnant),
    companionRelation: row.LienParental === null ? null : String(row.LienParental),
    dischargeDate: row.DateSortie === null ? null : String(row.DateSortie),
    dischargeTime: row.HeureSortie === null ? null : String(row.HeureSortie),
    dischargeReason: row.MotifSortie === null ? null : String(row.MotifSortie),
    observation: row.Observation === null ? null : String(row.Observation),
    dischargeType: row.TypeSortie === null ? (row.MotifSortie === "Transfert externe" ? "transfert_externe" : "standard") : String(row.TypeSortie),
    destinationFacility: row.EtablissementDestination === null ? null : String(row.EtablissementDestination),
    destinationService: row.ServiceDestination === null ? null : String(row.ServiceDestination),
    transferMedicalReason: row.MotifMedicalTransfert === null ? null : String(row.MotifMedicalTransfert),
    transferDocuments: row.DocumentsTransmis === null ? null : String(row.DocumentsTransmis),
    doctorRecommendation: row.doctorRecommendation === null ? null : String(row.doctorRecommendation),
  };
}

async function loadHospitalStayList(clinicId: number, active: boolean, from?: string, to?: string) {
  const rangeFilter = from && to ? " AND h.DateAdm BETWEEN ? AND ?" : "";
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT h.IdAdm, h.IdPat, p.NomPat,h.IDCons,cns.IDRDV AS appointmentId,h.idmed,m.noms_med,h.IdCh,c.NomCh,
            DATE_FORMAT(h.DateAdm, '%Y-%m-%d') AS DateAdm,
            TIME_FORMAT(h.HeureAdm, '%H:%i') AS HeureAdm,
            h.TypeAdm, h.MotifAdm, h.NomAccompagnant, h.LienParental,
            DATE_FORMAT(h.DateSortie, '%Y-%m-%d') AS DateSortie,
            TIME_FORMAT(h.HeureSortie, '%H:%i') AS HeureSortie,
            h.MotifSortie, h.Observation,h.TypeSortie,h.EtablissementDestination,h.ServiceDestination,h.MotifMedicalTransfert,h.DocumentsTransmis, cns.trait_soins AS doctorRecommendation
     FROM hospitalisation h
     INNER JOIN patient p ON p.clinic_id = h.clinic_id AND p.IdPat = h.IdPat
     LEFT JOIN medecin m ON m.idmed = h.idmed
     LEFT JOIN chambre c ON c.clinic_id = h.clinic_id AND c.IdCh = h.IdCh
     LEFT JOIN consultation cns ON cns.clinic_id=h.clinic_id AND cns.IDCons=h.IDCons
     WHERE h.clinic_id = ? AND h.DateSortie IS ${active ? "NULL" : "NOT NULL"}${rangeFilter}
     ORDER BY h.DateAdm DESC, h.HeureAdm DESC, h.IdAdm DESC${active || (from && to) ? (active ? "" : " LIMIT 5000") : " LIMIT 30"}`,
    [clinicId, ...(from && to ? [from, to] : [])],
  );
  return rows.map(hospitalStayFromRow);
}

app.get("/api/hospitalisations/count", requireAuth, requirePermission("hospitalization", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM hospitalisation WHERE clinic_id = ? AND DateSortie IS NULL", [Number(claims.clinicId)]);
    response.json({ count: Number(rows[0]?.count ?? 0) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/hospitalisations/care-catalog", requireAuth, requirePermission("hospitalization", "read"), async (_request, response, next) => {
  try {
    const [products] = await pool.execute<RowDataPacket[]>("SELECT code_prod, lib_prod, emb_prod, pua FROM tproduit WHERE hospelyvia_active=1 AND lib_prod IS NOT NULL AND TRIM(lib_prod)<>'' ORDER BY lib_prod");
    response.json({ products: products.map((row) => ({ id: Number(row.code_prod), name: String(row.lib_prod), packaging: row.emb_prod === null ? null : String(row.emb_prod), price: Number(row.pua ?? 0) })) });
  } catch (error) { next(error); }
});

app.get("/api/hospitalisations/:id/followup", requireAuth, requirePermission("hospitalization", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const admissionId = /^\d+$/.test(String(request.params.id)) ? Number(request.params.id) : Number.NaN;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(admissionId) || admissionId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    const [stays] = await pool.execute<RowDataPacket[]>("SELECT IdAdm FROM hospitalisation WHERE clinic_id=? AND IdAdm=? LIMIT 1", [clinicId, admissionId]);
    if (!stays.length) { response.status(404).json({ error: { code: "hospitalization_not_found" } }); return; }
    const [vitals, treatments, prescriptions, transfers] = await Promise.all([
      pool.execute<RowDataPacket[]>(`SELECT IdPrel AS id,DATE_FORMAT(DatePrel,'%Y-%m-%d') AS date,TIME_FORMAT(HeurePrel,'%H:%i') AS time,Temperature AS temperature,Pouls AS pulse,Respiration AS respiration,TA_Systolique AS systolic,TA_Diastolique AS diastolic,Sa02 AS oxygenSaturation,Intervention AS intervention,Observation AS observation,poid AS weight FROM pelevement WHERE clinic_id=? AND IdAdm=? ORDER BY DatePrel DESC,HeurePrel DESC,IdPrel DESC`, [clinicId, admissionId]).then(([rows]) => rows),
      pool.execute<RowDataPacket[]>(`SELECT IdTraite AS id,DATE_FORMAT(DateTraite,'%Y-%m-%d') AS date,JourTraite AS day,TIME_FORMAT(HeureTraite,'%H:%i') AS time,Traitement_Pat AS treatment FROM traitement WHERE clinic_id=? AND IdAdm=? ORDER BY DateTraite DESC,HeureTraite DESC,IdTraite DESC`, [clinicId, admissionId]).then(([rows]) => rows),
      pool.execute<RowDataPacket[]>(`SELECT tc.num_cde AS orderNumber,DATE_FORMAT(tc.date_cde,'%Y-%m-%d') AS date,tp.lib_prod AS name,tp.emb_prod AS packaging,tl.qte_cde AS quantity,tl.ModEmploi AS instructions FROM tcommande tc INNER JOIN tligne_commande tl ON tl.num_cde=tc.num_cde INNER JOIN tproduit tp ON tp.code_prod=tl.code_prod WHERE tc.IdAdm=? AND tc.statutPres='1' ORDER BY tc.date_cde DESC,tc.num_cde DESC,tl.item`, [admissionId]).then(([rows]) => rows),
      pool.execute<RowDataPacket[]>(`SELECT ht.id,DATE_FORMAT(ht.transfer_date,'%Y-%m-%d') AS date,TIME_FORMAT(ht.transfer_time,'%H:%i') AS time,fr.NomCh AS fromRoomName,tr.NomCh AS toRoomName,fm.noms_med AS fromDoctorName,tm.noms_med AS toDoctorName,ht.reason,ht.observation,u.name AS transferredBy FROM hospitalisation_transferts ht INNER JOIN chambre fr ON fr.clinic_id=ht.clinic_id AND fr.IdCh=ht.from_room_id INNER JOIN chambre tr ON tr.clinic_id=ht.clinic_id AND tr.IdCh=ht.to_room_id LEFT JOIN medecin fm ON fm.idmed=ht.from_doctor_id LEFT JOIN medecin tm ON tm.idmed=ht.to_doctor_id LEFT JOIN users u ON u.id=ht.transferred_by_user_id WHERE ht.clinic_id=? AND ht.IdAdm=? ORDER BY ht.transfer_date DESC,ht.transfer_time DESC,ht.id DESC`, [clinicId, admissionId]).then(([rows]) => rows),
    ]);
    response.json({
      vitals: vitals.map((row) => ({ id: Number(row.id), date: String(row.date), time: String(row.time), temperature: row.temperature === null ? null : Number(row.temperature), pulse: row.pulse === null ? null : Number(row.pulse), respiration: row.respiration === null ? null : Number(row.respiration), systolic: row.systolic === null ? null : Number(row.systolic), diastolic: row.diastolic === null ? null : Number(row.diastolic), oxygenSaturation: row.oxygenSaturation === null ? null : Number(row.oxygenSaturation), intervention: row.intervention === null ? null : String(row.intervention), observation: row.observation === null ? null : String(row.observation), weight: row.weight === null ? null : Number(row.weight) })),
      treatments: treatments.map((row) => ({ id: Number(row.id), date: String(row.date), day: String(row.day), time: String(row.time), treatment: String(row.treatment) })),
      prescriptions: prescriptions.map((row) => ({ orderNumber: String(row.orderNumber), date: String(row.date), name: String(row.name), packaging: row.packaging === null ? null : String(row.packaging), quantity: Number(row.quantity), instructions: row.instructions === null ? null : String(row.instructions) })),
      transfers: transfers.map((row) => ({ id: Number(row.id), date: String(row.date), time: String(row.time), fromRoomName: String(row.fromRoomName), toRoomName: String(row.toRoomName), fromDoctorName: row.fromDoctorName === null ? null : String(row.fromDoctorName), toDoctorName: row.toDoctorName === null ? null : String(row.toDoctorName), reason: String(row.reason), observation: row.observation === null ? null : String(row.observation), transferredBy: row.transferredBy === null ? null : String(row.transferredBy) })),
    });
  } catch (error) { next(error); }
});

app.post("/api/hospitalisations/:id/transfers", requireAuth, requirePermission("hospitalization", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const admissionId = /^\d+$/.test(String(request.params.id)) ? Number(request.params.id) : Number.NaN;
  const roomId = isRecord(body) ? Number(body.roomId) : Number.NaN;
  const doctorId = isRecord(body) ? Number(body.doctorId) : Number.NaN;
  const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
  const time = isRecord(body) && typeof body.time === "string" ? body.time : "";
  const reason = isRecord(body) && typeof body.reason === "string" ? body.reason.trim() : "";
  const observation = isRecord(body) && typeof body.observation === "string" ? body.observation.trim() : "";
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(admissionId) || admissionId <= 0 || !Number.isSafeInteger(roomId) || roomId <= 0 || !Number.isSafeInteger(doctorId) || doctorId <= 0 || !validDateOnly(date) || !validTime(time) || !reason || reason.length > 255 || observation.length > 20000) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [stays] = await connection.execute<RowDataPacket[]>("SELECT IdCh,idmed,DATE_FORMAT(DateAdm,'%Y-%m-%d') AS DateAdm,TIME_FORMAT(HeureAdm,'%H:%i') AS HeureAdm FROM hospitalisation WHERE clinic_id=? AND IdAdm=? AND DateSortie IS NULL LIMIT 1 FOR UPDATE", [clinicId, admissionId]);
    if (!stays.length) { await connection.rollback(); response.status(404).json({ error: { code: "active_hospitalization_not_found" } }); return; }
    const stay = stays[0];
    if (`${date} ${time}` < `${String(stay.DateAdm)} ${String(stay.HeureAdm)}`) { await connection.rollback(); response.status(409).json({ error: { code: "transfer_before_admission" } }); return; }
    if (Number(stay.IdCh) === roomId && Number(stay.idmed) === doctorId) { await connection.rollback(); response.status(409).json({ error: { code: "transfer_destination_unchanged" } }); return; }
    const [doctors] = await connection.execute<RowDataPacket[]>("SELECT idmed FROM medecin WHERE idmed=? LIMIT 1", [doctorId]);
    if (!doctors.length) { await connection.rollback(); response.status(404).json({ error: { code: "doctor_not_found" } }); return; }
    const [rooms] = await connection.execute<RowDataPacket[]>("SELECT IdCh,CapaciteCh FROM chambre WHERE clinic_id=? AND IdCh=? LIMIT 1 FOR UPDATE", [clinicId, roomId]);
    if (!rooms.length) { await connection.rollback(); response.status(404).json({ error: { code: "room_not_found" } }); return; }
    if (Number(stay.IdCh) !== roomId) {
      const [occupancy] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS occupied FROM hospitalisation WHERE clinic_id=? AND IdCh=? AND DateSortie IS NULL FOR UPDATE", [clinicId, roomId]);
      if (Number(occupancy[0]?.occupied ?? 0) >= Number(rooms[0].CapaciteCh)) { await connection.rollback(); response.status(409).json({ error: { code: "room_full" } }); return; }
    }
    await connection.execute("INSERT INTO hospitalisation_transferts (clinic_id,IdAdm,from_room_id,to_room_id,from_doctor_id,to_doctor_id,transfer_date,transfer_time,reason,observation,transferred_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)", [clinicId, admissionId, Number(stay.IdCh), roomId, Number(stay.idmed), doctorId, date, time, reason, observation || null, Number.isSafeInteger(Number(claims.sub)) ? Number(claims.sub) : null]);
    await connection.execute("UPDATE hospitalisation SET IdCh=?,idmed=? WHERE clinic_id=? AND IdAdm=? AND DateSortie IS NULL", [roomId, doctorId, clinicId, admissionId]);
    const [oldOccupancy] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS occupied FROM hospitalisation WHERE clinic_id=? AND IdCh=? AND DateSortie IS NULL", [clinicId, Number(stay.IdCh)]);
    const [newOccupancy] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS occupied FROM hospitalisation WHERE clinic_id=? AND IdCh=? AND DateSortie IS NULL", [clinicId, roomId]);
    await connection.execute("UPDATE chambre SET EtatCh=? WHERE clinic_id=? AND IdCh=?", [Number(oldOccupancy[0]?.occupied ?? 0), clinicId, Number(stay.IdCh)]);
    await connection.execute("UPDATE chambre SET EtatCh=? WHERE clinic_id=? AND IdCh=?", [Number(newOccupancy[0]?.occupied ?? 0), clinicId, roomId]);
    await connection.commit();
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
    response.status(201).json({ saved: true });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

app.post("/api/hospitalisations/:id/vitals", requireAuth, requirePermission("hospitalization", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const id = /^\d+$/.test(String(request.params.id)) ? Number(request.params.id) : Number.NaN;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
  const time = isRecord(body) && typeof body.time === "string" ? body.time : "";
  const readNumber = (key: string, max: number) => {
    const value = isRecord(body) ? body[key] : undefined;
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= max ? number : Number.NaN;
  };
  const values = { temperature: readNumber("temperature", 50), pulse: readNumber("pulse", 300), respiration: readNumber("respiration", 100), systolic: readNumber("systolic", 350), diastolic: readNumber("diastolic", 250), oxygenSaturation: readNumber("oxygenSaturation", 100), weight: readNumber("weight", 1000) };
  const intervention = isRecord(body) && typeof body.intervention === "string" ? body.intervention.trim() : "";
  const observation = isRecord(body) && typeof body.observation === "string" ? body.observation.trim() : "";
  if (!Number.isSafeInteger(id) || id <= 0 || !validDateOnly(date) || !validTime(time) || Object.values(values).some((value) => typeof value === "number" && !Number.isFinite(value)) || Object.values(values).every((value) => value === null) && !intervention && !observation || intervention.length > 255 || observation.length > 20000) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [stays] = await pool.execute<RowDataPacket[]>("SELECT IdAdm FROM hospitalisation WHERE clinic_id=? AND IdAdm=? AND DateSortie IS NULL", [Number(claims.clinicId), id]);
    if (!stays.length) { response.status(404).json({ error: { code: "active_hospitalization_not_found" } }); return; }
    await pool.execute(`INSERT INTO pelevement (clinic_id,IdAdm,DatePrel,HeurePrel,Temperature,Pouls,Respiration,TA_Systolique,TA_Diastolique,Sa02,Intervention,Observation,poid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [Number(claims.clinicId), id, date, time, values.temperature, values.pulse, values.respiration, values.systolic, values.diastolic, values.oxygenSaturation, intervention || null, observation || null, values.weight]);
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub));
    response.status(201).json({ saved: true });
  } catch (error) { next(error); }
});

app.post("/api/hospitalisations/:id/treatments", requireAuth, requirePermission("hospitalization", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const id = /^\d+$/.test(String(request.params.id)) ? Number(request.params.id) : Number.NaN;
  const body: unknown = request.body;
  const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
  const day = isRecord(body) && typeof body.day === "string" ? body.day.trim() : "";
  const time = isRecord(body) && typeof body.time === "string" ? body.time : "";
  const treatment = isRecord(body) && typeof body.treatment === "string" ? body.treatment.trim() : "";
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(id) || id <= 0 || !validDateOnly(date) || !validTime(time) || !day || day.length > 30 || !treatment || treatment.length > 20000) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [stays] = await pool.execute<RowDataPacket[]>("SELECT IdAdm FROM hospitalisation WHERE clinic_id=? AND IdAdm=? AND DateSortie IS NULL", [Number(claims.clinicId), id]);
    if (!stays.length) { response.status(404).json({ error: { code: "active_hospitalization_not_found" } }); return; }
    await pool.execute("INSERT INTO traitement (clinic_id,IdAdm,DateTraite,JourTraite,HeureTraite,Traitement_Pat) VALUES (?,?,?,?,?,?)", [Number(claims.clinicId), id, date, day, time, treatment]);
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub));
    response.status(201).json({ saved: true });
  } catch (error) { next(error); }
});

app.post("/api/hospitalisations/:id/prescriptions", requireAuth, requirePermission("prescription", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const id = /^\d+$/.test(String(request.params.id)) ? Number(request.params.id) : Number.NaN;
  const itemsValue = isRecord(request.body) ? request.body.items : undefined;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(id) || id <= 0 || !Array.isArray(itemsValue) || itemsValue.length < 1 || itemsValue.length > 50) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const items = itemsValue.map((item) => {
    if (!isRecord(item)) return null;
    const productId = Number(item.productId), quantity = Number(item.quantity), instructions = typeof item.instructions === "string" ? item.instructions.trim() : "";
    return Number.isSafeInteger(productId) && productId > 0 && Number.isFinite(quantity) && quantity > 0 && quantity <= 1_000_000 && instructions.length <= 100 ? { productId, quantity, instructions } : null;
  });
  if (items.some((item) => item === null)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [stays] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM hospitalisation WHERE clinic_id=? AND IdAdm=? AND DateSortie IS NULL LIMIT 1 FOR UPDATE", [Number(claims.clinicId), id]);
    if (!stays.length) { await connection.rollback(); response.status(404).json({ error: { code: "active_hospitalization_not_found" } }); return; }
    const priced: Array<{ productId: number; quantity: number; instructions: string; price: number }> = [];
    let total = 0;
    for (const item of items) {
      if (!item) continue;
      const [products] = await connection.execute<RowDataPacket[]>("SELECT pua FROM tproduit WHERE code_prod=? AND hospelyvia_active=1 LIMIT 1", [item.productId]);
      if (!products.length) { await connection.rollback(); response.status(400).json({ error: { code: "invalid_product_catalog_item" } }); return; }
      const price = Number(products[0].pua ?? 0);
      if (!Number.isFinite(price) || price < 0) { await connection.rollback(); response.status(400).json({ error: { code: "invalid_product_catalog_item" } }); return; }
      priced.push({ ...item, price }); total += price * item.quantity;
    }
    const number = `RX${Date.now().toString(36).toUpperCase().padStart(9, "0")}${randomBytes(2).toString("hex").toUpperCase()}`;
    await connection.execute("INSERT INTO tcommande (num_cde,date_cde,idregle,mont_fact,mont_paye,apurer,IDCons,IdAdm,statutPres,IdPatient) VALUES (?,CURRENT_DATE,'CREDIT',?,0,0,NULL,?,'1',?)", [number, total, id, Number(stays[0].IdPat)]);
    for (const item of priced) await connection.execute("INSERT INTO tligne_commande (num_cde,code_prod,qte_cde,pu,pa,qte_stock,ModEmploi) VALUES (?,?,?, ?,0,0,?)", [number, item.productId, item.quantity, item.price, item.instructions || null]);
    await connection.commit();
    response.status(201).json({ orderNumber: number, saved: priced.length });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.get("/api/hospitalisations", requireAuth, requirePermission("hospitalization", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const from = typeof request.query.from === "string" ? request.query.from : undefined;
  const to = typeof request.query.to === "string" ? request.query.to : undefined;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if ((from !== undefined || to !== undefined) && (from === undefined || to === undefined || !validDateOnly(from) || !validDateOnly(to) || from > to)) {
    response.status(400).json({ error: { code: "invalid_input" } }); return;
  }
  try {
    const clinicId = Number(claims.clinicId);
    const [active, recent, patientRows, doctorRows, roomRows] = await Promise.all([
      loadHospitalStayList(clinicId, true, from, to),
      loadHospitalStayList(clinicId, false, from, to),
      pool.execute<RowDataPacket[]>("SELECT IdPat, NomPat FROM patient WHERE clinic_id = ? ORDER BY NomPat, IdPat", [clinicId]).then(([rows]) => rows),
      pool.execute<RowDataPacket[]>("SELECT m.idmed, m.noms_med, s.libelle_spec FROM medecin m INNER JOIN specialite s ON s.idSpec = m.idspec ORDER BY s.libelle_spec, m.noms_med").then(([rows]) => rows),
      pool.execute<RowDataPacket[]>(
        `SELECT c.IdCh, c.NomCh, c.CapaciteCh, COUNT(h.IdAdm) AS occupied
         FROM chambre c
         LEFT JOIN hospitalisation h ON h.clinic_id = c.clinic_id AND h.IdCh = c.IdCh AND h.DateSortie IS NULL
         WHERE c.clinic_id = ?
         GROUP BY c.IdCh, c.NomCh, c.CapaciteCh
         ORDER BY c.NomCh, c.IdCh`,
        [clinicId],
      ).then(([rows]) => rows),
    ]);
    response.json({
      active, recent,
      patients: patientRows.map((row) => ({ id: Number(row.IdPat), name: String(row.NomPat) })),
      doctors: doctorRows.map((row) => ({ id: Number(row.idmed), name: String(row.noms_med), specialty: String(row.libelle_spec) })),
      rooms: roomRows.map((row) => {
        const capacity = Number(row.CapaciteCh);
        const occupied = Number(row.occupied);
        return { id: Number(row.IdCh), name: String(row.NomCh), capacity, occupied, free: Math.max(0, capacity - occupied) };
      }),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/patients/:id/consultation-options", requireAuth, requirePermission("hospitalization", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const patientId = Number(request.params.id);
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT c.IDCons AS id,c.IDRDV AS appointmentId,DATE_FORMAT(c.dateCons,'%Y-%m-%d') AS date,TIME_FORMAT(c.HeureCons,'%H:%i') AS time,COALESCE(NULLIF(c.author_name,''),m.noms_med,'') AS doctor,COALESCE(NULLIF(c.Diagnostic,''),NULLIF(c.plainte,''),'Consultation clinique') AS reason
       FROM consultation c LEFT JOIN medecin m ON m.idmed=c.idmed WHERE c.clinic_id=? AND c.IdPat=? ORDER BY c.dateCons DESC,c.HeureCons DESC,c.IDCons DESC LIMIT 100`,
      [Number(claims.clinicId), patientId],
    );
    response.json({ consultations: rows.map((row) => ({ id: Number(row.id), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), date: String(row.date), time: String(row.time), doctor: String(row.doctor), reason: String(row.reason) })) });
  } catch (error) { next(error); }
});

app.post("/api/hospitalisations/rooms", requireAuth, requirePermission("hospitalization", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const name = isRecord(body) && typeof body.name === "string" ? body.name.trim() : "";
  const capacity = isRecord(body) ? Number(body.capacity) : Number.NaN;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!name || name.length > 100 || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 500) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    const [result] = await pool.execute<ResultSetHeader>("INSERT INTO chambre (clinic_id, NomCh, CapaciteCh, EtatCh) VALUES (?, ?, ?, 0)", [Number(claims.clinicId), name, capacity]);
    response.status(201).json({ id: Number(result.insertId) });
  } catch (error) {
    if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
      response.status(409).json({ error: { code: "room_name_exists" } });
      return;
    }
    next(error);
  }
});

app.post("/api/hospitalisations", requireAuth, requirePermission("hospitalization", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  const patientId = isRecord(body) && Number.isSafeInteger(body.patientId) && Number(body.patientId) > 0 ? Number(body.patientId) : Number.NaN;
  const consultationId = isRecord(body) && body.consultationId !== undefined && body.consultationId !== null && body.consultationId !== "" ? Number(body.consultationId) : null;
  const doctorId = isRecord(body) && Number.isSafeInteger(body.doctorId) && Number(body.doctorId) > 0 ? Number(body.doctorId) : Number.NaN;
  const roomId = isRecord(body) && Number.isSafeInteger(body.roomId) && Number(body.roomId) > 0 ? Number(body.roomId) : Number.NaN;
  const admissionDate = isRecord(body) && typeof body.admissionDate === "string" ? body.admissionDate : "";
  const admissionTime = isRecord(body) && typeof body.admissionTime === "string" ? body.admissionTime : "";
  const admissionType = isRecord(body) && typeof body.admissionType === "string" ? body.admissionType.trim() : "";
  const admissionReason = isRecord(body) && typeof body.admissionReason === "string" ? body.admissionReason.trim() : "";
  const companionName = isRecord(body) && typeof body.companionName === "string" ? body.companionName.trim() : "";
  const companionRelation = isRecord(body) && typeof body.companionRelation === "string" ? body.companionRelation.trim() : "";
  if (!Number.isSafeInteger(patientId) || !Number.isSafeInteger(doctorId) || !Number.isSafeInteger(roomId) || (consultationId !== null && (!Number.isSafeInteger(consultationId) || consultationId <= 0))
    || !validDateOnly(admissionDate) || !validTime(admissionTime)
    || !admissionType || admissionType.length > 30 || !admissionReason || admissionReason.length > 255
    || companionName.length > 100 || companionRelation.length > 50) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [patients] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1 FOR UPDATE", [clinicId, patientId]);
    if (!patients.length) {
      await connection.rollback();
      response.status(404).json({ error: { code: "patient_not_found" } });
      return;
    }
    if (consultationId !== null) {
      const [consultations] = await connection.execute<RowDataPacket[]>("SELECT IDCons FROM consultation WHERE clinic_id=? AND IDCons=? AND IdPat=? LIMIT 1 FOR UPDATE", [clinicId, consultationId, patientId]);
      if (!consultations.length) {
        await connection.rollback();
        response.status(409).json({ error: { code: "consultation_patient_mismatch" } });
        return;
      }
    }
    const [existingStays] = await connection.execute<RowDataPacket[]>("SELECT IdAdm FROM hospitalisation WHERE clinic_id = ? AND IdPat = ? AND DateSortie IS NULL LIMIT 1", [clinicId, patientId]);
    if (existingStays.length) {
      await connection.rollback();
      response.status(409).json({ error: { code: "patient_already_hospitalized" } });
      return;
    }
    const [doctors] = await connection.execute<RowDataPacket[]>("SELECT idmed FROM medecin WHERE idmed = ? LIMIT 1", [doctorId]);
    if (!doctors.length) {
      await connection.rollback();
      response.status(404).json({ error: { code: "doctor_not_found" } });
      return;
    }
    const [rooms] = await connection.execute<RowDataPacket[]>("SELECT IdCh, CapaciteCh FROM chambre WHERE clinic_id = ? AND IdCh = ? LIMIT 1 FOR UPDATE", [clinicId, roomId]);
    if (!rooms.length) {
      await connection.rollback();
      response.status(404).json({ error: { code: "room_not_found" } });
      return;
    }
    const [occupiedStays] = await connection.execute<RowDataPacket[]>("SELECT IdAdm FROM hospitalisation WHERE clinic_id = ? AND IdCh = ? AND DateSortie IS NULL FOR UPDATE", [clinicId, roomId]);
    const occupied = occupiedStays.length;
    if (occupied >= Number(rooms[0].CapaciteCh)) {
      await connection.rollback();
      response.status(409).json({ error: { code: "room_full" } });
      return;
    }
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO hospitalisation
       (clinic_id, IdPat, IDCons, idmed, IdCh, DateAdm, HeureAdm, TypeAdm, MotifAdm, NomAccompagnant, LienParental,
        DateSortie, HeureSortie, MotifSortie, Observation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)`,
      [clinicId, patientId, consultationId, doctorId, roomId, admissionDate, admissionTime, admissionType, admissionReason, companionName || null, companionRelation || null],
    );
    await connection.execute<ResultSetHeader>("UPDATE chambre SET EtatCh = ? WHERE clinic_id = ? AND IdCh = ?", [occupied + 1, clinicId, roomId]);
    await connection.commit();
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
    response.status(201).json({ id: Number(result.insertId) });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.patch("/api/hospitalisations/:id/discharge", requireAuth, requirePermission("hospitalization", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const admissionId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const dischargeDate = isRecord(body) && typeof body.dischargeDate === "string" ? body.dischargeDate : "";
  const dischargeTime = isRecord(body) && typeof body.dischargeTime === "string" ? body.dischargeTime : "";
  const dischargeReason = isRecord(body) && typeof body.dischargeReason === "string" ? body.dischargeReason.trim() : "";
  const observation = isRecord(body) && typeof body.observation === "string" ? body.observation.trim() : "";
  const dischargeType = isRecord(body) && body.dischargeType === "transfert_externe" ? "transfert_externe" : "standard";
  const destinationFacility = isRecord(body) && typeof body.destinationFacility === "string" ? body.destinationFacility.trim() : "";
  const destinationService = isRecord(body) && typeof body.destinationService === "string" ? body.destinationService.trim() : "";
  const transferMedicalReason = isRecord(body) && typeof body.transferMedicalReason === "string" ? body.transferMedicalReason.trim() : "";
  const transferDocuments = isRecord(body) && typeof body.transferDocuments === "string" ? body.transferDocuments.trim() : "";
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(admissionId) || admissionId <= 0 || !validDateOnly(dischargeDate) || !validTime(dischargeTime)
    || !dischargeReason || dischargeReason.length > 50 || observation.length > 20000
    || (dischargeType === "transfert_externe" && (!destinationFacility || destinationFacility.length > 180 || !destinationService || destinationService.length > 120 || !transferMedicalReason || transferMedicalReason.length > 20000 || transferDocuments.length > 20000))) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const connection = await pool.getConnection();
  const clinicId = Number(claims.clinicId);
  try {
    await connection.beginTransaction();
    const [candidateStays] = await connection.execute<RowDataPacket[]>(
      "SELECT IdCh FROM hospitalisation WHERE clinic_id = ? AND IdAdm = ? AND DateSortie IS NULL LIMIT 1",
      [clinicId, admissionId],
    );
    const candidate = candidateStays[0];
    if (!candidate) {
      await connection.rollback();
      response.status(404).json({ error: { code: "active_hospitalization_not_found" } });
      return;
    }
    await connection.execute<RowDataPacket[]>("SELECT IdCh FROM chambre WHERE clinic_id = ? AND IdCh = ? LIMIT 1 FOR UPDATE", [clinicId, Number(candidate.IdCh)]);
    const [stays] = await connection.execute<RowDataPacket[]>(
      `SELECT IdAdm, IdCh, DATE_FORMAT(DateAdm, '%Y-%m-%d') AS DateAdm, TIME_FORMAT(HeureAdm, '%H:%i') AS HeureAdm
       FROM hospitalisation WHERE clinic_id = ? AND IdAdm = ? AND DateSortie IS NULL LIMIT 1 FOR UPDATE`,
      [clinicId, admissionId],
    );
    const stay = stays[0];
    if (!stay) {
      await connection.rollback();
      response.status(409).json({ error: { code: "active_hospitalization_not_found" } });
      return;
    }
    if (`${dischargeDate} ${dischargeTime}` < `${String(stay.DateAdm)} ${String(stay.HeureAdm)}`) {
      await connection.rollback();
      response.status(400).json({ error: { code: "discharge_before_admission" } });
      return;
    }
    const [updated] = await connection.execute<ResultSetHeader>(
      `UPDATE hospitalisation SET DateSortie = ?, HeureSortie = ?, MotifSortie = ?, Observation = ?,TypeSortie=?,EtablissementDestination=?,ServiceDestination=?,MotifMedicalTransfert=?,DocumentsTransmis=?
       WHERE clinic_id = ? AND IdAdm = ? AND DateSortie IS NULL`,
      [dischargeDate, dischargeTime, dischargeReason, observation || null, dischargeType, dischargeType === "transfert_externe" ? destinationFacility : null, dischargeType === "transfert_externe" ? destinationService : null, dischargeType === "transfert_externe" ? transferMedicalReason : null, dischargeType === "transfert_externe" ? (transferDocuments || null) : null, clinicId, admissionId],
    );
    if (updated.affectedRows !== 1) {
      await connection.rollback();
      response.status(409).json({ error: { code: "active_hospitalization_not_found" } });
      return;
    }
    const [occupancy] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS occupied FROM hospitalisation WHERE clinic_id = ? AND IdCh = ? AND DateSortie IS NULL", [clinicId, Number(stay.IdCh)]);
    await connection.execute<ResultSetHeader>("UPDATE chambre SET EtatCh = ? WHERE clinic_id = ? AND IdCh = ?", [Number(occupancy[0]?.occupied ?? 0), clinicId, Number(stay.IdCh)]);
    await connection.commit();
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
    response.json({ id: admissionId });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

function requireLinkedDoctor(_request: Request, response: Response, next: NextFunction): void {
  const claims: unknown = response.locals.auth;
  const doctorId: unknown = response.locals.doctorId;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(doctorId) || Number(doctorId) <= 0) {
    response.status(403).json({ error: { code: "doctor_not_linked" } });
    return;
  }
  next();
}

function clinicalNoteField(value: unknown, maximum: number, optional = false): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length > maximum || (!optional && text.length === 0)) return null;
  return text;
}

async function loadPatientConsultationHistory(clinicId: number, patientId: number) {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT c.IDCons, c.IDRDV, DATE_FORMAT(c.dateCons, '%Y-%m-%d') AS dateCons,
            TIME_FORMAT(c.HeureCons, '%H:%i') AS HeureCons,
            m.noms_med, s.libelle_spec,
            c.plainte, c.examenClinique, c.Diagnostic, c.trait_soins, c.hma, c.CA,
            c.author_name, c.idmed
     FROM consultation c
     LEFT JOIN medecin m ON m.idmed = c.idmed
     LEFT JOIN specialite s ON s.idSpec = m.idspec
     WHERE c.clinic_id = ? AND c.IdPat = ?
     ORDER BY c.dateCons DESC, c.HeureCons DESC, c.IDCons DESC
     LIMIT 100`,
    [clinicId, patientId],
  );
  return rows.map((row) => ({
    id: Number(row.IDCons),
    appointmentId: row.IDRDV === null ? Number(row.IDCons) : Number(row.IDRDV),
    date: String(row.dateCons),
    time: String(row.HeureCons),
    doctor: row.noms_med === null ? `Médecin #${Number(row.idmed)}` : String(row.noms_med),
    specialty: row.libelle_spec === null ? "—" : String(row.libelle_spec),
    plainte: String(row.plainte),
    examenClinique: String(row.examenClinique),
    diagnostic: String(row.Diagnostic),
    traitSoins: String(row.trait_soins),
    hma: String(row.hma),
    ca: String(row.CA),
    consultedAt: `${String(row.dateCons)}T${String(row.HeureCons)}:00`,
    authorName: row.author_name === null ? String(row.noms_med ?? `Médecin #${Number(row.idmed)}`) : String(row.author_name),
  }));
}

app.get(
  "/api/vitals/intake-requests",
  requireAuth,
  requirePermission("vitalsIntake", "read"),
  async (_request, response, next) => {
    const claims: unknown = response.locals.auth;
    if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT q.id, q.IdPat AS patientId, p.NomPat AS patientName, q.IDRDV AS appointmentId,
                DATE_FORMAT(r.DateRDV,'%Y-%m-%d') AS appointmentDate, TIME_FORMAT(r.HeureRDV,'%H:%i') AS appointmentTime,
                DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i') AS createdAt
         FROM vitals_intake_requests q INNER JOIN patient p ON p.clinic_id=q.clinic_id AND p.IdPat=q.IdPat
         LEFT JOIN rendezvous r ON r.clinic_id=q.clinic_id AND r.IDRDV=q.IDRDV
         WHERE q.clinic_id=? AND q.status='pending' ORDER BY q.created_at, q.id LIMIT 500`,
        [Number(claims.clinicId)],
      );
      response.json({ requests: rows.map((row) => ({ id: Number(row.id), patientId: Number(row.patientId), patientName: String(row.patientName), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), appointmentDate: row.appointmentDate === null ? null : String(row.appointmentDate), appointmentTime: row.appointmentTime === null ? null : String(row.appointmentTime), createdAt: String(row.createdAt) })) });
    } catch (error) { next(error); }
  },
);

app.post("/api/vitals/intake-requests", requireAuth, requirePermission("consultation", "read"), requireLinkedDoctor, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const patientId = isRecord(body) ? Number(body.patientId) : NaN;
  const appointmentId = isRecord(body) && body.appointmentId !== undefined && body.appointmentId !== null ? Number(body.appointmentId) : null;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || (appointmentId !== null && (!Number.isSafeInteger(appointmentId) || appointmentId <= 0))) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    const [patients] = await pool.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=? LIMIT 1", [clinicId, patientId]);
    if (!patients.length) { response.status(404).json({ error: { code: "patient_not_found" } }); return; }
    if (appointmentId !== null) {
      const doctorId = Number(response.locals.doctorId);
      const [appointments] = await pool.execute<RowDataPacket[]>(`SELECT r.IdPat FROM rendezvous r INNER JOIN medecin assigned ON assigned.idmed=r.idmed INNER JOIN medecin linked ON linked.idmed=? WHERE r.clinic_id=? AND r.IDRDV=? AND r.IdPat=? AND (r.idmed=? OR assigned.idspec=linked.idspec OR ${extraServiceSql("r.clinic_id","assigned.idspec","linked.idmed")}) LIMIT 1`, [doctorId, clinicId, appointmentId, patientId, doctorId]);
      if (!appointments.length) { response.status(409).json({ error: { code: "appointment_patient_mismatch" } }); return; }
    }
    const [existing] = appointmentId === null
      ? await pool.execute<RowDataPacket[]>("SELECT id FROM vitals_intake_requests WHERE clinic_id=? AND IdPat=? AND IDRDV IS NULL AND status='pending' LIMIT 1", [clinicId, patientId])
      : await pool.execute<RowDataPacket[]>("SELECT id FROM vitals_intake_requests WHERE clinic_id=? AND IdPat=? AND IDRDV=? AND status='pending' LIMIT 1", [clinicId, patientId, appointmentId]);
    if (existing.length) { response.json({ id: Number(existing[0].id), alreadyPending: true }); return; }
    const [result] = await pool.execute<ResultSetHeader>("INSERT INTO vitals_intake_requests (clinic_id, IdPat, IDRDV, requested_by_user_id) VALUES (?, ?, ?, ?)", [clinicId, patientId, appointmentId, Number(claims.sub)]);
    response.status(201).json({ id: result.insertId });
  } catch (error) { next(error); }
});

app.post("/api/vitals/intake-requests/:id/record", requireAuth, requirePermission("vitalsIntake", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const id = Number(request.params.id);
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const keys = ["temperature", "weight", "height", "pt", "systolic", "diastolic", "pulse"] as const;
  const values = keys.map((key) => {
    if (!isRecord(body) || body[key] === undefined || body[key] === "") return null;
    const value = Number(body[key]);
    return Number.isFinite(value) && value >= 0 && value < 10000 ? value : NaN;
  });
  if (!Number.isSafeInteger(id) || id <= 0 || values.some((value) => Number.isNaN(value)) || values.every((value) => value === null)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [requests] = await connection.execute<RowDataPacket[]>("SELECT IdPat, IDRDV FROM vitals_intake_requests WHERE clinic_id=? AND id=? AND status='pending' FOR UPDATE", [Number(claims.clinicId), id]);
    if (!requests.length) { await connection.rollback(); response.status(404).json({ error: { code: "intake_request_not_found" } }); return; }
    const patientId = Number(requests[0].IdPat);
    const [insert] = await connection.execute<ResultSetHeader>("INSERT INTO preleverecept (clinic_id, IdPat, IDRDV, DatePrel, HeurePrel, Temperature, poids, taille, pt, ta_systolique, ta_diastolique, pouls, recorded_by_user_id) VALUES (?, ?, ?, CURRENT_DATE, CURRENT_TIME, ?, ?, ?, ?, ?, ?, ?, ?)", [Number(claims.clinicId), patientId, requests[0].IDRDV === null ? null : Number(requests[0].IDRDV), ...values, Number(claims.sub)]);
    await connection.execute("UPDATE vitals_intake_requests SET status='completed', completed_by_user_id=?, completed_prelevement_id=?, completed_at=NOW() WHERE clinic_id=? AND id=?", [Number(claims.sub), insert.insertId, Number(claims.clinicId), id]);
    await connection.commit();
    response.status(201).json({ id: insert.insertId, patientId });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.get("/api/patients/:id/vitals", requireAuth, requirePermission("consultation", "read"), requireLinkedDoctor, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const patientId = Number(request.params.id);
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  try {
    const current = request.query.context === "current";
    const appointmentId = request.query.appointmentId === undefined ? null : Number(request.query.appointmentId);
    if(current && appointmentId !== null && (!Number.isSafeInteger(appointmentId)||appointmentId<1)){response.status(400).json({error:{code:"invalid_appointment"}});return;}
    const restriction = !current ? "" : appointmentId !== null ? " AND IDRDV=?" : " AND DatePrel=CURRENT_DATE AND IDRDV IS NULL AND IDCons IS NULL";
    const [rows] = await pool.execute<RowDataPacket[]>("SELECT IdPrel,IDRDV,IDCons,DATE_FORMAT(DatePrel,'%Y-%m-%d') AS date,TIME_FORMAT(HeurePrel,'%H:%i') AS time,Temperature,poids,taille,pt,ta_systolique,ta_diastolique,pouls FROM preleverecept WHERE clinic_id=? AND IdPat=?" + restriction + " ORDER BY DatePrel DESC,HeurePrel DESC,IdPrel DESC LIMIT 1", [Number(claims.clinicId), patientId,...(current&&appointmentId!==null?[appointmentId]:[])]);
    const row = rows[0];
    response.json({ vitals: row ? { id: Number(row.IdPrel), appointmentId: row.IDRDV === null ? null : Number(row.IDRDV), consultationId: row.IDCons === null ? null : Number(row.IDCons), date: String(row.date), time: String(row.time), temperature: row.Temperature === null ? null : Number(row.Temperature), weight: row.poids === null ? null : Number(row.poids), height: row.taille === null ? null : Number(row.taille), pt: row.pt === null ? null : Number(row.pt), systolic: row.ta_systolique === null ? null : Number(row.ta_systolique), diastolic: row.ta_diastolique === null ? null : Number(row.ta_diastolique), pulse: row.pouls === null ? null : Number(row.pouls) } : null });
  } catch (error) { next(error); }
});

app.get("/api/patients/:id/vitals/history", requireAuth, requirePermission("vitalsIntake", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const patientId = Number(request.params.id);
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT IdPrel,IDRDV,IDCons,DATE_FORMAT(DatePrel,'%Y-%m-%d') AS date,TIME_FORMAT(HeurePrel,'%H:%i') AS time,Temperature,poids,taille,pt,ta_systolique,ta_diastolique,pouls FROM preleverecept WHERE clinic_id=? AND IdPat=? ORDER BY DatePrel DESC,HeurePrel DESC,IdPrel DESC LIMIT 100",
      [Number(claims.clinicId), patientId],
    );
    response.json({ vitals: rows.map((row) => ({ id: Number(row.IdPrel), appointmentId: row.IDRDV === null ? null : Number(row.IDRDV), consultationId: row.IDCons === null ? null : Number(row.IDCons), date: String(row.date), time: String(row.time), temperature: row.Temperature === null ? null : Number(row.Temperature), weight: row.poids === null ? null : Number(row.poids), height: row.taille === null ? null : Number(row.taille), pt: row.pt === null ? null : Number(row.pt), systolic: row.ta_systolique === null ? null : Number(row.ta_systolique), diastolic: row.ta_diastolique === null ? null : Number(row.ta_diastolique), pulse: row.pouls === null ? null : Number(row.pouls) })) });
  } catch (error) { next(error); }
});

app.get("/api/vitals/monitoring", requireAuth, requirePermission("vitalsMonitoring", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT v.IdPrel AS id,v.IDRDV AS appointmentId,v.IdPat AS patientId,p.NomPat AS patientName,p.SexePat AS gender,
              DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS birthDate,
              DATE_FORMAT(v.DatePrel, '%Y-%m-%d') AS date, TIME_FORMAT(v.HeurePrel, '%H:%i') AS time,
              v.Temperature AS temperature, v.poids AS weight, v.taille AS height, v.pt AS pt,
              v.ta_systolique AS systolic, v.ta_diastolique AS diastolic, v.pouls AS pulse
       FROM preleverecept v INNER JOIN patient p ON p.clinic_id=v.clinic_id AND p.IdPat=v.IdPat
       WHERE v.clinic_id=? ORDER BY v.DatePrel DESC, v.HeurePrel DESC, v.IdPrel DESC LIMIT 2000`,
      [Number(claims.clinicId)],
    );
    response.json({ vitals: rows.map((row) => ({
      id: Number(row.id), appointmentId: row.appointmentId === null ? null : Number(row.appointmentId), patientId: Number(row.patientId), patientName: String(row.patientName), gender: String(row.gender),
      birthDate: row.birthDate === null ? null : String(row.birthDate), date: String(row.date), time: String(row.time),
      temperature: row.temperature === null ? null : Number(row.temperature), weight: row.weight === null ? null : Number(row.weight),
      height: row.height === null ? null : Number(row.height), pt: row.pt === null ? null : Number(row.pt),
      systolic: row.systolic === null ? null : Number(row.systolic), diastolic: row.diastolic === null ? null : Number(row.diastolic),
      pulse: row.pulse === null ? null : Number(row.pulse),
    })) });
  } catch (error) { next(error); }
});

app.get("/api/maternity", requireAuth, requirePermission("maternity", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT e.id, e.patient_id AS patientId, p.NomPat AS patientName, p.SexePat AS gender,
              DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS birthDate, e.doctor_id AS doctorId,
              DATE_FORMAT(e.last_menstrual_date, '%Y-%m-%d') AS lastMenstrualDate,
              DATE_FORMAT(e.estimated_delivery_date, '%Y-%m-%d') AS estimatedDeliveryDate,
              e.gravida, e.parity, e.status, DATE_FORMAT(e.delivery_date, '%Y-%m-%d') AS deliveryDate,
              e.delivery_outcome AS deliveryOutcome
       FROM maternity_episodes e INNER JOIN patient p ON p.clinic_id=e.clinic_id AND p.IdPat=e.patient_id
       WHERE e.clinic_id=? ORDER BY FIELD(e.status,'ongoing','delivered','closed'), e.estimated_delivery_date, e.id DESC`,
      [clinicId],
    );
    const [patients] = await pool.execute<RowDataPacket[]>("SELECT IdPat AS id, NomPat AS name, SexePat AS gender, DATE_FORMAT(DateNaisPat,'%Y-%m-%d') AS birthDate FROM patient WHERE clinic_id=? ORDER BY NomPat", [clinicId]);
    const [visitRows] = await pool.execute<RowDataPacket[]>(
      `SELECT v.id, v.episode_id AS episodeId, DATE_FORMAT(v.visit_date, '%Y-%m-%d') AS date,
              v.gestational_weeks AS gestationalWeeks, v.weight, v.systolic, v.diastolic,
              v.fetal_heart_rate AS fetalHeartRate, v.fundal_height AS fundalHeight,
              v.complaint, v.assessment, v.plan
       FROM maternity_visits v WHERE v.clinic_id=? ORDER BY v.visit_date DESC, v.id DESC`, [clinicId],
    );
    const visits = new Map<number, Array<Record<string, unknown>>>();
    for (const row of visitRows) {
      const episodeId = Number(row.episodeId);
      const list = visits.get(episodeId) ?? [];
      list.push({ id: Number(row.id), date: String(row.date), gestationalWeeks: row.gestationalWeeks === null ? null : Number(row.gestationalWeeks), weight: row.weight === null ? null : Number(row.weight), systolic: row.systolic === null ? null : Number(row.systolic), diastolic: row.diastolic === null ? null : Number(row.diastolic), fetalHeartRate: row.fetalHeartRate === null ? null : Number(row.fetalHeartRate), fundalHeight: row.fundalHeight === null ? null : Number(row.fundalHeight), complaint: row.complaint === null ? null : String(row.complaint), assessment: row.assessment === null ? null : String(row.assessment), plan: row.plan === null ? null : String(row.plan) });
      visits.set(episodeId, list);
    }
    response.json({ episodes: rows.map((row) => ({ id: Number(row.id), patientId: Number(row.patientId), patientName: String(row.patientName), gender: String(row.gender), birthDate: row.birthDate === null ? null : String(row.birthDate), doctorId: row.doctorId === null ? null : Number(row.doctorId), lastMenstrualDate: row.lastMenstrualDate === null ? null : String(row.lastMenstrualDate), estimatedDeliveryDate: row.estimatedDeliveryDate === null ? null : String(row.estimatedDeliveryDate), gravida: row.gravida === null ? null : Number(row.gravida), parity: row.parity === null ? null : Number(row.parity), status: String(row.status), deliveryDate: row.deliveryDate === null ? null : String(row.deliveryDate), deliveryOutcome: row.deliveryOutcome === null ? null : String(row.deliveryOutcome), visits: visits.get(Number(row.id)) ?? [] })), patients: patients.map((row) => ({ id: Number(row.id), name: String(row.name), gender: String(row.gender), birthDate: row.birthDate === null ? null : String(row.birthDate) })) });
  } catch (error) { next(error); }
});

app.post("/api/maternity/episodes", requireAuth, requirePermission("maternity", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const patientId = isRecord(body) ? Number(body.patientId) : Number.NaN;
  const lastMenstrualDate = isRecord(body) && typeof body.lastMenstrualDate === "string" && body.lastMenstrualDate ? body.lastMenstrualDate : null;
  const estimatedDeliveryDate = isRecord(body) && typeof body.estimatedDeliveryDate === "string" && body.estimatedDeliveryDate ? body.estimatedDeliveryDate : null;
  const gravida = isRecord(body) && body.gravida !== "" && body.gravida !== null && body.gravida !== undefined ? Number(body.gravida) : null;
  const parity = isRecord(body) && body.parity !== "" && body.parity !== null && body.parity !== undefined ? Number(body.parity) : null;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || (lastMenstrualDate !== null && !validDateOnly(lastMenstrualDate)) || (estimatedDeliveryDate !== null && !validDateOnly(estimatedDeliveryDate)) || (gravida !== null && (!Number.isInteger(gravida) || gravida < 0 || gravida > 30)) || (parity !== null && (!Number.isInteger(parity) || parity < 0 || parity > 30))) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [patients] = await pool.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=? LIMIT 1", [Number(claims.clinicId), patientId]);
    if (!patients.length) { response.status(404).json({ error: { code: "patient_not_found" } }); return; }
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO maternity_episodes (clinic_id, patient_id, doctor_id, last_menstrual_date, estimated_delivery_date, gravida, parity, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [Number(claims.clinicId), patientId, response.locals.doctorId ?? null, lastMenstrualDate, estimatedDeliveryDate, gravida, parity, Number(claims.sub)],
    );
    response.status(201).json({ id: Number(result.insertId), saved: true });
  } catch (error) { next(error); }
});

app.post("/api/maternity/episodes/:id/visits", requireAuth, requirePermission("maternity", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const episodeId = Number(request.params.id);
  const body: unknown = request.body;
  const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
  const nullableNumber = (key: string): number | null => isRecord(body) && body[key] !== undefined && body[key] !== null && body[key] !== "" ? Number(body[key]) : null;
  const gestationalWeeks = nullableNumber("gestationalWeeks");
  const weight = nullableNumber("weight"); const systolic = nullableNumber("systolic"); const diastolic = nullableNumber("diastolic");
  const fetalHeartRate = nullableNumber("fetalHeartRate"); const fundalHeight = nullableNumber("fundalHeight");
  const note = (key: string, limit: number): string | null => isRecord(body) && typeof body[key] === "string" && body[key].trim() ? body[key].trim().slice(0, limit) : null;
  const complaint = note("complaint", 5000); const assessment = note("assessment", 5000); const plan = note("plan", 5000);
  const nums = [gestationalWeeks, weight, systolic, diastolic, fetalHeartRate, fundalHeight];
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(episodeId) || episodeId <= 0 || !validDateOnly(date) || nums.some((value) => value !== null && !Number.isFinite(value)) || (gestationalWeeks !== null && (!Number.isInteger(gestationalWeeks) || gestationalWeeks < 0 || gestationalWeeks > 45))) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO maternity_visits (clinic_id, episode_id, visit_date, gestational_weeks, weight, systolic, diastolic, fetal_heart_rate, fundal_height, complaint, assessment, plan, recorded_by_user_id)
       SELECT ?, e.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM maternity_episodes e
       WHERE e.clinic_id=? AND e.id=? AND e.status='ongoing'`,
      [Number(claims.clinicId), date, gestationalWeeks, weight, systolic, diastolic, fetalHeartRate, fundalHeight, complaint, assessment, plan, Number(claims.sub), Number(claims.clinicId), episodeId],
    );
    if (!result.affectedRows) { response.status(404).json({ error: { code: "maternity_episode_not_found_or_closed" } }); return; }
    response.status(201).json({ id: Number(result.insertId), saved: true });
  } catch (error) { next(error); }
});

app.patch("/api/maternity/episodes/:id/outcome", requireAuth, requirePermission("maternity", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const episodeId = Number(request.params.id);
  const body: unknown = request.body;
  const status = isRecord(body) ? body.status : undefined;
  const deliveryDate = isRecord(body) && typeof body.deliveryDate === "string" && body.deliveryDate ? body.deliveryDate : null;
  const outcome = isRecord(body) && typeof body.deliveryOutcome === "string" ? body.deliveryOutcome.trim().slice(0, 255) : "";
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(episodeId) || episodeId <= 0 || (status !== "delivered" && status !== "closed") || (deliveryDate !== null && !validDateOnly(deliveryDate)) || (status === "delivered" && !deliveryDate)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const [result] = await pool.execute<ResultSetHeader>("UPDATE maternity_episodes SET status=?, delivery_date=?, delivery_outcome=? WHERE clinic_id=? AND id=? AND status='ongoing'", [status, deliveryDate, outcome || null, Number(claims.clinicId), episodeId]);
    if (!result.affectedRows) { response.status(404).json({ error: { code: "maternity_episode_not_found_or_closed" } }); return; }
    response.json({ saved: true });
  } catch (error) { next(error); }
});

app.get("/api/invoices", requireAuth, requirePermission("invoicePayment", "read"), async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    await syncAutomaticBilling(clinicId,Number(claims.sub));
    await syncCompanyCoverage(clinicId,Number(claims.sub));
    const [companyRows] = await pool.execute<RowDataPacket[]>(`SELECT ci.invoice_id,ci.covered_amount,co.name,(SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=ci.clinic_id AND a.invoice_id=ci.invoice_id AND a.reversal_payment_id IS NULL) AS companyPaid FROM clinic_company_invoices ci INNER JOIN clinic_billing_companies co ON co.clinic_id=ci.clinic_id AND co.id=ci.company_id WHERE ci.clinic_id=?`,[clinicId]);
    const companyShares=new Map(companyRows.map(row=>[Number(row.invoice_id),{name:String(row.name),covered:Number(row.covered_amount),paid:Number(row.companyPaid),balance:Math.max(0,Math.round((Number(row.covered_amount)-Number(row.companyPaid))*100))/100}]));
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT i.id, i.invoice_number AS invoiceNumber, DATE_FORMAT(i.invoice_date,'%Y-%m-%d') AS date,
              i.patient_id AS patientId, p.NomPat AS patientName,i.auto_episode_key AS autoEpisodeKey,i.currency,DATE_FORMAT(i.care_closed_on,'%Y-%m-%d') AS careClosedOn, i.status, i.total_amount AS total,
              COALESCE(SUM(pay.amount),0) AS paid
       FROM clinic_invoices i INNER JOIN patient p ON p.clinic_id=i.clinic_id AND p.IdPat=i.patient_id
       LEFT JOIN clinic_invoice_payments pay ON pay.clinic_id=i.clinic_id AND pay.invoice_id=i.id
       WHERE i.clinic_id=? GROUP BY i.id ORDER BY i.invoice_date DESC, i.id DESC`, [clinicId],
    );
    const itemRows = await readInvoiceItems(clinicId);
    const [paymentRows] = await pool.execute<RowDataPacket[]>("SELECT invoice_id AS invoiceId, amount, payment_method AS method, reference, DATE_FORMAT(paid_at,'%Y-%m-%d %H:%i') AS date FROM clinic_invoice_payments WHERE clinic_id=? ORDER BY paid_at DESC, id DESC", [clinicId]);
    const [patientRows] = await pool.execute<RowDataPacket[]>("SELECT p.IdPat AS id,p.NomPat AS name,p.SexePat AS gender,DATE_FORMAT(p.DateNaisPat,'%Y-%m-%d') AS birthDate,e.nom_entite AS entityName FROM patient p LEFT JOIN entite e ON e.clinic_id=p.clinic_id AND e.code_entite=p.code_entite WHERE p.clinic_id=? ORDER BY p.NomPat", [clinicId]);
    const [feeRows] = await pool.execute<RowDataPacket[]>("SELECT id,fee_code AS code,label,category,exam_category AS examCategory,unit_price AS unitPrice,active FROM clinic_fee_catalog WHERE clinic_id=? ORDER BY active DESC,category,label", [clinicId]);
    const [consultationActs] = await pool.execute<RowDataPacket[]>(`SELECT c.IdPat AS patientId,p.NomPat AS patientName,'consultation' AS sourceType,c.IDCons AS sourceId,DATE_FORMAT(c.dateCons,'%Y-%m-%d') AS date,'Frais de consultation' AS description,(SELECT f.id FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='consultation' AND f.fee_code='CONSULTATION' LIMIT 1) AS feeId,(SELECT f.label FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='consultation' AND f.fee_code='CONSULTATION' LIMIT 1) AS feeLabel,(SELECT f.unit_price FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='consultation' AND f.fee_code='CONSULTATION' LIMIT 1) AS unitPrice,1 AS quantity FROM consultation c INNER JOIN patient p ON p.clinic_id=c.clinic_id AND p.IdPat=c.IdPat LEFT JOIN clinic_invoice_items ii ON ii.clinic_id=c.clinic_id AND ii.source_type='consultation' AND ii.source_id=c.IDCons AND ii.source_date=c.dateCons WHERE c.clinic_id=? AND ii.id IS NULL`, [clinicId]);
    const [vitalActs] = await pool.execute<RowDataPacket[]>(`SELECT v.IdPat AS patientId,p.NomPat AS patientName,'vitals' AS sourceType,v.IdPrel AS sourceId,DATE_FORMAT(v.DatePrel,'%Y-%m-%d') AS date,'Prélèvement des signes vitaux' AS description,(SELECT f.id FROM clinic_fee_catalog f WHERE f.clinic_id=v.clinic_id AND f.active=1 AND f.category='vitals' AND f.fee_code='VITALS' LIMIT 1) AS feeId,(SELECT f.label FROM clinic_fee_catalog f WHERE f.clinic_id=v.clinic_id AND f.active=1 AND f.category='vitals' AND f.fee_code='VITALS' LIMIT 1) AS feeLabel,(SELECT f.unit_price FROM clinic_fee_catalog f WHERE f.clinic_id=v.clinic_id AND f.active=1 AND f.category='vitals' AND f.fee_code='VITALS' LIMIT 1) AS unitPrice,1 AS quantity FROM preleverecept v INNER JOIN patient p ON p.clinic_id=v.clinic_id AND p.IdPat=v.IdPat LEFT JOIN clinic_invoice_items ii ON ii.clinic_id=v.clinic_id AND ii.source_type='vitals' AND ii.source_id=v.IdPrel AND ii.source_date=v.DatePrel WHERE v.clinic_id=? AND ii.id IS NULL`, [clinicId]);
    const [examActs] = await pool.execute<RowDataPacket[]>(`SELECT c.IdPat AS patientId,p.NomPat AS patientName,'exam' AS sourceType,e.examenID AS sourceId,DATE_FORMAT(e.dateExamen,'%Y-%m-%d') AS date,COALESCE(NULLIF(e.designationExamen,''),el.LIBELLE,e.typeExamen) AS description,${examFeeExpression("id")} AS feeId,${examFeeExpression("label")} AS feeLabel,${examFeeExpression("unit_price")} AS unitPrice,1 AS quantity FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons INNER JOIN patient p ON p.clinic_id=c.clinic_id AND p.IdPat=c.IdPat LEFT JOIN examenlabo el ON el.id=e.idExamenLabo LEFT JOIN clinic_invoice_items ii ON ii.clinic_id=c.clinic_id AND ii.source_type='exam' AND ii.source_id=e.examenID AND ii.source_date=e.dateExamen WHERE c.clinic_id=? AND e.statut='Réalisé' AND e.execution_location='internal' AND ii.id IS NULL`, [clinicId]);
    const [hospitalStayRows] = await pool.execute<RowDataPacket[]>(`SELECT h.IdAdm AS admissionId,h.IdPat AS patientId,p.NomPat AS patientName,DATE_FORMAT(h.DateAdm,'%Y-%m-%d') AS startDate,DATE_FORMAT(LEAST(COALESCE(h.DateSortie,CURRENT_DATE),CURRENT_DATE),'%Y-%m-%d') AS endDate,h.IdCh AS currentRoomId,ch.NomCh AS currentRoomName FROM hospitalisation h INNER JOIN patient p ON p.clinic_id=h.clinic_id AND p.IdPat=h.IdPat INNER JOIN chambre ch ON ch.clinic_id=h.clinic_id AND ch.IdCh=h.IdCh WHERE h.clinic_id=? AND h.DateAdm<=CURRENT_DATE`, [clinicId]);
    const [roomTransferRows] = await pool.execute<RowDataPacket[]>("SELECT ht.IdAdm,ht.from_room_id,ht.to_room_id,DATE_FORMAT(ht.transfer_date,'%Y-%m-%d') AS date,TIME_FORMAT(ht.transfer_time,'%H:%i') AS time,fr.NomCh AS fromRoomName,tr.NomCh AS toRoomName FROM hospitalisation_transferts ht INNER JOIN chambre fr ON fr.clinic_id=ht.clinic_id AND fr.IdCh=ht.from_room_id INNER JOIN chambre tr ON tr.clinic_id=ht.clinic_id AND tr.IdCh=ht.to_room_id WHERE ht.clinic_id=? ORDER BY ht.IdAdm,ht.transfer_date,ht.transfer_time,ht.id", [clinicId]);
    const [dayFeeRows] = await pool.execute<RowDataPacket[]>("SELECT id,fee_code AS code,label,unit_price AS unitPrice FROM clinic_fee_catalog WHERE clinic_id=? AND category='hospital_day' AND active=1", [clinicId]);
    const dayFees = new Map(dayFeeRows.map((row) => [String(row.code), row]));
    const [invoicedStayDays] = await pool.execute<RowDataPacket[]>("SELECT source_id AS admissionId,DATE_FORMAT(source_date,'%Y-%m-%d') AS date FROM clinic_invoice_items WHERE clinic_id=? AND source_type='hospital_day'", [clinicId]);
    const chargedDays = new Set(invoicedStayDays.map((row) => `${Number(row.admissionId)}:${String(row.date)}`));
    const hospitalDays: RowDataPacket[] = [];
    for (const stay of hospitalStayRows) {
      const transfers = roomTransferRows.filter((row) => Number(row.IdAdm) === Number(stay.admissionId));
      const cursor = new Date(`${String(stay.startDate)}T00:00:00Z`), last = new Date(`${String(stay.endDate)}T00:00:00Z`);
      for (let guard = 0; cursor <= last && guard < 3660; guard++, cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        const date = cursor.toISOString().slice(0,10);
        if (chargedDays.has(`${Number(stay.admissionId)}:${date}`)) continue;
        const dayTransfers = transfers.filter((row) => String(row.date) <= date);
        const firstTransfer = transfers[0];
        const lastTransfer = dayTransfers.at(-1);
        const roomId = lastTransfer ? Number(lastTransfer.to_room_id) : firstTransfer ? Number(firstTransfer.from_room_id) : Number(stay.currentRoomId);
        const roomName = lastTransfer ? String(lastTransfer.toRoomName) : firstTransfer ? String(firstTransfer.fromRoomName) : String(stay.currentRoomName);
        const fee = dayFees.get(`ROOM-${roomId}`) ?? dayFees.get("HOSPITAL_DAY");
        if (fee) hospitalDays.push({ patientId: stay.patientId, patientName: stay.patientName, sourceType: "hospital_day", sourceId: stay.admissionId, date, description: `Frais chambre · ${roomName}`, feeId: fee.id, feeLabel: fee.label, unitPrice: fee.unitPrice, quantity: 1 } as RowDataPacket);
      }
    }
    const items = new Map<number, Array<Record<string, unknown>>>();
    for (const row of itemRows) { const id = Number(row.invoiceId); const list = items.get(id) ?? []; list.push(invoiceItemDto(row)); items.set(id, list); }
    const payments = new Map<number, Array<Record<string, unknown>>>();
    for (const row of paymentRows) { const id = Number(row.invoiceId); const list = payments.get(id) ?? []; list.push({ amount: Number(row.amount), method: String(row.method), reference: row.reference === null ? null : String(row.reference), date: String(row.date) }); payments.set(id, list); }
    const acts = [...consultationActs, ...vitalActs, ...examActs, ...hospitalDays].map((row) => ({ patientId: Number(row.patientId), patientName: String(row.patientName), sourceType: String(row.sourceType), sourceId: Number(row.sourceId), date: String(row.date), description: String(row.description), feeId: row.feeId === null ? null : Number(row.feeId), feeLabel: row.feeLabel === null ? null : String(row.feeLabel), unitPrice: Number(row.unitPrice ?? 0), quantity: Number(row.quantity) }));
    const [examCatalog] = await pool.query<RowDataPacket[]>("SELECT id,categorieExam AS category,LIBELLE AS name FROM examenlabo WHERE categorieExam IS NOT NULL AND LIBELLE IS NOT NULL ORDER BY categorieExam,LIBELLE");
    response.json({ invoices: rows.map((row) => ({ companyShare:companyShares.get(Number(row.id))??null, id: Number(row.id), invoiceNumber: String(row.invoiceNumber), date: String(row.date), patientId: Number(row.patientId), patientName: String(row.patientName), status: String(row.status),autoEpisodeKey:row.autoEpisodeKey??null,currency:String(row.currency),careClosedOn:row.careClosedOn??null, total: Number(row.total), paid: Number(row.paid), balance: Math.max(0, Number(row.total) - Number(row.paid)), items: items.get(Number(row.id)) ?? [], payments: payments.get(Number(row.id)) ?? [] })), patients: patientRows.map((row) => ({ id: Number(row.id), name: String(row.name),gender:row.gender,birthDate:row.birthDate??null,entityName:row.entityName })), fees: feeRows.map((row) => ({ id: Number(row.id), code: String(row.code), label: String(row.label), category: String(row.category), examCategory: row.examCategory ?? null, unitPrice: Number(row.unitPrice), active: Boolean(row.active) })), examCatalog: examCatalog.map(row => ({id:Number(row.id),category:String(row.category),name:String(row.name)})), billableActs: acts });
  } catch (error) { next(error); }
});

app.post("/api/invoices/fees", requireAuth, requirePermission("invoicePayment", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth; const body: unknown = request.body;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const code = isRecord(body) && typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const label = isRecord(body) && typeof body.label === "string" ? body.label.trim() : "";
  const category = isRecord(body) ? body.category : "";
  const unitPrice = isRecord(body) ? Number(body.unitPrice) : Number.NaN;
  if (!/^[A-Z0-9_-]{2,60}$/.test(code) || !label || label.length > 180 || !["consultation","vitals","exam","hospital_day","other"].includes(String(category)) || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000) { response.status(400).json({ error: { code: "invalid_fee" } }); return; }
  try { await pool.query("INSERT INTO clinic_fee_catalog (clinic_id,fee_code,label,category,unit_price) VALUES (?,?,?,?,?) ", [Number(claims.clinicId),code,label,category,unitPrice]); response.status(201).json({ saved:true }); }
  catch (error) { if (isRecord(error) && error.code === "ER_DUP_ENTRY") { response.status(409).json({error:{code:"fee_code_exists"}}); return; } next(error); }
});

app.put("/api/invoices/fees/:id", requireAuth, requirePermission("invoicePayment", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth; const body: unknown = request.body;
  if (!Number.isSafeInteger(Number(request.params.id)) || Number(request.params.id)<1) { response.status(400).json({error:{code:"invalid_fee_id"}}); return; }
  if (!isAuthClaims(claims)) { response.sendStatus(401); return; }
  if (!isRecord(body) || typeof body.label !== "string" || !body.label.trim() || body.label.trim().length > 180 || typeof body.unitPrice !== "number" || !Number.isFinite(body.unitPrice) || body.unitPrice < 0 || body.unitPrice > 1_000_000_000 || typeof body.active !== "boolean") { response.status(400).json({error:{code:"invalid_fee"}}); return; }
  try { const [result] = await pool.execute<ResultSetHeader>("UPDATE clinic_fee_catalog SET label=?,unit_price=?,active=? WHERE id=? AND clinic_id=?", [body.label.trim(),body.unitPrice,body.active?1:0,Number(request.params.id),Number(claims.clinicId)]); if (!result.affectedRows) { response.sendStatus(404); return; } response.json({saved:true}); } catch(error){next(error);}
});
app.delete("/api/invoices/fees/:id", requireAuth, requirePermission("invoicePayment", "delete"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!Number.isSafeInteger(Number(request.params.id)) || Number(request.params.id)<1) { response.status(400).json({error:{code:"invalid_fee_id"}}); return; }
  if (!isAuthClaims(claims)) { response.sendStatus(401); return; }
  try { const [result] = await pool.execute<ResultSetHeader>("UPDATE clinic_fee_catalog SET active=0 WHERE id=? AND clinic_id=?", [Number(request.params.id),Number(claims.clinicId)]); if (!result.affectedRows) { response.sendStatus(404); return; } response.json({saved:true}); } catch(error){next(error);}
});

app.post("/api/invoices", requireAuth, requirePermission("invoicePayment", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  const patientId = isRecord(body) ? Number(body.patientId) : Number.NaN;
  const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
  const itemsValue = isRecord(body) ? body.items : undefined;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || !validDateOnly(date) || !Array.isArray(itemsValue) || !itemsValue.length || itemsValue.length > 50) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const items = itemsValue.map((item) => {
    if (!isRecord(item)) return null;
    if(item.sourceType!==undefined&&!["manual","consultation","vitals","exam","hospital_day"].includes(String(item.sourceType)))return null;
    const description = typeof item.description === "string" ? item.description.trim() : "";
    const quantity = Number(item.quantity); const unitPrice = Number(item.unitPrice);
    const sourceType = ["manual","consultation","vitals","exam","hospital_day"].includes(String(item.sourceType)) ? String(item.sourceType) : "manual";
    if (sourceType === "exam" && quantity !== 1) return null;
    const sourceId = item.sourceId === null || item.sourceId === undefined ? null : Number(item.sourceId);
    const sourceDate = typeof item.sourceDate === "string" && validDateOnly(item.sourceDate) ? item.sourceDate : null;
    const feeId = item.feeId === null || item.feeId === undefined ? null : Number(item.feeId);
    return description && description.length <= 255 && Number.isFinite(quantity) && quantity > 0 && quantity <= 100000 && Number.isFinite(unitPrice) && unitPrice >= 0 && unitPrice <= 1_000_000_000
      ? { description, quantity, unitPrice, lineTotal: Math.round(quantity * unitPrice * 100) / 100, sourceType, sourceId, sourceDate, feeId }
      : null;
  });
  if (items.some((item) => item === null)) { response.status(400).json({ error: { code: "invalid_invoice_item" } }); return; }
  const total = Math.round(items.reduce((sum, item) => sum + (item?.lineTotal ?? 0), 0) * 100) / 100;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const clinicId = Number(claims.clinicId);
    await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[clinicId]);
    const [patients] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=? FOR UPDATE", [clinicId, patientId]);
    if (!patients.length) { await connection.rollback(); response.status(404).json({ error: { code: "patient_not_found" } }); return; }
    const [billingSettings]=await connection.execute<RowDataPacket[]>("SELECT currency FROM clinic_billing_settings WHERE clinic_id=?",[clinicId]);
    const invoiceCurrency=String(billingSettings[0]?.currency??"CDF");
    const invoiceNumber = `FAC-${new Date().toISOString().slice(0,10).replace(/-/g,"")}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const [invoice] = await connection.execute<ResultSetHeader>("INSERT INTO clinic_invoices (clinic_id, patient_id, invoice_number, invoice_date, total_amount, created_by_user_id,currency) VALUES (?,?,?,?,0,?,?)", [clinicId, patientId, invoiceNumber, date, Number(claims.sub),invoiceCurrency]);
    let actualTotal = 0;
    for (const item of items) if (item) {
      let price = item.unitPrice;
      if (item.sourceType !== "manual") {
        if (!item.sourceId || !item.feeId || !item.sourceDate) { await connection.rollback(); response.status(400).json({ error: { code: "invalid_billable_source" } }); return; }
        const [fees] = await connection.execute<RowDataPacket[]>("SELECT unit_price,category FROM clinic_fee_catalog WHERE clinic_id=? AND id=? AND active=1 LIMIT 1", [clinicId,item.feeId]);
        if (!fees.length) { await connection.rollback(); response.status(409).json({ error: { code: "fee_unavailable" } }); return; }
        const expectedCategory = item.sourceType === "consultation" ? "consultation" : item.sourceType === "vitals" ? "vitals" : item.sourceType === "exam" ? "exam" : "hospital_day";
        if (String(fees[0].category) !== expectedCategory) { await connection.rollback(); response.status(400).json({ error: { code: "fee_category_mismatch" } }); return; }
        price = Number(fees[0].unit_price);
        const sourceQuery = item.sourceType === "consultation"
          ? "SELECT 1 FROM consultation WHERE clinic_id=? AND IdPat=? AND IDCons=? AND dateCons=? LIMIT 1"
          : item.sourceType === "vitals"
            ? "SELECT 1 FROM preleverecept WHERE clinic_id=? AND IdPat=? AND IdPrel=? AND DatePrel=? LIMIT 1"
            : item.sourceType === "exam"
              ? "SELECT 1 FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons WHERE c.clinic_id=? AND c.IdPat=? AND e.examenID=? AND e.dateExamen=? AND e.statut='Réalisé' AND e.execution_location='internal' LIMIT 1"
              : "SELECT 1 FROM hospitalisation WHERE clinic_id=? AND IdPat=? AND IdAdm=? AND DateAdm<=? AND COALESCE(DateSortie,CURRENT_DATE)>=? LIMIT 1";
        const sourceParams = item.sourceType === "hospital_day" ? [clinicId,patientId,item.sourceId,item.sourceDate,item.sourceDate] : [clinicId,patientId,item.sourceId,item.sourceDate];
        const [sources] = await connection.execute<RowDataPacket[]>(sourceQuery, sourceParams);
        if (!sources.length) { await connection.rollback(); response.status(409).json({ error: { code: "billable_source_unavailable" } }); return; }
        if (item.sourceType === "exam") {
          const [resolved] = await connection.execute<RowDataPacket[]>(`SELECT ${examFeeExpression("id")} AS feeId FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons LEFT JOIN examenlabo el ON el.id=e.idExamenLabo WHERE e.examenID=? AND c.clinic_id=? AND e.execution_location='internal'`, [item.sourceId,clinicId]);
          if (Number(resolved[0]?.feeId) !== item.feeId || Math.round(item.unitPrice * 100) !== Math.round(price * 100)) { await connection.rollback(); response.status(409).json({error:{code:"exam_tariff_changed"}}); return; }
        }
        const [duplicate] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_invoice_items WHERE clinic_id=? AND source_type=? AND source_id=? AND source_date=? LIMIT 1 FOR UPDATE", [clinicId,item.sourceType,item.sourceId,item.sourceDate]);
        if (duplicate.length) { await connection.rollback(); response.status(409).json({ error: { code: "billable_source_already_invoiced" } }); return; }
      }
      const lineTotal = Math.round(item.quantity * price * 100) / 100;
      actualTotal += lineTotal;
      await connection.execute("INSERT INTO clinic_invoice_items (clinic_id, invoice_id, description, quantity, unit_price, line_total, fee_id, source_type, source_id, source_date) VALUES (?,?,?,?,?,?,?,?,?,?)", [clinicId, invoice.insertId, item.description, item.quantity, price, lineTotal, item.feeId, item.sourceType, item.sourceId, item.sourceDate]);
    }
    actualTotal = Math.round(actualTotal * 100) / 100;
    await connection.execute("UPDATE clinic_invoices SET total_amount=? WHERE clinic_id=? AND id=?", [actualTotal,clinicId,invoice.insertId]);
    await connection.commit();
    response.status(201).json({ id: Number(invoice.insertId), invoiceNumber, total: actualTotal, saved: true });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && error.code === "ER_DUP_ENTRY" && items.some((item) => item !== null && item.sourceType !== "manual")) { response.status(409).json({ error: { code: "billable_source_already_invoiced" } }); return; }
    next(error);
  } finally { connection.release(); }
});

app.post("/api/invoices/:id/payments", requireAuth, requirePermission("invoicePayment", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const invoiceId = Number(request.params.id);
  const body: unknown = request.body;
  const amount = isRecord(body) ? Number(body.amount) : Number.NaN;
  const method = isRecord(body) ? body.method : undefined;
  const reference = isRecord(body) && typeof body.reference === "string" ? body.reference.trim().slice(0,120) : null;
  const methods = ["cash", "mobile_money", "bank", "insurance", "other"];
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000 || typeof method !== "string" || !methods.includes(method)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const connection = await pool.getConnection();
  try {
    const clinicId = Number(claims.clinicId);
    await syncAutomaticBilling(clinicId,Number(claims.sub),connection);
    await syncCompanyCoverage(clinicId,Number(claims.sub));
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE",[clinicId]);
    const [invoices] = await connection.execute<RowDataPacket[]>("SELECT total_amount, status FROM clinic_invoices WHERE clinic_id=? AND id=? LIMIT 1 FOR UPDATE", [clinicId, invoiceId]);
    if (!invoices.length) { await connection.rollback(); response.status(404).json({ error: { code: "invoice_not_found" } }); return; }
    if (invoices[0].status === "cancelled") { await connection.rollback(); response.status(409).json({ error: { code: "invoice_cancelled" } }); return; }
    const [pendingRows]=await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_invoice_items WHERE clinic_id=? AND invoice_id=? AND pricing_pending=1 LIMIT 1",[clinicId,invoiceId]);
    if(pendingRows.length){await connection.rollback();response.status(409).json({error:{code:"invoice_pricing_pending"}});return;}
    const [paidRows] = await connection.execute<RowDataPacket[]>("SELECT COALESCE(SUM(amount),0) AS paid FROM clinic_invoice_payments WHERE clinic_id=? AND invoice_id=?", [clinicId, invoiceId]);
    const total = Math.round(Number(invoices[0].total_amount) * 100);
    const alreadyPaid = Math.round(Number(paidRows[0].paid) * 100);
    if (alreadyPaid >= total) { await connection.rollback(); response.status(409).json({ error: { code: "invoice_already_paid" } }); return; }
    const paymentCents = Math.round(amount * 100);
    const companyBalance=await companyInvoiceBalance(connection,clinicId,invoiceId);
    if(companyBalance && companyBalance.covered>0 && paymentCents>Math.round(companyBalance.patientBalance*100)){await connection.rollback();response.status(409).json({error:{code:"payment_exceeds_patient_share"}});return;}
    if (paymentCents > total - alreadyPaid) { await connection.rollback(); response.status(409).json({ error: { code: "payment_exceeds_balance" } }); return; }
    await connection.execute("INSERT INTO clinic_invoice_payments (clinic_id, invoice_id, amount, payment_method, reference, received_by_user_id) VALUES (?,?,?,?,?,?)", [clinicId, invoiceId, paymentCents / 100, method, reference, Number(claims.sub)]);
    const newPaid = alreadyPaid + paymentCents;
    const status = newPaid >= total ? "paid" : "partial";
    await connection.execute("UPDATE clinic_invoices SET status=? WHERE clinic_id=? AND id=?", [status, clinicId, invoiceId]);
    await connection.commit();
    response.json({ saved: true, status, paid: newPaid / 100, balance: (total-newPaid)/100 });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.post("/api/patients/:id/vitals", requireAuth, requirePermission("vitalsIntake", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const patientId = Number(request.params.id);
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const appointmentId = isRecord(body) && body.appointmentId !== undefined && body.appointmentId !== null ? Number(body.appointmentId) : null;
  const keys = ["temperature", "weight", "height", "pt", "systolic", "diastolic", "pulse"] as const;
  const values = keys.map((key) => {
    if (!isRecord(body) || body[key] === undefined || body[key] === "") return null;
    const value = Number(body[key]);
    return Number.isFinite(value) && value >= 0 && value < 10000 ? value : NaN;
  });
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || (appointmentId !== null && (!Number.isSafeInteger(appointmentId) || appointmentId <= 0)) || values.some((value) => Number.isNaN(value)) || values.every((value) => value === null)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const clinicId = Number(claims.clinicId);
    const [patients] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=? LIMIT 1", [clinicId, patientId]);
    if (!patients.length) { await connection.rollback(); response.status(404).json({ error: { code: "patient_not_found" } }); return; }
    if (appointmentId !== null) {
      const [appointments] = await connection.execute<RowDataPacket[]>("SELECT IDRDV FROM rendezvous WHERE clinic_id=? AND IDRDV=? AND IdPat=? LIMIT 1 FOR UPDATE", [clinicId, appointmentId, patientId]);
      if (!appointments.length) { await connection.rollback(); response.status(409).json({ error: { code: "appointment_patient_mismatch" } }); return; }
    }
    const [insert] = await connection.execute<ResultSetHeader>("INSERT INTO preleverecept (clinic_id, IdPat, IDRDV, DatePrel, HeurePrel, Temperature, poids, taille, pt, ta_systolique, ta_diastolique, pouls, recorded_by_user_id) VALUES (?, ?, ?, CURRENT_DATE, CURRENT_TIME, ?, ?, ?, ?, ?, ?, ?, ?)", [clinicId, patientId, appointmentId, ...values, Number(claims.sub)]);
    const [pending] = appointmentId === null
      ? await connection.execute<RowDataPacket[]>("SELECT id FROM vitals_intake_requests WHERE clinic_id=? AND IdPat=? AND IDRDV IS NULL AND status='pending' ORDER BY created_at,id LIMIT 1 FOR UPDATE", [clinicId, patientId])
      : await connection.execute<RowDataPacket[]>("SELECT id FROM vitals_intake_requests WHERE clinic_id=? AND IdPat=? AND IDRDV=? AND status='pending' ORDER BY created_at,id LIMIT 1 FOR UPDATE", [clinicId, patientId, appointmentId]);
    if (pending.length) await connection.execute("UPDATE vitals_intake_requests SET status='completed', completed_by_user_id=?, completed_prelevement_id=?, completed_at=NOW() WHERE clinic_id=? AND id=?", [Number(claims.sub), insert.insertId, clinicId, Number(pending[0].id)]);
    await connection.commit();
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
    response.status(201).json({ id: insert.insertId });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

app.get(
  "/api/consultations/queue",
  requireAuth,
  requirePermission("consultation", "read"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const serviceValue=request.query.serviceId;const serviceId=serviceValue===undefined?null:typeof serviceValue==="string"?Number(serviceValue):Number.NaN;
    if(serviceId!==null&&(!Number.isSafeInteger(serviceId)||serviceId<1)){response.status(400).json({error:{code:"invalid_service"}});return;}
    const dateValue = request.query.date;
    const statusValue = request.query.status;
    const periodValue = request.query.period;
    const fromValue = request.query.from;
    const toValue = request.query.to;
    const date = typeof dateValue === "string" ? dateValue : "";
    const from = typeof fromValue === "string" ? fromValue : undefined;
    const to = typeof toValue === "string" ? toValue : undefined;
    const status = statusValue === undefined ? "waiting" : statusValue;
    const period = periodValue === undefined ? "date" : periodValue;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!validDateOnly(date) || (status !== "waiting" && status !== "all" && status !== "completed") || (period !== "date" && period !== "past" && period !== "range" && period !== "all") ||
        ((from !== undefined || to !== undefined) && (from === undefined || to === undefined || !validDateOnly(from) || !validDateOnly(to) || from > to))) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    try {
      const waitingOnlyFilter = status === "waiting"
        ? ` AND r.StatutRDV IN ('scheduled', 'confirmed')
            AND NOT EXISTS (
              SELECT 1 FROM consultation c
              WHERE c.clinic_id = r.clinic_id AND c.IDRDV = r.IDRDV
            )`
        : "";
      const completedOnlyFilter = status === "completed" ? " AND r.StatutRDV = 'completed'" : "";
      const dateFilter = from && to
        ? `r.DateRDV BETWEEN CAST(? AS DATE) AND CAST(? AS DATE)${period === "past" ? " AND r.DateRDV < CURRENT_DATE" : ""}`
        : period === "all" ? "1 = 1"
        : status === "completed" && period === "past"
          ? "r.DateRDV <= CAST(? AS DATE)"
          : period === "past" ? "r.DateRDV < CAST(? AS DATE)" : "r.DateRDV = CAST(? AS DATE)";
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT m.idspec AS serviceId,r.IDRDV, DATE_FORMAT(r.DateRDV, '%Y-%m-%d') AS DateRDV,
                TIME_FORMAT(r.HeureRDV, '%H:%i') AS HeureRDV, r.IdPat,
                p.NomPat, DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS birthDate,
                e.nom_entite, p.antecedent, r.idmed, m.noms_med, s.libelle_spec,
                r.motifRDV, r.StatutRDV, r.RescheduledFromID,
                v.IdPrel AS vitalsId, DATE_FORMAT(v.DatePrel, '%Y-%m-%d') AS vitalsDate,
                TIME_FORMAT(v.HeurePrel, '%H:%i') AS vitalsTime, v.Temperature, v.poids, v.taille,
                v.pt, v.ta_systolique, v.ta_diastolique, v.pouls,
                DATE_FORMAT(r.DateRealisee, '%Y-%m-%dT%H:%i:%s') AS DateRealisee,
                DATE_FORMAT(r.created_at, '%Y-%m-%dT%H:%i:%s') AS createdAt,
                CASE WHEN r.StatutRDV IN ('scheduled', 'confirmed')
                  AND NOT EXISTS (
                    SELECT 1 FROM consultation c
                    WHERE c.clinic_id = r.clinic_id AND c.IDRDV = r.IDRDV
                  ) THEN 1 ELSE 0 END AS canConsult
         FROM rendezvous r
         INNER JOIN patient p ON p.clinic_id = r.clinic_id AND p.IdPat = r.IdPat
         INNER JOIN entite e ON e.clinic_id = p.clinic_id AND e.code_entite = p.code_entite
         INNER JOIN medecin m ON m.idmed = r.idmed
         INNER JOIN specialite s ON s.idSpec = m.idspec
         INNER JOIN medecin linked_doctor ON linked_doctor.idmed = ?
         LEFT JOIN preleverecept v ON v.clinic_id=r.clinic_id AND v.IdPat=r.IdPat AND v.IDRDV=r.IDRDV
           AND v.IdPrel=(SELECT MAX(v2.IdPrel) FROM preleverecept v2 WHERE v2.clinic_id=r.clinic_id AND v2.IdPat=r.IdPat AND v2.IDRDV=r.IDRDV)
         WHERE r.clinic_id = ? AND (r.idmed = ? OR m.idspec = linked_doctor.idspec OR ${extraServiceSql("r.clinic_id","m.idspec","linked_doctor.idmed")} OR EXISTS(SELECT 1 FROM consultation own_c WHERE own_c.clinic_id=r.clinic_id AND own_c.IDRDV=r.IDRDV AND own_c.idmed=linked_doctor.idmed))
           AND (? IS NULL OR m.idspec=?) AND ${dateFilter}
           ${waitingOnlyFilter}
           ${completedOnlyFilter}
         ORDER BY ${period === "past" ? "r.DateRDV DESC, r.HeureRDV" : "r.DateRDV, r.HeureRDV"}, r.IDRDV
         LIMIT 500`,
        [doctorId, Number(claims.clinicId), doctorId,serviceId,serviceId, ...(from && to ? [from, to] : period==="all"?[]:[date])],
      );
      response.json({
        appointments: rows.map((row) => ({
          appointment: {
            id: Number(row.IDRDV),
            date: String(row.DateRDV),
            time: String(row.HeureRDV),
            patientId: Number(row.IdPat),
            patientName: String(row.NomPat),
            doctorId: Number(row.idmed),serviceId:Number(row.serviceId),
            doctor: String(row.noms_med),
            specialty: String(row.libelle_spec),
            reason: String(row.motifRDV),
            status: row.StatutRDV as AppointmentStatus,
            realizedAt: row.DateRealisee === null ? null : String(row.DateRealisee),
            createdAt: String(row.createdAt),
            rescheduledFromId: row.RescheduledFromID === null ? null : Number(row.RescheduledFromID),
          },
          canConsult: Boolean(Number(row.canConsult)),
          patient: {
            birthDate: row.birthDate === null ? null : String(row.birthDate),
            entityName: String(row.nom_entite),
            antecedent: row.antecedent === null ? null : String(row.antecedent),
            vitals: row.vitalsId === null ? null : {
              id: Number(row.vitalsId), appointmentId: Number(row.IDRDV), date: String(row.vitalsDate), time: String(row.vitalsTime),
              temperature: row.Temperature === null ? null : Number(row.Temperature),
              weight: row.poids === null ? null : Number(row.poids), height: row.taille === null ? null : Number(row.taille),
              pt: row.pt === null ? null : Number(row.pt), systolic: row.ta_systolique === null ? null : Number(row.ta_systolique),
              diastolic: row.ta_diastolique === null ? null : Number(row.ta_diastolique), pulse: row.pouls === null ? null : Number(row.pouls),
            },
          },
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

app.get(
  "/api/consultations/:id/record-care",
  requireAuth,
  requirePermission("consultation", "read"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const idText = typeof request.params.id === "string" ? request.params.id : "";
    const consultationId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!Number.isSafeInteger(consultationId) || consultationId <= 0) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    try {
      const clinicId = Number(claims.clinicId);
      const consultations = await accessibleConsultation(pool,clinicId,consultationId,doctorId);
      if (!consultations.length) {
        response.status(404).json({ error: { code: "consultation_not_found" } });
        return;
      }
      const [examRows] = await pool.execute<RowDataPacket[]>(
        `SELECT e.examenID, ${referralColumns}, e.typeExamen, e.designationExamen,
                DATE_FORMAT(e.dateExamen, '%Y-%m-%d') AS dateExamen,
                TIME_FORMAT(e.HeurExamen, '%H:%i') AS HeureExamen, e.statut,
                el.categorieExam, el.LIBELLE AS examenCatalogue,
                (SELECT snap.reference_text FROM lab_result_reference_snapshots snap WHERE snap.exam_id=e.examenID AND snap.clinic_id=?) AS valeursNormales,
                (SELECT a.assessments_json FROM lab_result_assessments a WHERE a.exam_id=e.examenID AND a.clinic_id=(SELECT cc.clinic_id FROM consultation cc WHERE cc.IDCons=e.IDCons)) AS assessments,
                (SELECT a.revision FROM lab_result_assessments a WHERE a.exam_id=e.examenID AND a.clinic_id=(SELECT cc.clinic_id FROM consultation cc WHERE cc.IDCons=e.IDCons)) AS assessmentRevision,
                r.description AS resultat,
                DATE_FORMAT(r.dateResultat, '%Y-%m-%d') AS dateResultat,
                TIME_FORMAT(r.heureResultat, '%H:%i') AS heureResultat
         FROM examen e
         LEFT JOIN examenlabo el ON el.id = e.idExamenLabo
         LEFT JOIN resultat r ON r.examenID = e.examenID
         WHERE e.IDCons = ?
         GROUP BY e.examenID, el.id, r.examenID
         ORDER BY e.dateExamen DESC, e.HeurExamen DESC, e.examenID DESC`,
        [Number(claims.clinicId),consultationId],
      );
      const [prescriptionRows] = await pool.execute<RowDataPacket[]>(
        `SELECT tc.num_cde, DATE_FORMAT(tc.date_cde, '%Y-%m-%d') AS date_cde,
                tl.qte_cde, tl.ModEmploi, tp.lib_prod, tp.emb_prod
         FROM tcommande tc
         INNER JOIN tligne_commande tl ON tl.num_cde = tc.num_cde
         INNER JOIN tproduit tp ON tp.code_prod = tl.code_prod
         WHERE tc.IDCons = ? AND tc.statutPres = '1'
         ORDER BY tc.date_cde DESC, tc.num_cde DESC, tl.item`,
        [consultationId],
      );
      const criticalCare=await loadCriticalCare(pool,Number(claims.clinicId),examRows.map(row=>Number(row.examenID)));
      response.json({
        exams: examRows.map((row) => ({
          ...examReferral(row),
          id: Number(row.examenID),
          category: row.categorieExam === null ? null : String(row.categorieExam),
          name: String(row.examenCatalogue ?? row.typeExamen ?? "Examen"),
          designation: row.designationExamen === null ? null : String(row.designationExamen),
          date: String(row.dateExamen),
          time: String(row.HeureExamen),
          status: String(row.statut),
          result: row.resultat === null ? null : String(row.resultat),
          resultDate: row.dateResultat === null ? null : String(row.dateResultat),
          resultTime: row.heureResultat === null ? null : String(row.heureResultat),
          assessments: withCriticalCare(parseAssessments(row.assessments),Number(row.examenID),Number(row.assessmentRevision),criticalCare),
          referenceValues: row.valeursNormales === null ? null : String(row.valeursNormales),
        })),
        prescriptions: prescriptionRows.map((row) => ({
          orderNumber: String(row.num_cde),
          date: String(row.date_cde),
          name: String(row.lib_prod),
          packaging: row.emb_prod === null ? null : String(row.emb_prod),
          quantity: Number(row.qte_cde),
          instructions: row.ModEmploi === null ? null : String(row.ModEmploi),
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

app.get(
  "/api/exam-results",
  requireAuth,
  requirePermission("examResults", "read"),
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const from = typeof request.query.from === "string" ? request.query.from : undefined;
    const to = typeof request.query.to === "string" ? request.query.to : undefined;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if ((from !== undefined || to !== undefined) && (from === undefined || to === undefined || !validDateOnly(from) || !validDateOnly(to) || from > to)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT e.examenID, ${referralColumns}, c.IDCons AS consultationId, c.IdPat, p.NomPat AS patientName, p.SexePat AS patientGender,
                DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS patientBirthDate,
                m.noms_med AS doctorName, el.categorieExam AS category,
                COALESCE(NULLIF(e.designationExamen, ''), el.LIBELLE, e.typeExamen) AS examName,
                e.typeExamen, DATE_FORMAT(e.dateExamen, '%Y-%m-%d') AS examDate,
                TIME_FORMAT(e.HeurExamen, '%H:%i') AS examTime, e.statut,
                r.description AS result,
                DATE_FORMAT(r.dateResultat, '%Y-%m-%d') AS resultDate,
                TIME_FORMAT(r.heureResultat, '%H:%i') AS resultTime,
                (SELECT snap.reference_text FROM lab_result_reference_snapshots snap WHERE snap.exam_id=e.examenID AND snap.clinic_id=c.clinic_id) AS referenceValues,
                (SELECT a.assessments_json FROM lab_result_assessments a WHERE a.exam_id=e.examenID AND a.clinic_id=c.clinic_id) AS assessments,
                (SELECT a.revision FROM lab_result_assessments a WHERE a.exam_id=e.examenID AND a.clinic_id=c.clinic_id) AS assessmentRevision
         FROM examen e
         INNER JOIN consultation c ON c.IDCons=e.IDCons
         INNER JOIN patient p ON p.clinic_id=c.clinic_id AND p.IdPat=c.IdPat
         LEFT JOIN medecin m ON m.idmed=c.idmed
         LEFT JOIN examenlabo el ON el.id=e.idExamenLabo
         LEFT JOIN resultat r ON r.examenID=e.examenID
         WHERE c.clinic_id=?${from && to ? " AND ((e.dateExamen BETWEEN ? AND ?) OR (r.dateResultat BETWEEN ? AND ?))" : ""}
         ORDER BY (r.examenID IS NULL) DESC, e.dateExamen ASC, e.HeurExamen ASC, e.examenID DESC`,
        [Number(claims.clinicId), ...(from && to ? [from, to, from, to] : [])],
      );
      const criticalCare=await loadCriticalCare(pool,Number(claims.clinicId),rows.map(row=>Number(row.examenID)));
      response.json({ results: rows.map((row) => ({
        ...examReferral(row),
        id: Number(row.examenID), consultationId: Number(row.consultationId), patientId: Number(row.IdPat), patientName: String(row.patientName),
        patientGender: String(row.patientGender), patientBirthDate: row.patientBirthDate === null ? null : String(row.patientBirthDate),
        doctorName: row.doctorName === null ? null : String(row.doctorName),
        category: row.category === null ? null : String(row.category), examName: String(row.examName ?? row.typeExamen ?? "Examen"),
        date: String(row.examDate), time: String(row.examTime), status: String(row.statut),
        result: row.result === null ? null : String(row.result),
        resultDate: row.resultDate === null ? null : String(row.resultDate),
        resultTime: row.resultTime === null ? null : String(row.resultTime),
        assessments: withCriticalCare(parseAssessments(row.assessments),Number(row.examenID),Number(row.assessmentRevision),criticalCare),
        referenceValues: row.referenceValues === null ? null : String(row.referenceValues),
      })) });
    } catch (error) { next(error); }
  },
);

app.put(
  "/api/exam-results/:examId/performed",
  requireAuth,
  requirePermission("examResults", "update"),
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const examIdText = typeof request.params.examId === "string" ? request.params.examId : "";
    const examId = /^\d+$/.test(examIdText) ? Number(examIdText) : Number.NaN;
    if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
    if (!Number.isSafeInteger(examId) || examId <= 0) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
    try {
      const [updated] = await pool.execute<ResultSetHeader>(
        `UPDATE examen e INNER JOIN consultation c ON c.IDCons=e.IDCons AND c.clinic_id=?
         SET e.statut='Réalisé' WHERE e.examenID=? AND e.execution_location='internal'`,
        [Number(claims.clinicId), examId],
      );
      if (updated.affectedRows === 0) {
        const [existing] = await pool.execute<RowDataPacket[]>(
          `SELECT e.examenID,e.execution_location FROM examen e
           INNER JOIN consultation c ON c.IDCons=e.IDCons AND c.clinic_id=?
           WHERE e.examenID=? LIMIT 1`,
          [Number(claims.clinicId), examId],
        );
        if (existing[0]?.execution_location === "external") { response.status(409).json({error:{code:"external_exam_not_local"}}); return; }
        if (!existing.length) { response.status(404).json({ error: { code: "exam_not_found" } }); return; }
      }
      await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub));
      response.json({ saved: true, status: "Réalisé" });
    } catch (error) { next(error); }
  },
);

app.put(
  "/api/exam-results/:examId",
  requireAuth,
  requirePermission("examResults", "update"),
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const examIdText = typeof request.params.examId === "string" ? request.params.examId : "";
    const examId = /^\d+$/.test(examIdText) ? Number(examIdText) : Number.NaN;
    const body: unknown = request.body;
    const result = isRecord(body) && typeof body.result === "string" ? body.result.trim() : "";
    const date = isRecord(body) && typeof body.date === "string" ? body.date : "";
    const time = isRecord(body) && typeof body.time === "string" ? body.time : "";
    if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
    if (!Number.isSafeInteger(examId) || examId <= 0 || result.length > 20_000 || !validDateOnly(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      response.status(400).json({ error: { code: "invalid_input" } }); return;
    }
    const reportValue = isRecord(body) ? body.report : undefined;
    const report = reportValue === undefined || reportValue === null ? null : parseExternalReport(reportValue);
    if (reportValue !== undefined && reportValue !== null && !report) { response.status(400).json({error:{code:"invalid_external_report"}}); return; }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [examRows] = await connection.execute<RowDataPacket[]>(
        `SELECT e.examenID,e.execution_location,e.referral_status,e.external_report_name,e.external_provider FROM examen e
         INNER JOIN consultation c ON c.IDCons=e.IDCons AND c.clinic_id=?
         WHERE e.examenID=? LIMIT 1 FOR UPDATE`,
        [Number(claims.clinicId), examId],
      );
      if (!examRows.length) {
        await connection.rollback();
        response.status(404).json({ error: { code: "exam_not_found" } });
        return;
      }
      const external = examRows[0].execution_location === "external";
      if ((external && !["referred","result_received"].includes(examRows[0].referral_status)) || (!external && reportValue !== undefined)) { await connection.rollback(); response.status(409).json({error:{code:external?"referral_not_sent":"internal_exam_report_forbidden"}}); return; }
      const hasFile = report !== null || (reportValue === undefined && Boolean(examRows[0].external_report_name));
      if (!result && (!external || !hasFile)) { await connection.rollback(); response.status(400).json({error:{code:"invalid_input"}}); return; }
      const referenceIds=isRecord(body)?body.referenceIds:undefined;
      if(!external&&referenceIds!==undefined){if(!await saveLabReferenceSnapshot(connection,Number(claims.clinicId),examId,date,referenceIds,isRecord(body)?body.referenceContext:undefined,Number(claims.sub))){await connection.rollback();response.status(409).json({error:{code:"reference_not_applicable"}});return;}}
      else if(!external){const [snapshots]=await connection.execute<RowDataPacket[]>("SELECT DATE_FORMAT(evaluated_on,'%Y-%m-%d') AS date FROM lab_result_reference_snapshots WHERE exam_id=? AND clinic_id=?",[examId,Number(claims.clinicId)]);if(snapshots.length&&snapshots[0].date!==date){await connection.rollback();response.status(409).json({error:{code:"reference_date_changed"}});return;}}
      if(!external&&!await saveLabAssessments(connection,Number(claims.clinicId),examId,isRecord(body)?body.measurements:undefined,referenceIds!==undefined,Number(claims.sub))){await connection.rollback();response.status(400).json({error:{code:"invalid_measurements"}});return;}
      if(!external&&referenceIds===undefined&&isRecord(body)&&body.measurements===undefined)await invalidateCareForReportChange(connection,Number(claims.clinicId),examId,result,date,time,Number(claims.sub));
      await connection.execute(
        `INSERT INTO resultat (examenID, description, dateResultat, heureResultat)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE description=VALUES(description), dateResultat=VALUES(dateResultat), heureResultat=VALUES(heureResultat)`,
        [examId, result || "Compte rendu externe joint", date, time],
      );
      await connection.execute("UPDATE examen SET statut=?,referral_status=IF(execution_location='external','result_received',NULL) WHERE examenID=?", [external ? "Externe" : "Réalisé", examId]);
      if (external) {
        if (reportValue !== undefined) await connection.execute("UPDATE examen SET external_report=?,external_report_name=?,external_report_mime=? WHERE examenID=?", [report?.bytes ?? null,report?.name ?? null,report?.mime ?? null,examId]);
        await connection.execute("INSERT INTO exam_referral_events (exam_id,clinic_id,event_type,provider,actor_user_id) VALUES (?,?,'result_received',?,?)", [examId,Number(claims.clinicId),examRows[0].external_provider,Number(claims.sub)]);
      }
      await connection.commit();
      await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
      response.json({ saved: true });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally { connection.release(); }
  },
);

app.get(
  "/api/consultations/care-catalog",
  requireAuth,
  requirePermission("consultation", "read"),
  requireLinkedDoctor,
  async (_request, response, next) => {
    try {
      const [products] = await pool.execute<RowDataPacket[]>(
        "SELECT code_prod, lib_prod, emb_prod, pua FROM tproduit WHERE hospelyvia_active=1 AND lib_prod IS NOT NULL AND TRIM(lib_prod) <> '' ORDER BY lib_prod",
      );
      const [exams] = await pool.execute<RowDataPacket[]>(
        "SELECT id, categorieExam, LIBELLE FROM examenlabo WHERE categorieExam IS NOT NULL AND LIBELLE IS NOT NULL ORDER BY categorieExam, LIBELLE",
      );
      const [providers] = await pool.execute<RowDataPacket[]>("SELECT DISTINCT e.external_provider AS name,e.external_contact AS contact FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons WHERE c.clinic_id=? AND e.execution_location='external' AND e.external_provider IS NOT NULL ORDER BY e.external_provider LIMIT 100", [Number(response.locals.auth.clinicId)]);
      response.json({
        externalProviders: providers.map(row => ({ name:String(row.name), contact:row.contact ?? null })),
        products: products.map((row) => ({
          id: Number(row.code_prod),
          name: String(row.lib_prod),
          packaging: row.emb_prod === null ? null : String(row.emb_prod),
          price: Number(row.pua ?? 0),
        })),
        exams: exams.map((row) => ({
          id: Number(row.id),
          category: String(row.categorieExam),
          name: String(row.LIBELLE),
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/consultations/:id/exams",
  requireAuth,
  requirePermission("examRecommendation", "create"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const idText = typeof request.params.id === "string" ? request.params.id : "";
    const consultationId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
    const examsValue = isRecord(request.body) ? request.body.exams : undefined;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!Number.isSafeInteger(consultationId) || consultationId <= 0 || !Array.isArray(examsValue) || examsValue.length < 1 || examsValue.length > 50) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    const normalized = examsValue.map((item) => {
      if (!isRecord(item)) return null;
      const catalogId = Number.isSafeInteger(item.catalogId) && Number(item.catalogId) > 0 ? Number(item.catalogId) : Number.NaN;
      const designation = typeof item.designation === "string" ? item.designation.trim() : "";
      const date = typeof item.date === "string" ? item.date : "";
      const time = typeof item.time === "string" ? item.time : "";
      const location = typeof item.executionLocation === "string" ? item.executionLocation : item.executionLocation === undefined ? "internal" : "";
      const provider = typeof item.externalProvider === "string" ? item.externalProvider.trim() : "";
      const contact = typeof item.externalContact === "string" ? item.externalContact.trim() : "";
      if (!["internal","external"].includes(String(location)) || provider.length > 180 || contact.length > 160 || (location === "internal" && (provider || contact))) return null;
      return Number.isSafeInteger(catalogId) && designation.length > 0 && designation.length <= 255
        && validDateOnly(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
        ? { catalogId, designation, date, time, location, provider, contact }
        : null;
    });
    if (normalized.some((item) => item === null)) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [consultations] = await connection.execute<RowDataPacket[]>(
        "SELECT IDCons FROM consultation WHERE clinic_id = ? AND IDCons = ? AND idmed = ? LIMIT 1 FOR UPDATE",
        [Number(claims.clinicId), consultationId, doctorId],
      );
      if (!consultations.length) {
        await connection.rollback();
        response.status(404).json({ error: { code: "consultation_not_found" } });
        return;
      }
      for (const exam of normalized) {
        if (!exam) continue;
        const [catalog] = await connection.execute<RowDataPacket[]>(
          "SELECT LIBELLE FROM examenlabo WHERE id = ? LIMIT 1",
          [exam.catalogId],
        );
        if (!catalog.length) {
          await connection.rollback();
          response.status(400).json({ error: { code: "invalid_exam_catalog_item" } });
          return;
        }
        await connection.execute<ResultSetHeader>(
          `INSERT INTO examen (IDCons, idExamenLabo, typeExamen, designationExamen, dateExamen, HeurExamen, statut, execution_location, external_provider, external_contact, referral_status)
           VALUES (?, ?, ?, ?, ?, ?, 'Prescrit', ?, ?, ?, ?)`,
          [consultationId, exam.catalogId, String(catalog[0].LIBELLE), exam.designation, exam.date, exam.time, exam.location, exam.provider || null, exam.contact || null, exam.location === "external" ? "to_refer" : null],
        );
      }
      await connection.commit();
      response.status(201).json({ saved: normalized.length });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  },
);

app.post(
  "/api/consultations/:id/prescriptions",
  requireAuth,
  requirePermission("prescription", "create"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const idText = typeof request.params.id === "string" ? request.params.id : "";
    const consultationId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
    const itemsValue = isRecord(request.body) ? request.body.items : undefined;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!Number.isSafeInteger(consultationId) || consultationId <= 0 || !Array.isArray(itemsValue) || itemsValue.length < 1 || itemsValue.length > 50) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    const normalized = itemsValue.map((item) => {
      if (!isRecord(item)) return null;
      const productId = Number.isSafeInteger(item.productId) && Number(item.productId) > 0 ? Number(item.productId) : Number.NaN;
      const quantity = typeof item.quantity === "number" ? item.quantity : Number.NaN;
      const instructions = typeof item.instructions === "string" ? item.instructions.trim() : "";
      return Number.isSafeInteger(productId) && Number.isFinite(quantity) && quantity > 0 && quantity <= 1_000_000 && instructions.length <= 100
        ? { productId, quantity, instructions }
        : null;
    });
    if (normalized.some((item) => item === null)) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [consultations] = await connection.execute<RowDataPacket[]>(
        "SELECT IDCons FROM consultation WHERE clinic_id = ? AND IDCons = ? AND idmed = ? LIMIT 1 FOR UPDATE",
        [Number(claims.clinicId), consultationId, doctorId],
      );
      if (!consultations.length) {
        await connection.rollback();
        response.status(404).json({ error: { code: "consultation_not_found" } });
        return;
      }
      const pricedItems: Array<{ productId: number; quantity: number; instructions: string; price: number }> = [];
      let total = 0;
      for (const item of normalized) {
        if (!item) continue;
        const [products] = await connection.execute<RowDataPacket[]>(
          "SELECT pua FROM tproduit WHERE code_prod = ? AND hospelyvia_active=1 LIMIT 1",
          [item.productId],
        );
        if (!products.length) {
          await connection.rollback();
          response.status(400).json({ error: { code: "invalid_product_catalog_item" } });
          return;
        }
        const price = Number(products[0].pua ?? 0);
        if (!Number.isFinite(price) || price < 0) {
          await connection.rollback();
          response.status(400).json({ error: { code: "invalid_product_catalog_item" } });
          return;
        }
        pricedItems.push({ ...item, price });
        total += item.quantity * price;
      }
      const number = `RX${Date.now().toString(36).toUpperCase().padStart(9, "0")}${randomBytes(2).toString("hex").toUpperCase()}`;
      await connection.execute<ResultSetHeader>(
        `INSERT INTO tcommande (num_cde, date_cde, idregle, mont_fact, mont_paye, apurer, IDCons, statutPres, IdPatient)
         VALUES (?, CURRENT_DATE, 'CREDIT', ?, 0, 0, ?, '1', NULL)`,
        [number, total, consultationId],
      );
      for (const item of pricedItems) {
        await connection.execute<ResultSetHeader>(
          `INSERT INTO tligne_commande (num_cde, code_prod, qte_cde, pu, pa, qte_stock, ModEmploi)
           VALUES (?, ?, ?, ?, 0, 0, ?)`,
          [number, item.productId, item.quantity, item.price, item.instructions || null],
        );
      }
      await connection.commit();
      response.status(201).json({ orderNumber: number, saved: pricedItems.length });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  },
);

app.get("/api/pharmacy/deliveries", requireAuth, requirePermission("pharmacyDelivery", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const from = typeof request.query.from === "string" ? request.query.from : undefined;
  const to = typeof request.query.to === "string" ? request.query.to : undefined;
  if ((from !== undefined || to !== undefined) && (from === undefined || to === undefined || !validDateOnly(from) || !validDateOnly(to) || from > to)) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  try {
    const clinicId = Number(claims.clinicId);
    const chosenLocation=await deliveryLocation(pool,clinicId,request.query.locationId);
    const [locationStocks]=chosenLocation?await pool.execute<RowDataPacket[]>("SELECT product_id,quantity FROM medicine_location_balances WHERE location_id=?",[chosenLocation.id]):[[]];
    const quantities=new Map<number,number>(locationStocks.map(r=>[Number(r.product_id),Number(r.quantity)]));
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT tl.item AS lineId, tc.num_cde AS orderNumber,
              DATE_FORMAT(tc.date_cde, '%Y-%m-%d') AS orderDate,
              p.IdPat AS patientId, p.NomPat AS patientName, p.SexePat AS patientGender,
              DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS patientBirthDate, ent.nom_entite AS patientAffiliation,
              tl.code_prod AS prescribedProductId, prescribed.lib_prod AS prescribedName,
              prescribed.emb_prod AS packaging, prescribed.qte_prod AS prescribedStock, prescribed.pua AS unitPrice,
              tl.qte_cde AS quantity, tl.ModEmploi AS instructions,
              CASE WHEN tc.IDCons IS NOT NULL THEN 'consultation' WHEN tc.IdAdm IS NOT NULL THEN 'hospitalization' ELSE 'unknown' END AS prescriptionOrigin,
              COALESCE(tc.IDCons, tc.IdAdm) AS originId,
              CASE WHEN ev.event_type IS NOT NULL THEN ev.event_type
                   WHEN COALESCE(tl.NonLivre, '') <> '' THEN 'not_delivered'
                   WHEN COALESCE(tl.subtitution, '') <> '' THEN 'substituted'
                   ELSE 'pending' END AS deliveryStatus,
              COALESCE(ev.delivered_product_name, NULLIF(tl.subtitution, '')) AS deliveredName,
              COALESCE(ev.reason, NULLIF(tl.NonLivre, '')) AS deliveryReason,
              DATE_FORMAT(ev.created_at, '%Y-%m-%d %H:%i') AS updatedAt
       FROM tcommande tc
       INNER JOIN tligne_commande tl ON tl.num_cde=tc.num_cde
       INNER JOIN tproduit prescribed ON prescribed.code_prod=tl.code_prod
       LEFT JOIN consultation c ON c.IDCons=tc.IDCons
       LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm
       INNER JOIN patient p ON p.clinic_id=COALESCE(c.clinic_id,h.clinic_id) AND p.IdPat=COALESCE(c.IdPat,h.IdPat)
       INNER JOIN entite ent ON ent.clinic_id=p.clinic_id AND ent.code_entite=p.code_entite
       LEFT JOIN pharmacy_delivery_events ev ON ev.id=(
         SELECT MAX(ev2.id) FROM pharmacy_delivery_events ev2
         WHERE ev2.clinic_id=COALESCE(c.clinic_id,h.clinic_id) AND ev2.line_item=tl.item
       )
       WHERE tc.statutPres='1' AND COALESCE(c.clinic_id,h.clinic_id)=?${from && to ? " AND tc.date_cde BETWEEN ? AND ?" : ""}
       ORDER BY (ev.id IS NULL AND COALESCE(tl.NonLivre, '') = '' AND COALESCE(tl.subtitution, '') = '') DESC,
                tc.date_cde DESC, tc.num_cde DESC, tl.item DESC`,
      [clinicId, ...(from && to ? [from, to] : [])],
    );
    const [products] = await pool.execute<RowDataPacket[]>("SELECT code_prod, lib_prod, emb_prod, qte_prod FROM tproduit WHERE hospelyvia_active=1 AND lib_prod IS NOT NULL AND TRIM(lib_prod)<>'' ORDER BY lib_prod");
    const [movementSummary] = await pool.execute<RowDataPacket[]>(
      `SELECT ts.code_prod AS productId, p.lib_prod AS name, p.emb_prod AS packaging,
              (SELECT latest.qte_stock FROM tsynthese latest WHERE latest.code_prod=ts.code_prod
                 AND latest.date_mvt<=${from && to ? "CAST(? AS DATE)" : "CURRENT_DATE"}
                 ORDER BY latest.date_mvt DESC, latest.code_mvt DESC LIMIT 1) AS stock,
              SUM(COALESCE(ts.qte_entree,0)) AS entries,
              SUM(COALESCE(ts.qte_vendue,0)) AS delivered,
              SUM(COALESCE(ts.qretour_entree,0)) AS returnedEntries,
              SUM(COALESCE(ts.qretour_vendue,0)) AS returnedSales
       FROM tsynthese ts LEFT JOIN tproduit p ON p.code_prod=ts.code_prod
       WHERE ${from && to ? "ts.date_mvt BETWEEN CAST(? AS DATE) AND CAST(? AS DATE)" : "ts.date_mvt <= CURRENT_DATE"}
       GROUP BY ts.code_prod,p.lib_prod,p.emb_prod ORDER BY p.lib_prod,ts.code_prod`,
      from && to ? [to, from, to] : [],
    );
    const [eventRows] = await pool.execute<RowDataPacket[]>(
      `SELECT ev.id, ev.line_item, ev.event_type, ev.prescribed_product_name, ev.delivered_product_name,
              ev.quantity, ev.reason, COALESCE(le.source_before,ev.stock_before) AS stock_before, COALESCE(le.source_after,ev.stock_after) AS stock_after, u.name AS actor,
              DATE_FORMAT(ev.created_at, '%Y-%m-%d %H:%i') AS eventDate
       FROM pharmacy_delivery_events ev LEFT JOIN users u ON u.id=ev.performed_by_user_id LEFT JOIN medicine_location_events le ON le.delivery_event_id=ev.id
       INNER JOIN tligne_commande tl ON tl.item=ev.line_item
       INNER JOIN tcommande tc ON tc.num_cde=tl.num_cde
       LEFT JOIN consultation c ON c.IDCons=tc.IDCons
       LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm
       WHERE ev.clinic_id=? AND COALESCE(c.clinic_id,h.clinic_id)=?${from && to ? " AND tc.date_cde BETWEEN ? AND ?" : ""}
       ORDER BY ev.created_at DESC, ev.id DESC LIMIT 2000`,
      [clinicId, clinicId, ...(from && to ? [from, to] : [])],
    );
    const eventHistory = new Map<number, Array<Record<string, unknown>>>();
    for (const event of eventRows) {
      const lineId = Number(event.line_item);
      const history = eventHistory.get(lineId) ?? [];
      history.push({ id: Number(event.id), status: String(event.event_type), prescribedName: String(event.prescribed_product_name), deliveredName: event.delivered_product_name === null ? null : String(event.delivered_product_name), quantity: Number(event.quantity), reason: event.reason === null ? null : String(event.reason), stockBefore: event.stock_before === null ? null : Number(event.stock_before), stockAfter: event.stock_after === null ? null : Number(event.stock_after), actor: event.actor === null ? null : String(event.actor), date: String(event.eventDate) });
      eventHistory.set(lineId, history);
    }
    if(!chosenLocation){const [allocatedRows]=await pool.query<RowDataPacket[]>("SELECT b.product_id,SUM(b.quantity) AS allocated FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id WHERE l.kind='pharmacy' GROUP BY b.product_id");const allocated=new Map(allocatedRows.map(r=>[Number(r.product_id),Number(r.allocated)]));for(const p of products)quantities.set(Number(p.code_prod),Number(p.qte_prod??0)-(allocated.get(Number(p.code_prod))??0));for(const r of rows)if(!quantities.has(Number(r.prescribedProductId)))quantities.set(Number(r.prescribedProductId),Number(r.prescribedStock??0)-(allocated.get(Number(r.prescribedProductId))??0));}
    const [scopedSummary]=chosenLocation?await pool.execute<RowDataPacket[]>(`SELECT e.product_id AS productId,p.lib_prod AS name,p.emb_prod AS packaging,COALESCE(b.quantity,0) AS stock,SUM(IF(e.target_id=? AND e.kind='receipt',e.quantity,0)) AS entries,SUM(IF(e.source_id=? AND e.kind IN ('delivered','substituted'),e.quantity,0)) AS delivered,0 AS returnedEntries,0 AS returnedSales FROM medicine_location_events e JOIN tproduit p ON p.code_prod=e.product_id LEFT JOIN medicine_location_balances b ON b.product_id=e.product_id AND b.location_id=? WHERE e.clinic_id=? AND (e.source_id=? OR e.target_id=?)${from&&to?' AND DATE(e.created_at) BETWEEN ? AND ?':''} GROUP BY e.product_id,p.lib_prod,p.emb_prod,b.quantity`,[chosenLocation.id,chosenLocation.id,chosenLocation.id,clinicId,chosenLocation.id,chosenLocation.id,...(from&&to?[from,to]:[])]):[movementSummary];
    response.json({
      locationId:chosenLocation?Number(chosenLocation.id):null,
      deliveries: rows.map((row) => ({
        lineId: Number(row.lineId), orderNumber: String(row.orderNumber), date: String(row.orderDate),
        origin: row.prescriptionOrigin === "consultation" || row.prescriptionOrigin === "hospitalization" ? row.prescriptionOrigin : "unknown",
        originId: row.originId === null ? null : Number(row.originId),
        patientId: Number(row.patientId), patientName: String(row.patientName), patientGender: String(row.patientGender),
        patientBirthDate: row.patientBirthDate === null ? null : String(row.patientBirthDate), patientAffiliation: String(row.patientAffiliation),
        prescribedProductId: Number(row.prescribedProductId), prescribedName: String(row.prescribedName),
        unitPrice: Number(row.unitPrice ?? 0),
        packaging: row.packaging === null ? null : String(row.packaging), quantity: Number(row.quantity), prescribedStock: quantities.get(Number(row.prescribedProductId))??0,
        instructions: row.instructions === null ? null : String(row.instructions),
        status: String(row.deliveryStatus), deliveredName: row.deliveredName === null ? null : String(row.deliveredName),
        reason: row.deliveryReason === null ? null : String(row.deliveryReason), updatedAt: row.updatedAt === null ? null : String(row.updatedAt), history: eventHistory.get(Number(row.lineId)) ?? [],
      })),
      products: products.map((row) => ({ id: Number(row.code_prod), name: String(row.lib_prod), packaging: row.emb_prod === null ? null : String(row.emb_prod), stock: quantities.get(Number(row.code_prod))??0 })),
      movementSummary: scopedSummary.map((row) => ({ productId: Number(row.productId), name: row.name === null ? `Produit #${Number(row.productId)}` : String(row.name), packaging: row.packaging === null ? null : String(row.packaging), stock: row.stock === null ? null : Number(row.stock), entries: Number(row.entries ?? 0), delivered: Number(row.delivered ?? 0), returnedEntries: Number(row.returnedEntries ?? 0), returnedSales: Number(row.returnedSales ?? 0) })),
    });
  } catch (error) { if(error instanceof MedicineStockError)response.status(error.status).json({error:{code:error.code}});else next(error); }
});

app.post("/api/pharmacy/deliveries/:lineId", requireAuth, requirePermission("pharmacyDelivery", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const lineId = Number(request.params.lineId);
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  const action = isRecord(body) ? body.action : undefined;
  const reason = isRecord(body) && typeof body.reason === "string" ? body.reason.trim() : "";
  const replacementProductId = isRecord(body) ? Number(body.replacementProductId) : NaN;
  if (!Number.isSafeInteger(lineId) || lineId <= 0 || (action !== "delivered" && action !== "substitute" && action !== "not_delivered") || ((action === "substitute" || action === "not_delivered") && (!reason || reason.length > 255)) || (action === "substitute" && (!Number.isSafeInteger(replacementProductId) || replacementProductId <= 0))) {
    response.status(400).json({ error: { code: "invalid_input" } }); return;
  }
  const connection = await pool.getConnection();
  try {
    const clinicId = Number(claims.clinicId);
    await connection.beginTransaction();
    await lockMedicineStock(connection);
    const [lines] = await connection.execute<RowDataPacket[]>(
      `SELECT tl.item, tc.num_cde, tl.code_prod, tl.qte_cde, prescribed.lib_prod,
              ev.event_type AS lastEvent, tl.subtitution
       FROM tligne_commande tl
       INNER JOIN tcommande tc ON tc.num_cde=tl.num_cde AND tc.statutPres='1'
       LEFT JOIN consultation c ON c.IDCons=tc.IDCons
       LEFT JOIN hospitalisation h ON h.IdAdm=tc.IdAdm
       INNER JOIN tproduit prescribed ON prescribed.code_prod=tl.code_prod
       LEFT JOIN pharmacy_delivery_events ev ON ev.id=(SELECT MAX(ev2.id) FROM pharmacy_delivery_events ev2 WHERE ev2.clinic_id=COALESCE(c.clinic_id,h.clinic_id) AND ev2.line_item=tl.item)
       WHERE COALESCE(c.clinic_id,h.clinic_id)=? AND tl.item=? LIMIT 1 FOR UPDATE`,
      [clinicId, lineId],
    );
    if (!lines.length) { await connection.rollback(); response.status(404).json({ error: { code: "prescription_line_not_found" } }); return; }
    const line = lines[0];
    if (line.lastEvent === "delivered" || line.lastEvent === "substituted" || (line.lastEvent === null && line.subtitution)) {
      await connection.rollback(); response.status(409).json({ error: { code: "prescription_already_delivered" } }); return;
    }
    const quantity = Number(line.qte_cde);
    if(!Number.isFinite(quantity)||quantity<=0){await connection.rollback();response.status(400).json({error:{code:"invalid_prescribed_quantity"}});return;}
    const prescribedProductId = Number(line.code_prod);
    let deliveredProductId: number | null = action === "delivered" ? prescribedProductId : action === "substitute" ? replacementProductId : null;
    let deliveredProductName: string | null = null;
    let stockBefore: number | null = null;
    let stockAfter: number | null = null;
    let chosenLocation:RowDataPacket|null=null,locationBefore:number|null=null;
    if (deliveredProductId !== null) {
      const [catalog] = await connection.execute<RowDataPacket[]>("SELECT lib_prod, qte_prod, hospelyvia_active FROM tproduit WHERE code_prod=? LIMIT 1 FOR UPDATE", [deliveredProductId]);
      if (!catalog.length || (action === "substitute" && (deliveredProductId === prescribedProductId || !catalog[0].hospelyvia_active))) {
        await connection.rollback(); response.status(400).json({ error: { code: "invalid_substitute_product" } }); return;
      }
      chosenLocation=await deliveryLocation(connection,clinicId,isRecord(body)?body.locationId:undefined);
      stockBefore = Number(catalog[0].qte_prod ?? 0);
      locationBefore=chosenLocation?await locationQuantity(connection,Number(chosenLocation.id),deliveredProductId):await legacyAvailable(connection,deliveredProductId,'pharmacy',stockBefore);
      if(locationBefore<quantity){await connection.rollback();response.status(409).json({error:{code:'insufficient_stock'}});return;}
      if(chosenLocation)await setLocationQuantity(connection,Number(chosenLocation.id),deliveredProductId,locationBefore-quantity);
      if (!Number.isFinite(stockBefore) || stockBefore < quantity) {
        await connection.rollback(); response.status(409).json({ error: { code: "insufficient_stock" } }); return;
      }
      deliveredProductName = String(catalog[0].lib_prod);
      stockAfter = stockBefore - quantity;
      await connection.execute("UPDATE tproduit SET qte_prod=? WHERE code_prod=?", [stockAfter, deliveredProductId]);
    }
    const eventType = action === "substitute" ? "substituted" : action;
    const medicinePrice=deliveredProductId===null?null:(await readMedicinePrices(connection,deliveredProductId))[0]??null;
    const [deliveryEventResult]=await connection.execute<ResultSetHeader>(
      `INSERT INTO pharmacy_delivery_events
       (clinic_id, line_item, order_number, event_type, prescribed_product_id, prescribed_product_name,
        delivered_product_id, delivered_product_name, quantity, reason, stock_before, stock_after, performed_by_user_id,billed_unit_price,billed_purchase_price,billed_retail_margin,billed_exchange_rate,billed_rate_id,billed_price_method)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [clinicId, lineId, String(line.num_cde), eventType, prescribedProductId, String(line.lib_prod), deliveredProductId, deliveredProductName, quantity, reason || null, stockBefore, stockAfter, Number(claims.sub),medicinePrice?.unitPrice??null,medicinePrice?.purchasePrice??null,medicinePrice?.retailMargin??null,medicinePrice?.exchangeRate??null,medicinePrice?.rateId??null,deliveredProductId===null?null:"formula"],
    );
    if(deliveredProductId!==null)await recordMedicineDeliveryStock(connection,{productId:deliveredProductId,kind:eventType,before:stockBefore!,after:stockAfter!,actorId:Number(claims.sub),clinicId,eventId:deliveryEventResult.insertId,orderNumber:String(line.num_cde)});
    if(deliveredProductId!==null&&chosenLocation){
      const [movements]=await connection.execute<RowDataPacket[]>('SELECT id FROM medicine_stock_movements WHERE delivery_event_id=?',[deliveryEventResult.insertId]);
      await connection.execute('INSERT INTO medicine_location_events(clinic_id,product_id,kind,source_id,source_label,quantity,source_before,source_after,movement_id,delivery_event_id,reference,reason,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[clinicId,deliveredProductId,eventType,chosenLocation.id,chosenLocation.name,quantity,locationBefore,locationBefore!-quantity,movements[0].id,deliveryEventResult.insertId,String(line.num_cde),'Délivrance sur ordonnance',Number(claims.sub)]);
    }
    if (action === "not_delivered") {
      await connection.execute("UPDATE tligne_commande SET NonLivre=?, subtitution=NULL WHERE item=?", [reason, lineId]);
    } else if (action === "substitute") {
      await connection.execute("UPDATE tligne_commande SET NonLivre=NULL, subtitution=? WHERE item=?", [`${deliveredProductName} — ${reason}`, lineId]);
    } else {
      await connection.execute("UPDATE tligne_commande SET NonLivre=NULL, subtitution=NULL WHERE item=?", [lineId]);
    }
    await connection.commit();
    await syncBillingAfterCare(Number(claims.clinicId),Number(claims.sub),connection);
    response.status(201).json({ saved: true, stockAfter });
  } catch (error) { await connection.rollback();if(error instanceof MedicineStockError)response.status(error.status).json({error:{code:error.code}});else next(error); } finally { connection.release(); }
});

app.get(
  "/api/consultations/patients/search",
  requireAuth,
  requirePermission("consultation", "read"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const queryValue = request.query.q;
    const query = typeof queryValue === "string" ? queryValue.trim().slice(0, 120) : "";
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!query) {
      response.json({ patients: [] });
      return;
    }
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT p.IdPat, p.NomPat,
                DATE_FORMAT(p.DateNaisPat, '%Y-%m-%d') AS birthDate,
                p.antecedent, e.nom_entite
         FROM patient p
         INNER JOIN entite e ON e.clinic_id = p.clinic_id AND e.code_entite = p.code_entite
         WHERE p.clinic_id = ?
           AND (CAST(p.IdPat AS CHAR) = ? OR p.NomPat LIKE ?)
         ORDER BY (CAST(p.IdPat AS CHAR) = ?) DESC, p.NomPat, p.IdPat
         LIMIT 20`,
        [Number(claims.clinicId), query, `%${query}%`, query],
      );
      response.json({ patients: rows.map((row) => ({
        id: Number(row.IdPat),
        name: String(row.NomPat),
        birthDate: row.birthDate === null ? null : String(row.birthDate),
        antecedent: row.antecedent === null ? null : String(row.antecedent),
        entityName: String(row.nom_entite),
      })) });
    } catch (error) {
      next(error);
    }
  },
);

app.patch(
  "/api/consultations/patients/:id/antecedents",
  requireAuth,
  requirePermission("consultation", "update"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const idText = typeof request.params.id === "string" ? request.params.id : "";
    const patientId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
    const antecedent = isRecord(request.body) ? request.body.antecedent : undefined;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || typeof antecedent !== "string" || antecedent.length > 20_000) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    try {
      const [updated] = await pool.execute<ResultSetHeader>(
        "UPDATE patient SET antecedent = ? WHERE clinic_id = ? AND IdPat = ?",
        [antecedent.trim() || null, Number(claims.clinicId), patientId],
      );
      if (updated.affectedRows === 0) {
        const [patients] = await pool.execute<RowDataPacket[]>(
          "SELECT 1 FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1",
          [Number(claims.clinicId), patientId],
        );
        if (!patients.length) {
          response.status(404).json({ error: { code: "patient_not_found" } });
          return;
        }
      }
      response.json({ antecedent: antecedent.trim() || null });
    } catch (error) {
      next(error);
    }
  },
);


app.get(
  "/api/consultations/patients/:id/history",
  requireAuth,
  requirePermission("consultation", "read"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const idText = typeof request.params.id === "string" ? request.params.id : "";
    const patientId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    if (!Number.isSafeInteger(patientId) || patientId <= 0) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    try {
      const [assignedPatients] = await pool.execute<RowDataPacket[]>(
        "SELECT 1 FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1",
        [Number(claims.clinicId), patientId],
      );
      if (!assignedPatients.length) {
        response.status(404).json({ error: { code: "patient_not_assigned" } });
        return;
      }
      response.json({
        consultations: await loadPatientConsultationHistory(Number(claims.clinicId), patientId),
      });
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/consultations",
  requireAuth,
  requirePermission("consultation", "create"),
  requireLinkedDoctor,
  async (request, response, next) => {
    const claims: unknown = response.locals.auth;
    const doctorId = Number(response.locals.doctorId);
    const body: unknown = request.body;
    if (!isAuthClaims(claims)) {
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    const appointmentIdValue = isRecord(body) ? body.appointmentId : undefined;
    const appointmentId = appointmentIdValue === null
      ? null
      : Number.isSafeInteger(appointmentIdValue) && Number(appointmentIdValue) > 0
        ? Number(appointmentIdValue)
        : Number.NaN;
    const vitalsIdValue = isRecord(body) ? body.vitalsId : undefined;
    const vitalsId = vitalsIdValue === undefined || vitalsIdValue === null
      ? null
      : Number.isSafeInteger(vitalsIdValue) && Number(vitalsIdValue) > 0 ? Number(vitalsIdValue) : Number.NaN;
    const patientId = isRecord(body) && Number.isSafeInteger(body.patientId) && Number(body.patientId) > 0
      ? Number(body.patientId)
      : Number.NaN;
    const plainte = isRecord(body) ? clinicalNoteField(body.plainte, 20_000) : null;
    const examenClinique = isRecord(body) ? clinicalNoteField(body.examenClinique, 20_000) : null;
    const diagnostic = isRecord(body) ? clinicalNoteField(body.diagnostic, 20_000) : null;
    const traitSoins = isRecord(body) ? clinicalNoteField(body.traitSoins, 20_000) : null;
    const hma = isRecord(body) ? clinicalNoteField(body.hma, 20_000, true) : null;
    const ca = isRecord(body) ? clinicalNoteField(body.ca, 20_000, true) : null;
    if (
      (appointmentId !== null && (!Number.isSafeInteger(appointmentId) || appointmentId <= 0)) ||
      (vitalsId !== null && (!Number.isSafeInteger(vitalsId) || vitalsId <= 0)) ||
      (appointmentId !== null && vitalsId !== null) ||
      (appointmentId === null && (!Number.isSafeInteger(patientId) || patientId <= 0)) ||
      !plainte || !examenClinique || !diagnostic || !traitSoins ||
      hma === null || ca === null
    ) {
      response.status(400).json({ error: { code: "invalid_input" } });
      return;
    }
    const clinicId = Number(claims.clinicId);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      let selectedPatientId = patientId;
      let appointment: RowDataPacket | undefined;
      if (appointmentId !== null) {
        const [appointments] = await connection.execute<RowDataPacket[]>(
          `SELECT r.IdPat, r.StatutRDV FROM rendezvous r
           INNER JOIN medecin assigned_doctor ON assigned_doctor.idmed = r.idmed
           INNER JOIN medecin linked_doctor ON linked_doctor.idmed = ?
           WHERE r.clinic_id = ? AND r.IDRDV = ?
             AND (r.idmed = ? OR assigned_doctor.idspec = linked_doctor.idspec OR ${extraServiceSql("r.clinic_id","assigned_doctor.idspec","linked_doctor.idmed")})
           LIMIT 1 FOR UPDATE`,
          [doctorId, clinicId, appointmentId, doctorId],
        );
        appointment = appointments[0];
        if (!appointment) {
          await connection.rollback();
          response.status(404).json({ error: { code: "appointment_not_assigned" } });
          return;
        }
        if (appointment.StatutRDV !== "scheduled" && appointment.StatutRDV !== "confirmed") {
          await connection.rollback();
          response.status(409).json({ error: { code: "appointment_not_waiting" } });
          return;
        }
        selectedPatientId = Number(appointment.IdPat);
      } else {
        const [patients] = await connection.execute<RowDataPacket[]>(
          "SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1 FOR UPDATE",
          [clinicId, patientId],
        );
        if (!patients.length) {
          await connection.rollback();
          response.status(404).json({ error: { code: "patient_not_found" } });
          return;
        }
      }
      if (vitalsId !== null) {
        const [vitalsRows] = await connection.execute<RowDataPacket[]>("SELECT IdPrel FROM preleverecept WHERE clinic_id=? AND IdPat=? AND IdPrel=? AND IDRDV IS NULL AND IDCons IS NULL LIMIT 1 FOR UPDATE", [clinicId, selectedPatientId, vitalsId]);
        if (!vitalsRows.length) {
          await connection.rollback();
          response.status(409).json({ error: { code: "vitals_record_not_attachable" } });
          return;
        }
      }
      const [authors] = await connection.execute<RowDataPacket[]>(
        "SELECT name FROM users WHERE id = ? AND clinic_id = ? AND account_status = 'active' LIMIT 1",
        [claims.sub, clinicId],
      );
      if (!authors.length) {
        await connection.rollback();
        response.status(403).json({ error: { code: "account_suspended" } });
        return;
      }
      let createdConsultationId: number;
      if (appointmentId !== null) {
        const [consultationInsert] = await connection.execute<ResultSetHeader>(
          `INSERT INTO consultation
           (clinic_id, IDRDV, IdPat, idmed, dateCons, HeureCons, plainte, examenClinique,
            Diagnostic, trait_soins, hma, CA, created_by_user_id, author_name)
           SELECT ?, r.IDRDV, r.IdPat, ?, r.DateRDV, r.HeureRDV, ?, ?, ?, ?, ?, ?, ?, ?
           FROM rendezvous r WHERE r.clinic_id = ? AND r.IDRDV = ?`,
          [clinicId, doctorId, plainte, examenClinique, diagnostic, traitSoins, hma, ca,
            Number(claims.sub), String(authors[0].name), clinicId, appointmentId],
        );
        createdConsultationId = Number(consultationInsert.insertId);
        await connection.execute("UPDATE preleverecept SET IDCons=? WHERE clinic_id=? AND IdPat=? AND IDRDV=? AND IDCons IS NULL", [createdConsultationId, clinicId, selectedPatientId, appointmentId]);
        await connection.execute<ResultSetHeader>(
          `UPDATE rendezvous SET StatutRDV = 'completed', DateRealisee = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND IDRDV = ?`,
          [clinicId, appointmentId],
        );
      } else {
        const [consultationInsert] = await connection.execute<ResultSetHeader>(
          `INSERT INTO consultation
           (clinic_id, IDRDV, IdPat, idmed, dateCons, HeureCons, plainte, examenClinique,
            Diagnostic, trait_soins, hma, CA, created_by_user_id, author_name)
           SELECT ?, NULL, p.IdPat, ?, CURRENT_DATE, CURRENT_TIME, ?, ?, ?, ?, ?, ?, ?, ?
           FROM patient p WHERE p.clinic_id = ? AND p.IdPat = ?`,
          [clinicId, doctorId, plainte, examenClinique, diagnostic, traitSoins, hma, ca,
            Number(claims.sub), String(authors[0].name), clinicId, selectedPatientId],
        );
        createdConsultationId = Number(consultationInsert.insertId);
        if (vitalsId !== null) {
          const [linkedVitals] = await connection.execute<ResultSetHeader>("UPDATE preleverecept SET IDCons=? WHERE clinic_id=? AND IdPat=? AND IdPrel=? AND IDRDV IS NULL AND IDCons IS NULL", [createdConsultationId, clinicId, selectedPatientId, vitalsId]);
          if (linkedVitals.affectedRows !== 1) {
            await connection.rollback();
            response.status(409).json({ error: { code: "vitals_record_not_attachable" } });
            return;
          }
        }
      }
      await connection.commit();
      await syncBillingAfterCare(clinicId,Number(claims.sub),connection);
      const consultationHistory = (await loadPatientConsultationHistory(clinicId, selectedPatientId))[0];
      response.status(201).json({
        consultation: appointmentId === null
          ? consultationHistory
          : (await loadPatientConsultationHistory(clinicId, selectedPatientId))
              .find((entry) => entry.appointmentId === appointmentId),
      });
    } catch (error) {
      await connection.rollback();
      if (isRecord(error) && error.code === "ER_DUP_ENTRY") {
        response.status(409).json({ error: { code: "consultation_already_recorded" } });
        return;
      }
      next(error);
    } finally {
      connection.release();
    }
  },
);

app.get("/api/rendezvous", requireAuth, requirePermission("appointments", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const dateValue = request.query.date;
  const date = typeof dateValue === "string" ? dateValue : undefined;
  const fromValue = request.query.from;
  const toValue = request.query.to;
  const from = typeof fromValue === "string" ? fromValue : undefined;
  const to = typeof toValue === "string" ? toValue : undefined;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if ((date !== undefined && (!validDateOnly(date) || from !== undefined || to !== undefined)) ||
      (from !== undefined || to !== undefined) && (from === undefined || to === undefined || !validDateOnly(from) || !validDateOnly(to) || from > to)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    response.json({ appointments: await loadAppointments(Number(claims.clinicId), from ?? date, to) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/rendezvous/performance", requireAuth, requirePermission("appointments", "read"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const from = request.query.from;
  const to = request.query.to;
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (typeof from !== "string" || typeof to !== "string" || !validDateOnly(from) || !validDateOnly(to) || from > to) {
    response.status(400).json({ error: { code: "invalid_input" } }); return;
  }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT DATE_FORMAT(DateRDV, '%Y-%m-%d') AS date, COUNT(*) AS total,
              SUM(StatutRDV = 'completed') AS completed,
              SUM(StatutRDV IN ('scheduled','confirmed')) AS pending,
              SUM(StatutRDV = 'cancelled') AS cancelled,
              SUM(StatutRDV = 'no_show') AS noShow
       FROM rendezvous WHERE clinic_id = ? AND DateRDV BETWEEN ? AND ?
       GROUP BY DateRDV ORDER BY DateRDV`,
      [Number(claims.clinicId), from, to],
    );
    const days = rows.map((row) => ({ date: String(row.date), total: Number(row.total), completed: Number(row.completed), pending: Number(row.pending), cancelled: Number(row.cancelled), noShow: Number(row.noShow) }));
    const totals = days.reduce((sum, day) => ({ total: sum.total + day.total, completed: sum.completed + day.completed, pending: sum.pending + day.pending, cancelled: sum.cancelled + day.cancelled, noShow: sum.noShow + day.noShow }), { total: 0, completed: 0, pending: 0, cancelled: 0, noShow: 0 });
    response.json({ totals, days });
  } catch (error) { next(error); }
});

app.post("/api/rendezvous", requireAuth, requirePermission("appointments", "create"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const input = parseAppointmentInput(request.body);
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!input) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [patients] = await connection.execute<RowDataPacket[]>(
      "SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1 FOR UPDATE",
      [clinicId, input.patientId],
    );
    if (!patients.length) throw Object.assign(new Error("patient_not_found"), { statusCode: 404 });
    const doctors = await appointmentDoctors(connection,clinicId,input.doctorId);
    if (!doctors.length) throw Object.assign(new Error("doctor_not_found"), { statusCode: 404 });
    await ensurePatientSlotAvailable(connection, clinicId, input);
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO rendezvous
       (clinic_id, DateRDV, HeureRDV, IdPat, idmed, motifRDV, StatutRDV, DateRealisee)
       VALUES (?, ?, ?, ?, ?, ?, 'scheduled', NULL)`,
      [clinicId, input.date, input.time, input.patientId, input.doctorId, input.reason],
    );
    await connection.commit();
    response.status(201).json({
      appointment: (await loadAppointments(clinicId, input.date)).find((appointment) => appointment.id === Number(result.insertId)),
    });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    if (isRecord(error) && (error.code === "ER_LOCK_DEADLOCK" || error.code === "ER_LOCK_WAIT_TIMEOUT")) {
      response.status(409).json({ error: { code: "appointment_conflict" } });
      return;
    }
    next(error);
  } finally {
    connection.release();
  }
});

app.post("/api/rendezvous/:id/reschedule", requireAuth, requirePermission("appointments", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const sourceId = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const input = parseAppointmentInput(request.body);
  if (!isAuthClaims(claims)) { response.status(401).json({ error: { code: "unauthenticated" } }); return; }
  if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || !input) { response.status(400).json({ error: { code: "invalid_input" } }); return; }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sourceRows] = await connection.execute<RowDataPacket[]>("SELECT IdPat,StatutRDV FROM rendezvous WHERE clinic_id=? AND IDRDV=? LIMIT 1 FOR UPDATE", [clinicId, sourceId]);
    if (!sourceRows.length) throw Object.assign(new Error("appointment_not_found"), { statusCode: 404 });
    if (sourceRows[0].StatutRDV !== "no_show") throw Object.assign(new Error("appointment_reschedule_not_allowed"), { statusCode: 409 });
    if (Number(sourceRows[0].IdPat) !== input.patientId) throw Object.assign(new Error("reschedule_patient_mismatch"), { statusCode: 409 });
    const [existingReschedules] = await connection.execute<RowDataPacket[]>("SELECT IDRDV FROM rendezvous WHERE clinic_id=? AND RescheduledFromID=? LIMIT 1", [clinicId, sourceId]);
    if (existingReschedules.length) throw Object.assign(new Error("appointment_already_rescheduled"), { statusCode: 409 });
    const [todayRows] = await connection.query<RowDataPacket[]>("SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today");
    if (input.date < String(todayRows[0].today)) throw Object.assign(new Error("reschedule_date_in_past"), { statusCode: 400 });
    const [patients] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=? LIMIT 1 FOR UPDATE", [clinicId, input.patientId]);
    if (!patients.length) throw Object.assign(new Error("patient_not_found"), { statusCode: 404 });
    const doctors = await appointmentDoctors(connection,clinicId,input.doctorId);
    if (!doctors.length) throw Object.assign(new Error("doctor_not_found"), { statusCode: 404 });
    await ensurePatientSlotAvailable(connection, clinicId, input);
    const [created] = await connection.execute<ResultSetHeader>(
      `INSERT INTO rendezvous (clinic_id,DateRDV,HeureRDV,IdPat,idmed,motifRDV,StatutRDV,RescheduledFromID,DateRealisee)
       VALUES (?,?,?,?,?,?,'scheduled',?,NULL)`,
      [clinicId, input.date, input.time, input.patientId, input.doctorId, input.reason, sourceId],
    );
    await connection.commit();
    response.status(201).json({ appointment: (await loadAppointments(clinicId, input.date)).find((item) => item.id === Number(created.insertId)) });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && typeof error.statusCode === "number") { response.status(error.statusCode).json({ error: { code: error.message } }); return; }
    if (isRecord(error) && (error.code === "ER_LOCK_DEADLOCK" || error.code === "ER_LOCK_WAIT_TIMEOUT")) { response.status(409).json({ error: { code: "appointment_conflict" } }); return; }
    next(error);
  } finally { connection.release(); }
});

app.put("/api/rendezvous/:id", requireAuth, requirePermission("appointments", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const input = parseAppointmentInput(request.body);
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0 || !input) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute<RowDataPacket[]>(
      "SELECT StatutRDV FROM rendezvous WHERE clinic_id = ? AND IDRDV = ? LIMIT 1 FOR UPDATE",
      [clinicId, id],
    );
    if (!existing.length) throw Object.assign(new Error("appointment_not_found"), { statusCode: 404 });
    if (existing[0].StatutRDV === "completed" || existing[0].StatutRDV === "cancelled" || existing[0].StatutRDV === "no_show") {
      throw Object.assign(new Error("appointment_not_editable"), { statusCode: 409 });
    }
    const [patients] = await connection.execute<RowDataPacket[]>(
      "SELECT IdPat FROM patient WHERE clinic_id = ? AND IdPat = ? LIMIT 1 FOR UPDATE",
      [clinicId, input.patientId],
    );
    if (!patients.length) throw Object.assign(new Error("patient_not_found"), { statusCode: 404 });
    const doctors = await appointmentDoctors(connection,clinicId,input.doctorId);
    if (!doctors.length) throw Object.assign(new Error("doctor_not_found"), { statusCode: 404 });
    await ensurePatientSlotAvailable(connection, clinicId, input, id);
    await connection.execute<ResultSetHeader>(
      `UPDATE rendezvous SET DateRDV = ?, HeureRDV = ?, IdPat = ?, idmed = ?,
       motifRDV = ? WHERE clinic_id = ? AND IDRDV = ?`,
      [input.date, input.time, input.patientId, input.doctorId, input.reason, clinicId, id],
    );
    await connection.commit();
    response.json({
      appointment: (await loadAppointments(clinicId, input.date)).find((appointment) => appointment.id === id),
    });
  } catch (error) {
    await connection.rollback();
    if (isRecord(error) && typeof error.statusCode === "number") {
      response.status(error.statusCode).json({ error: { code: error.message } });
      return;
    }
    if (isRecord(error) && (error.code === "ER_LOCK_DEADLOCK" || error.code === "ER_LOCK_WAIT_TIMEOUT")) {
      response.status(409).json({ error: { code: "appointment_conflict" } });
      return;
    }
    next(error);
  } finally {
    connection.release();
  }
});

app.patch("/api/rendezvous/:id/status", requireAuth, requirePermission("appointments", "update"), async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const idText = typeof request.params.id === "string" ? request.params.id : "";
  const id = /^\d+$/.test(idText) ? Number(idText) : Number.NaN;
  const body: unknown = request.body;
  const status = isRecord(body) ? body.status : undefined;
  const validStatuses: AppointmentStatus[] = ["scheduled", "confirmed", "completed", "cancelled", "no_show"];
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!Number.isSafeInteger(id) || id <= 0 || typeof status !== "string" || !validStatuses.includes(status as AppointmentStatus)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const clinicId = Number(claims.clinicId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute<RowDataPacket[]>(
      "SELECT StatutRDV FROM rendezvous WHERE clinic_id = ? AND IDRDV = ? LIMIT 1 FOR UPDATE",
      [clinicId, id],
    );
    if (!existing.length) {
      await connection.rollback();
      response.status(404).json({ error: { code: "appointment_not_found" } });
      return;
    }
    const currentStatus = existing[0].StatutRDV as AppointmentStatus;
    if (currentStatus === status) {
      await connection.commit();
      response.json({ id, status });
      return;
    }
    if (currentStatus !== "scheduled" && currentStatus !== "confirmed") {
      await connection.rollback();
      response.status(409).json({ error: { code: "appointment_status_final" } });
      return;
    }
    await connection.execute<ResultSetHeader>(
      `UPDATE rendezvous
       SET StatutRDV = ?, DateRealisee = ${status === "completed" ? "CURRENT_TIMESTAMP" : "NULL"}
       WHERE clinic_id = ? AND IDRDV = ?`,
      [status, clinicId, id],
    );
    await connection.commit();
    response.json({ id, status });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get("/api/auth/me", requireAuth, async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    const [rows] = await pool.execute<UserSessionRow[]>(
      `SELECT u.id, u.name, u.email, u.role, u.permissions, u.doctor_id, u.clinic_id,
              c.name AS clinic_name, c.status AS clinic_status
       FROM users u
       INNER JOIN clinics c ON c.id = u.clinic_id
       WHERE u.id = ? AND u.clinic_id = ?
       LIMIT 1`,
      [claims.sub, claims.clinicId],
    );
    const user = rows[0];
    if (!user || user.clinic_status !== "active") {
      clearSession(response);
      response.status(401).json({ error: { code: "unauthenticated" } });
      return;
    }
    response.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        roleIds:response.locals.roleIds??[],
        permissions: response.locals.permissions,
        doctorId: user.doctor_id === null ? null : Number(user.doctor_id),
      },
      clinic: await getClinicProfile(user.clinic_id),
      subscription: response.locals.subscription,
    });
  } catch (error) {
    next(error);
  }
});

async function getClinicProfile(clinicId: number) {
  const [rows] = await pool.execute<ClinicProfileRow[]>(
    `SELECT id, name, national_id, rccm, tax_number, phone, address, logo_data
     FROM clinics WHERE id = ? LIMIT 1`,
    [clinicId],
  );
  const clinic = rows[0];
  if (!clinic) throw new Error("Établissement introuvable pour la session authentifiée.");
  return clinicProfile(clinic);
}

app.get("/api/clinic/profile", requireAuth, requireClinicAdmin, async (_request, response, next) => {
  const claims: unknown = response.locals.auth;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  try {
    response.json({ clinic: await getClinicProfile(Number(claims.clinicId)) });
  } catch (error) {
    next(error);
  }
});

app.put("/api/clinic/profile", requireAuth, requireClinicAdmin, async (request, response, next) => {
  const claims: unknown = response.locals.auth;
  const body: unknown = request.body;
  if (!isAuthClaims(claims)) {
    response.status(401).json({ error: { code: "unauthenticated" } });
    return;
  }
  if (!isRecord(body)) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  const nationalId = optionalStringField(body.nationalId, 80);
  const rccm = optionalStringField(body.rccm, 80);
  const taxNumber = optionalStringField(body.taxNumber, 80);
  const phone = optionalStringField(body.phone, 40);
  const address = optionalStringField(body.address, 255);
  if (
    nationalId === undefined || rccm === undefined || taxNumber === undefined ||
    phone === undefined || address === undefined || !validLogoData(body.logoData)
  ) {
    response.status(400).json({ error: { code: "invalid_input" } });
    return;
  }
  try {
    await pool.execute(
      `UPDATE clinics SET national_id = ?, rccm = ?, tax_number = ?, phone = ?, address = ?, logo_data = ?
       WHERE id = ?`,
      [nationalId, rccm, taxNumber, phone, address, body.logoData, Number(claims.clinicId)],
    );
    response.json({ clinic: await getClinicProfile(Number(claims.clinicId)) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/logout", (_request, response) => {
  clearSession(response);
  response.status(204).end();
});

if(process.env.NODE_ENV==="production")attachProductionWeb(app);

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  console.error("API request failed", error);
  response.status(500).json({ error: { code: "server_error" } });
});

try {
  await pool.query("SELECT 1 FROM clinics LIMIT 0");
  await initializeRegistrations(pool);
  await initializePublicContact(pool);
  await initializeDoctorServiceAccess();
} catch (error) {
  console.error(`Connexion à la base ${databaseName} impossible. Lancez d’abord npm run db:setup.`, error);
  process.exitCode = 1;
} 

if (process.exitCode !== 1) {
  let billingSweepRunning=false;
  const billingSweep=setInterval(async()=>{if(billingSweepRunning)return;billingSweepRunning=true;try{const[rows]=await pool.query<RowDataPacket[]>("SELECT DISTINCT clinic_id FROM hospitalisation WHERE DateSortie IS NULL");for(const row of rows)await syncAutomaticBilling(Number(row.clinic_id));}catch(error){console.error("Synchronisation quotidienne de facturation différée",error instanceof Error?error.message:"Erreur");}finally{billingSweepRunning=false;}},60_000);billingSweep.unref();
  app.listen(port, process.env.HOST??"0.0.0.0", () => {
    console.log(`API eClinic disponible sur http://127.0.0.1:${port}`);
  });
}
