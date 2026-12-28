import pool from "./database.js";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import { ensureCompanyEntityProfiles } from "./company-billing.js";

export async function initializeCompanyBilling() {
  const tables = [
    `CREATE TABLE IF NOT EXISTS clinic_billing_companies (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(160) NOT NULL, contact VARCHAR(180) NOT NULL DEFAULT '', address VARCHAR(255) NOT NULL DEFAULT '',
      coverage_percent DECIMAL(5,2) NOT NULL DEFAULT 100, categories JSON NOT NULL,
      invoice_cap DECIMAL(12,2) NULL, currency VARCHAR(8) NOT NULL DEFAULT 'CDF', active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY company_clinic_id(clinic_id,id), UNIQUE KEY company_clinic_name(clinic_id,name),
      FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_members (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL,
      company_id BIGINT UNSIGNED NOT NULL, patient_id BIGINT UNSIGNED NOT NULL, member_number VARCHAR(100) NOT NULL DEFAULT '',
      starts_on DATE NOT NULL, ends_on DATE NULL,
      UNIQUE KEY company_member_patient(clinic_id,patient_id),
      FOREIGN KEY(clinic_id,company_id) REFERENCES clinic_billing_companies(clinic_id,id) ON DELETE RESTRICT,
      FOREIGN KEY(clinic_id,patient_id) REFERENCES patient(clinic_id,IdPat) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_invoices (
      invoice_id BIGINT UNSIGNED NOT NULL PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL, company_id BIGINT UNSIGNED NOT NULL,
      statement_month CHAR(7) NOT NULL, covered_amount DECIMAL(12,2) NOT NULL, member_number VARCHAR(100) NOT NULL,
      policy_json JSON NOT NULL, locked BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY company_month(clinic_id,company_id,statement_month),
      FOREIGN KEY(invoice_id) REFERENCES clinic_invoices(id) ON DELETE RESTRICT,
      FOREIGN KEY(clinic_id,company_id) REFERENCES clinic_billing_companies(clinic_id,id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_payments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL, company_id BIGINT UNSIGNED NOT NULL,
      currency VARCHAR(8) NOT NULL, amount DECIMAL(12,2) NOT NULL, paid_on DATE NOT NULL,
      method VARCHAR(20) NOT NULL, reference VARCHAR(120) NOT NULL DEFAULT '', status VARCHAR(12) NOT NULL DEFAULT 'active',
      cancellation_reason VARCHAR(255) NULL, actor_id BIGINT UNSIGNED NOT NULL, cancelled_by BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, cancelled_at TIMESTAMP NULL,
      UNIQUE KEY company_payment_clinic(clinic_id,id),
      FOREIGN KEY(clinic_id,company_id) REFERENCES clinic_billing_companies(clinic_id,id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_allocations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL,
      payment_id BIGINT UNSIGNED NOT NULL, invoice_id BIGINT UNSIGNED NOT NULL, amount DECIMAL(12,2) NOT NULL,
      invoice_payment_id BIGINT UNSIGNED NOT NULL, reversal_payment_id BIGINT UNSIGNED NULL,
      actor_id BIGINT UNSIGNED NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY company_allocation_payment(invoice_payment_id), KEY company_invoice_alloc(clinic_id,invoice_id),
      FOREIGN KEY(clinic_id,payment_id) REFERENCES clinic_company_payments(clinic_id,id) ON DELETE RESTRICT,
      FOREIGN KEY(invoice_id) REFERENCES clinic_invoices(id) ON DELETE RESTRICT,
      FOREIGN KEY(invoice_payment_id) REFERENCES clinic_invoice_payments(id) ON DELETE RESTRICT,
      FOREIGN KEY(reversal_payment_id) REFERENCES clinic_invoice_payments(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_billing_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL,
      actor_id BIGINT UNSIGNED NOT NULL, event_type VARCHAR(40) NOT NULL, details JSON NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY company_event_clinic(clinic_id,id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS clinic_company_requests (
      clinic_id BIGINT UNSIGNED NOT NULL, request_key VARCHAR(80) NOT NULL, fingerprint CHAR(64) NOT NULL,
      result_json JSON NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id,request_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ];
  for (const table of tables) await pool.query(table);
  const [columns] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM clinic_billing_companies");
  if (!columns.some(row=>row.Field==='entity_code')) await pool.query("ALTER TABLE clinic_billing_companies ADD COLUMN entity_code BIGINT UNSIGNED NULL, ADD UNIQUE KEY company_entity_unique(clinic_id,entity_code), ADD CONSTRAINT company_entity_fk FOREIGN KEY(clinic_id,entity_code) REFERENCES entite(clinic_id,code_entite) ON DELETE RESTRICT");
  if (!columns.some(row=>row.Field==='coverage_starts_on')) await pool.query("ALTER TABLE clinic_billing_companies ADD COLUMN coverage_starts_on DATE NULL");
  const connection=await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [clinics]=await connection.query<RowDataPacket[]>("SELECT id FROM clinics ORDER BY id FOR UPDATE");
    const [legacy]=await connection.query<RowDataPacket[]>("SELECT id,clinic_id,name FROM clinic_billing_companies WHERE entity_code IS NULL ORDER BY id FOR UPDATE");
    for(const company of legacy){
      if(company.name==='Privé'){await connection.execute("UPDATE clinic_billing_companies SET active=0 WHERE id=?",[company.id]);continue;}
      const [existing]=await connection.execute<RowDataPacket[]>("SELECT code_entite FROM entite WHERE clinic_id=? AND nom_entite=?",[company.clinic_id,company.name]);
      let entityCode=existing[0]?.code_entite;
      if(!entityCode){const [created]=await connection.execute<ResultSetHeader>("INSERT INTO entite(clinic_id,nom_entite) VALUES (?,?)",[company.clinic_id,company.name]);entityCode=created.insertId;}
      await connection.execute("UPDATE clinic_billing_companies SET entity_code=?,coverage_starts_on=COALESCE(coverage_starts_on,DATE(created_at)) WHERE id=?",[entityCode,company.id]);
    }
    for(const clinic of clinics)await ensureCompanyEntityProfiles(connection,Number(clinic.id));
    await connection.commit();
  }catch(error){await connection.rollback();throw error;}finally{connection.release();}
}
