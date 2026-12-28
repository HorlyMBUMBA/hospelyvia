import type { RowDataPacket } from "mysql2";
import pool from "./database.js";
export async function initializeAutomaticBilling(){
  async function add(table:string,definitions:Record<string,string>){const [rows]=await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM ??",[table]);const names=new Set(rows.map(row=>row.Field));for(const[name,type]of Object.entries(definitions))if(!names.has(name))await pool.query(`ALTER TABLE ?? ADD COLUMN ?? ${type}`,[table,name]);}
  await add("clinic_invoices",{auto_episode_key:"VARCHAR(100) NULL",currency:"VARCHAR(8) NOT NULL DEFAULT 'CDF'",care_closed_on:"DATE NULL"});
  await add("clinic_invoice_items",{pricing_pending:"TINYINT(1) NOT NULL DEFAULT 0",billing_category:"VARCHAR(30) NOT NULL DEFAULT 'other'"});
  const [columns]=await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM clinic_invoice_items WHERE Field='source_type'");
  if(!String(columns[0].Type).includes("pharmacy"))await pool.query("ALTER TABLE clinic_invoice_items MODIFY source_type ENUM('manual','consultation','vitals','exam','hospital_day','pharmacy','nursing','hospital_vitals') NOT NULL DEFAULT 'manual', MODIFY quantity DECIMAL(12,3) NOT NULL DEFAULT 1");
  const [indexes]=await pool.query<RowDataPacket[]>("SHOW INDEX FROM clinic_invoices WHERE Key_name='invoice_auto_episode_unique'");
  if(!indexes.length)await pool.query("ALTER TABLE clinic_invoices ADD UNIQUE KEY invoice_auto_episode_unique(clinic_id,patient_id,auto_episode_key)");
  await add("pharmacy_delivery_events",{billed_unit_price:"DECIMAL(12,2) NULL",billed_purchase_price:"DECIMAL(24,8) NULL",billed_retail_margin:"DECIMAL(24,8) NULL",billed_exchange_rate:"DECIMAL(24,8) NULL",billed_rate_id:"BIGINT NULL",billed_price_method:"VARCHAR(20) NULL"});
  await pool.query("CREATE TABLE IF NOT EXISTS clinic_billing_settings (clinic_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,currency VARCHAR(8) NOT NULL DEFAULT 'CDF',CONSTRAINT billing_settings_clinic_fk FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  await add("clinic_billing_settings",{baseline_json:"JSON NULL",started_on:"DATE NULL"});
  // Do not reinterpret unlinked historical manual invoices as new charges.
  await pool.query(`INSERT INTO clinic_billing_settings(clinic_id,baseline_json,started_on)
    SELECT c.id,JSON_OBJECT(
      'consultation',(SELECT COALESCE(MAX(IDCons),0) FROM consultation WHERE clinic_id=c.id),
      'vitals',(SELECT COALESCE(MAX(IdPrel),0) FROM preleverecept WHERE clinic_id=c.id),
      'examIds',COALESCE((SELECT JSON_ARRAYAGG(e.examenID) FROM examen e INNER JOIN consultation co ON co.IDCons=e.IDCons WHERE co.clinic_id=c.id AND e.statut='Réalisé'),JSON_ARRAY()),
      'nursing',(SELECT COALESCE(MAX(IdTraite),0) FROM traitement WHERE clinic_id=c.id),
      'hospital_vitals',(SELECT COALESCE(MAX(IdPrel),0) FROM pelevement WHERE clinic_id=c.id),
      'pharmacy',(SELECT COALESCE(MAX(id),0) FROM pharmacy_delivery_events WHERE clinic_id=c.id)
    ),CURRENT_DATE FROM clinics c
    ON DUPLICATE KEY UPDATE baseline_json=IF(baseline_json IS NULL,VALUES(baseline_json),JSON_SET(baseline_json,'$.examIds',COALESCE(JSON_EXTRACT(baseline_json,'$.examIds'),JSON_EXTRACT(VALUES(baseline_json),'$.examIds')))),started_on=COALESCE(started_on,VALUES(started_on))`);
}
