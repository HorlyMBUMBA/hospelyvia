import type { RowDataPacket } from "mysql2";
import pool from "./database.js";

type SuperAdmin = RowDataPacket & { id: number; email: string; password_hash: string; session_version: number };

export async function getSuperAdmin() {
  const [rows] = await pool.execute<SuperAdmin[]>(
    "SELECT id, email, password_hash, session_version FROM users WHERE role = 'super_admin' AND clinic_id IS NULL AND account_status = 'active' LIMIT 1",
  );
  return rows[0] ?? null;
}

export async function saveSuperAdmin(email: string, hash: string) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<SuperAdmin[]>("SELECT id FROM users WHERE role = 'super_admin' FOR UPDATE");
    if (rows.length) {
      await connection.execute("UPDATE users SET email = ?, password_hash = ?, account_status = 'active', session_version = session_version + 1 WHERE id = ? AND role = 'super_admin'", [email, hash, rows[0].id]);
    } else {
      await connection.execute("INSERT INTO users (clinic_id, name, email, password_hash, role) VALUES (NULL, 'Super administrateur', ?, ?, 'super_admin')", [email, hash]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function migrateSuperAdminToUsers() {
  const [columns] = await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM users");
  const names = new Set(columns.map(column => column.Field));
  await pool.query("ALTER TABLE users MODIFY clinic_id BIGINT UNSIGNED NULL, MODIFY role ENUM('clinic_admin', 'clinic_user', 'super_admin') NOT NULL DEFAULT 'clinic_admin'");
  if (!names.has('session_version')) await pool.query("ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 1");
  if (!names.has('super_admin_slot')) await pool.query("ALTER TABLE users ADD COLUMN super_admin_slot TINYINT GENERATED ALWAYS AS (CASE WHEN role = 'super_admin' THEN 1 ELSE NULL END) STORED, ADD UNIQUE KEY users_super_admin_unique (super_admin_slot)");
  const [tables] = await pool.query<RowDataPacket[]>("SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'super_admins'");
  if (!tables.length) return;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [legacy] = await connection.query<SuperAdmin[]>("SELECT * FROM super_admins WHERE id = 1 FOR UPDATE");
    if (legacy.length) {
      const old = legacy[0];
      const [existing] = await connection.execute<SuperAdmin[]>("SELECT id, email, password_hash, role FROM users WHERE role = 'super_admin' OR email = ? FOR UPDATE", [old.email]);
      if (existing.length) {
        if (existing.length !== 1 || existing[0].role !== 'super_admin' || existing[0].email !== old.email || existing[0].password_hash !== old.password_hash) throw new Error("Conflit de compte : aucune identité existante ne sera remplacée.");
      } else {
        await connection.execute("INSERT INTO users (clinic_id, name, email, password_hash, role, session_version, created_at) VALUES (NULL, 'Super administrateur', ?, ?, 'super_admin', ?, ?)", [old.email, old.password_hash, old.session_version, old.created_at]);
      }
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  await pool.query("RENAME TABLE super_admins TO super_admins_legacy_backup");
}
