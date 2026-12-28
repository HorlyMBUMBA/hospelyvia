import type { RowDataPacket } from "mysql2";
import pool from "./database.js";
import type { ExamReferral } from "../shared/exam-referrals.js";

export async function initializeExamReferrals() {
  const [columns] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM examen");
  const existing = new Set(columns.map(column => column.Field));
  const additions = {
    execution_location: "ENUM('internal','external') NOT NULL DEFAULT 'internal'",
    external_provider: "VARCHAR(180) NULL",
    external_contact: "VARCHAR(160) NULL",
    referral_status: "ENUM('to_refer','referred','result_received') NULL",
    referred_at: "DATETIME NULL",
    external_report: "MEDIUMBLOB NULL",
    external_report_name: "VARCHAR(180) NULL",
    external_report_mime: "VARCHAR(50) NULL",
  };
  for (const [name, type] of Object.entries(additions)) if (!existing.has(name)) await pool.query(`ALTER TABLE examen ADD COLUMN ${name} ${type}`);
  const [fees] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM clinic_fee_catalog LIKE 'exam_category'");
  if (!fees.length) await pool.query("ALTER TABLE clinic_fee_catalog ADD COLUMN exam_category VARCHAR(55) NULL");
  await pool.query(`CREATE TABLE IF NOT EXISTS exam_referral_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    exam_id BIGINT NOT NULL, clinic_id BIGINT UNSIGNED NOT NULL,
    event_type ENUM('saved','referred','result_received') NOT NULL,
    provider VARCHAR(180) NULL, actor_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY referral_event_exam (clinic_id,exam_id,id),
    FOREIGN KEY (exam_id) REFERENCES examen(examenID) ON DELETE CASCADE,
    FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);
}
export const referralColumns = "e.execution_location, e.external_provider, e.external_contact, e.referral_status, e.referred_at, e.external_report_name";
export function examReferral(row: RowDataPacket): ExamReferral {
  return { executionLocation: row.execution_location === "external" ? "external" : "internal", externalProvider: row.external_provider ?? null, externalContact: row.external_contact ?? null, referralStatus: row.referral_status ?? null, referredAt: row.referred_at instanceof Date ? row.referred_at.toISOString() : row.referred_at ?? null, reportName: row.external_report_name ?? null, reportAvailable: Boolean(row.external_report_name) };
}
export function examFeeExpression(field: "id" | "label" | "unit_price"): string {
  return `COALESCE((SELECT f.${field} FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='exam' AND f.fee_code=CONCAT('EXAM-',el.id) LIMIT 1),
    (SELECT f.${field} FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='exam' AND f.exam_category=el.categorieExam ORDER BY f.id DESC LIMIT 1),
    (SELECT f.${field} FROM clinic_fee_catalog f WHERE f.clinic_id=c.clinic_id AND f.active=1 AND f.category='exam' AND f.fee_code='EXAM-GENERAL' LIMIT 1))`;
}
export function parseExternalReport(value: unknown): { name: string; mime: string; bytes: Buffer } | null {
  if (typeof value !== "object" || value === null || !("name" in value) || typeof value.name !== "string" || !value.name.trim() || value.name.length > 180 || /[\\/\r\n]/.test(value.name) || !("dataUrl" in value) || typeof value.dataUrl !== "string" || value.dataUrl.length > 1_400_000) return null;
  const match = /^data:(application\/pdf|image\/png|image\/jpeg|image\/webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.dataUrl);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 1_000_000) return null;
  const valid = match[1] === "application/pdf" ? bytes.subarray(0,5).toString() === "%PDF-" : match[1] === "image/png" ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : match[1] === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217 : bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP";
  const extension = match[1] === "application/pdf" ? ".pdf" : match[1] === "image/jpeg" ? ".jpg" : match[1] === "image/webp" ? ".webp" : ".png";
  const name = (value.name.trim().replace(/\.[^.]+$/, "").slice(0, 160) || "compte-rendu") + extension;
  return valid ? { name, mime: match[1], bytes } : null;
}
