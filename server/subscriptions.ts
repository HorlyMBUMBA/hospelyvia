import { readFile } from "node:fs/promises";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import pool from "./database.js";
import { getPlanConfig } from "./subscription-plans.js";
import { addDays, planModules, subscriptionState, parseSubscriptionInput, type ClinicSubscription, type SubscriptionInput, subscriptionPlans } from "../shared/subscriptions.js";

export function subscriptionFromRow(row: RowDataPacket): ClinicSubscription {
  const input = parseSubscriptionInput({ plan: row.plan, startsOn: row.starts_on, endsOn: row.ends_on, status: row.status, modules: typeof row.modules === "string" ? JSON.parse(row.modules) : row.modules });
  if (!input) throw new Error("Abonnement invalide en base de données.");
  return { ...input, state: subscriptionState(input), updatedBy: row.updated_by ?? null, updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at) };
}
export const subscriptionSelect = "plan, DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on, DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on, status, modules, updated_by, updated_at";
export async function getSubscription(clinicId: number): Promise<ClinicSubscription | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT ${subscriptionSelect} FROM clinic_subscriptions WHERE clinic_id = ?`, [clinicId]);
  if (!rows.length) return null;
  const subscription = subscriptionFromRow(rows[0]);
  const config = await getPlanConfig(subscription.plan);
  return { ...subscription, modules: subscription.modules.filter(module => config.modules.includes(module)), priceUsd: config.priceUsd, billingPeriod: config.billingPeriod };
}
export async function writeSubscription(connection: PoolConnection, clinicId: number, input: SubscriptionInput, actor: string) {
  const values = [input.plan, input.startsOn, input.endsOn, input.status, JSON.stringify(input.modules), actor];
  await connection.execute(`INSERT INTO clinic_subscriptions (clinic_id, plan, starts_on, ends_on, status, modules, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE plan=VALUES(plan), starts_on=VALUES(starts_on), ends_on=VALUES(ends_on), status=VALUES(status), modules=VALUES(modules), updated_by=VALUES(updated_by), updated_at=CURRENT_TIMESTAMP`, [clinicId, ...values]);
  await connection.execute("INSERT INTO clinic_subscription_events (clinic_id, plan, starts_on, ends_on, status, modules, updated_by, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [clinicId, ...values, input.note?.trim() || null]);
}
export async function ensureTrial(connection: PoolConnection, clinicId: number, actor: string) {
  const [rows] = await connection.execute<RowDataPacket[]>("SELECT clinic_id FROM clinic_subscriptions WHERE clinic_id = ? FOR UPDATE", [clinicId]);
  if (rows.length) return;
  const startsOn = new Date().toISOString().slice(0, 10);
  const config = await getPlanConfig("trial", connection);
  await writeSubscription(connection, clinicId, { plan: "trial", startsOn, endsOn: addDays(startsOn, 29), status: "active", modules: config.modules, note: "Évaluation initiale de 30 jours" }, actor);
}
export async function initializeSubscriptions() {
  const schema = await readFile(new URL("./subscriptions-schema.sql", import.meta.url), "utf8");
  for (const statement of schema.split(";").filter(value => value.trim())) await pool.query(statement);
  for (const plan of subscriptionPlans) {
    await pool.execute("INSERT IGNORE INTO subscription_plans (id, modules, price_usd, billing_period) VALUES (?, ?, ?, 'subscription')", [plan.id, JSON.stringify(planModules(plan.id)), plan.id === 'trial' ? '0.00' : null]);
  }
  await pool.execute("UPDATE subscription_plans SET price_usd=0, billing_period='subscription' WHERE id='trial'");
  const [clinics] = await pool.query<RowDataPacket[]>("SELECT id FROM clinics WHERE status = 'active'");
  for (const clinic of clinics) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM clinics WHERE id = ? FOR UPDATE", [clinic.id]);
      await ensureTrial(connection, Number(clinic.id), "migration");
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
}
