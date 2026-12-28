import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import pool from "./database.js";
import { parsePlanConfigInput, type SubscriptionPlan, type SubscriptionPlanConfig } from "../shared/subscriptions.js";

export function planConfigFromRow(row: RowDataPacket): SubscriptionPlanConfig {
  const input = parsePlanConfigInput({ modules: typeof row.modules === "string" ? JSON.parse(row.modules) : row.modules, priceUsd: row.price_usd === null ? null : String(row.price_usd), billingPeriod: row.billing_period, version: Number(row.version) });
  if (!input) throw new Error("Configuration d’offre invalide.");
  return { ...input, id: row.id as SubscriptionPlan, updatedBy: row.updated_by, updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at) };
}
export async function getPlanConfigs(): Promise<SubscriptionPlanConfig[]> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT * FROM subscription_plans ORDER BY FIELD(id, 'trial','standard','professional')");
  return rows.map(planConfigFromRow);
}
export async function getPlanConfig(id: SubscriptionPlan, connection?: PoolConnection): Promise<SubscriptionPlanConfig> {
  const [rows] = await (connection ?? pool).execute<RowDataPacket[]>("SELECT * FROM subscription_plans WHERE id = ?", [id]);
  if (!rows.length) throw new Error("Offre introuvable. Exécutez npm run db:subscriptions.");
  return planConfigFromRow(rows[0]);
}
