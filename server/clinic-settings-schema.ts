import type { RowDataPacket } from "mysql2";
import pool from "./database.js";

export async function initializeClinicSettings() {
  const [columns]=await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM specialite");
  const names=new Set(columns.map(row=>String(row.Field)));
  // Existing specialties stay shared and cannot be changed by an individual clinic.
  if(!names.has("clinic_id")) await pool.query("ALTER TABLE specialite ADD clinic_id BIGINT UNSIGNED NULL, ADD CONSTRAINT specialite_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE RESTRICT");
  if(!names.has("kind")) await pool.query("ALTER TABLE specialite ADD kind ENUM('specialty','service') NOT NULL DEFAULT 'specialty'");
  const [indexes]=await pool.query<RowDataPacket[]>("SHOW INDEX FROM specialite WHERE Key_name='specialite_clinic_name_unique'");
  if(!indexes.length)await pool.query("ALTER TABLE specialite ADD UNIQUE KEY specialite_clinic_name_unique(clinic_id,libelle_spec)");
}
