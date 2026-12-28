import type { PoolConnection } from "mysql2/promise";
import type { RowDataPacket } from "mysql2";
import pool from "./database.js";
import { companyCoverage, toCents } from "../shared/company-billing.js";

// entite owns company identity. This table only stores its optional billing contract.
export async function ensureCompanyEntityProfiles(connection:PoolConnection,clinicId:number){
  await connection.execute(`INSERT INTO clinic_billing_companies(clinic_id,entity_code,name,categories,active,currency,coverage_starts_on)
    SELECT e.clinic_id,e.code_entite,e.nom_entite,JSON_ARRAY('consultation','nursing','lab','stay','medicines','other'),0,COALESCE(bs.currency,'CDF'),CURRENT_DATE
    FROM entite e LEFT JOIN clinic_billing_settings bs ON bs.clinic_id=e.clinic_id
    WHERE e.clinic_id=? AND e.nom_entite<>'Privé' AND NOT EXISTS(SELECT 1 FROM clinic_billing_companies co WHERE co.clinic_id=e.clinic_id AND co.entity_code=e.code_entite)`,[clinicId]);
  await connection.execute("UPDATE clinic_billing_companies co INNER JOIN entite e ON e.clinic_id=co.clinic_id AND e.code_entite=co.entity_code SET co.name=e.nom_entite WHERE co.clinic_id=? AND BINARY co.name<>BINARY e.nom_entite",[clinicId]);
}

export async function removeUnusedCompanyEntityProfile(connection:PoolConnection,clinicId:number,entityCode:number){
  const [profiles]=await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_billing_companies WHERE clinic_id=? AND entity_code=? FOR UPDATE",[clinicId,entityCode]);
  if(!profiles.length)return true;
  const companyId=profiles[0].id;
  const [uses]=await connection.execute<RowDataPacket[]>("SELECT (SELECT COUNT(*) FROM clinic_company_invoices WHERE clinic_id=? AND company_id=?)+(SELECT COUNT(*) FROM clinic_company_payments WHERE clinic_id=? AND company_id=?)+(SELECT COUNT(*) FROM clinic_company_members WHERE clinic_id=? AND company_id=?) AS count",[clinicId,companyId,clinicId,companyId,clinicId,companyId]);
  if(Number(uses[0].count)>0)return false;
  await connection.execute("DELETE FROM clinic_billing_companies WHERE clinic_id=? AND id=?",[clinicId,companyId]);
  return true;
}

export const jsonValue = <T>(value: unknown): T => (typeof value === "string" ? JSON.parse(value) : value) as T;
export async function companyAudit(connection: PoolConnection, clinicId: number, actor: number, type: string, details: unknown) {
  await connection.execute("INSERT INTO clinic_company_billing_events(clinic_id,actor_id,event_type,details) VALUES (?,?,?,?)", [clinicId, actor, type, JSON.stringify(details)]);
}
export async function companyInvoiceBalance(connection: PoolConnection, clinicId: number, invoiceId: number) {
  const [rows] = await connection.execute<RowDataPacket[]>(`SELECT i.total_amount,ci.covered_amount,
    (SELECT COALESCE(SUM(p.amount),0) FROM clinic_invoice_payments p WHERE p.clinic_id=i.clinic_id AND p.invoice_id=i.id) AS paid,
    (SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=i.clinic_id AND a.invoice_id=i.id AND a.reversal_payment_id IS NULL) AS companyPaid
    FROM clinic_invoices i LEFT JOIN clinic_company_invoices ci ON ci.clinic_id=i.clinic_id AND ci.invoice_id=i.id WHERE i.clinic_id=? AND i.id=?`, [clinicId, invoiceId]);
  const row = rows[0];
  if (!row) return null;
  const companyPaid = toCents(row.companyPaid), paid = toCents(row.paid), total = toCents(row.total_amount), covered = toCents(row.covered_amount ?? 0);
  return { covered: covered / 100, companyPaid: companyPaid / 100, companyBalance: Math.max(0, covered - companyPaid) / 100, patientBalance: Math.max(0, total - covered - (paid - companyPaid)) / 100, paid: paid / 100 };
}

// Snapshot the contract once, then update the provisional share as the care journey grows.
// Preparing a statement authorizes settlement. Late care updates its current balance using the same contract.
export async function syncCompanyCoverage(clinicId: number, actor: number) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE", [clinicId]);
    await ensureCompanyEntityProfiles(connection,clinicId);
    const [rows] = await connection.execute<RowDataPacket[]>(`SELECT i.id,i.total_amount,i.currency,i.status,DATE_FORMAT(i.invoice_date,'%Y-%m') AS month,
      ci.invoice_id AS assigned,ci.company_id AS assignedCompany,ci.policy_json,ci.locked,
      co.id AS companyId,co.coverage_percent,co.categories,co.invoice_cap,co.currency AS contractCurrency,COALESCE(m.member_number,'') AS member_number,
      (SELECT COALESCE(SUM(p.amount),0) FROM clinic_invoice_payments p WHERE p.clinic_id=i.clinic_id AND p.invoice_id=i.id) AS paid,
      (SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=i.clinic_id AND a.invoice_id=i.id AND a.reversal_payment_id IS NULL) AS companyPaid
      FROM clinic_invoices i LEFT JOIN clinic_company_invoices ci ON ci.clinic_id=i.clinic_id AND ci.invoice_id=i.id
      INNER JOIN patient patient_entity ON patient_entity.clinic_id=i.clinic_id AND patient_entity.IdPat=i.patient_id
      LEFT JOIN clinic_billing_companies co ON co.clinic_id=patient_entity.clinic_id AND co.entity_code=patient_entity.code_entite AND co.active=1 AND i.invoice_date>=COALESCE(co.coverage_starts_on,CURRENT_DATE)
      LEFT JOIN clinic_company_members m ON m.clinic_id=i.clinic_id AND m.patient_id=i.patient_id AND m.company_id=co.id
      WHERE i.clinic_id=? AND i.status<>'cancelled' AND (ci.invoice_id IS NOT NULL OR (co.id IS NOT NULL AND (m.id IS NULL OR (i.invoice_date>=m.starts_on AND (m.ends_on IS NULL OR i.invoice_date<=m.ends_on))))) ORDER BY i.id FOR UPDATE`, [clinicId]);
    for (const row of rows) {
      if (!row.assigned && row.currency !== row.contractCurrency) continue;
      const policy = row.assigned ? jsonValue<{ percent: number; cap: number | null; categories: string[] }>(row.policy_json) : { percent: Number(row.coverage_percent), cap: row.invoice_cap === null ? null : Number(row.invoice_cap), categories: jsonValue<string[]>(row.categories) };
      const [items] = await connection.execute<RowDataPacket[]>("SELECT billing_category,source_type,line_total,pricing_pending FROM clinic_invoice_items WHERE clinic_id=? AND invoice_id=?", [clinicId, row.id]);
      const categorized = items.filter(item => !item.pricing_pending).map(item => ({ category: item.source_type === "manual" ? "other" : ({ vitals: "nursing", hospital_vitals: "nursing", nursing: "nursing", hospital_day: "stay", exam: "lab", pharmacy: "medicines", consultation: "consultation" } as Record<string, string>)[String(item.source_type)] ?? String(item.billing_category), total: Number(item.line_total) }));
      const covered = Math.max(Number(row.companyPaid), companyCoverage(categorized, policy.percent, policy.cap, policy.categories, Number(row.total_amount), Number(row.paid) - Number(row.companyPaid)));
      if (!row.assigned && covered <= 0 && !items.some(item => item.pricing_pending)) continue;
      if (!row.assigned) {
        await connection.execute("INSERT INTO clinic_company_invoices(invoice_id,clinic_id,company_id,statement_month,covered_amount,member_number,policy_json) VALUES (?,?,?,?,?,?,?)", [row.id, clinicId, row.companyId, row.month, covered, row.member_number, JSON.stringify(policy)]);
        await companyAudit(connection, clinicId, actor, "coverage_created", { invoiceId: row.id, companyId: row.companyId, covered, policy });
      } else await connection.execute("UPDATE clinic_company_invoices SET covered_amount=? WHERE clinic_id=? AND invoice_id=?", [covered, clinicId, row.id]);
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

export async function updateCompanyInvoiceStatus(connection: PoolConnection, clinicId: number, invoiceId: number) {
  const balance = await companyInvoiceBalance(connection, clinicId, invoiceId);
  const [pending] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_invoice_items WHERE clinic_id=? AND invoice_id=? AND pricing_pending=1 LIMIT 1", [clinicId, invoiceId]);
  await connection.execute("UPDATE clinic_invoices SET status=IF(total_amount<=? AND ?=0,'paid',IF(? > 0,'partial','unpaid')) WHERE clinic_id=? AND id=? AND status<>'cancelled'", [balance!.paid, pending.length, balance!.paid, clinicId, invoiceId]);
}
