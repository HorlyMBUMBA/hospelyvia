import "dotenv/config";
import pool from "./database.js";
import { initializeCompanyBilling } from "./company-billing-schema.js";
try {
  await initializeCompanyBilling();
  console.log("Entreprises, affiliations, relevés mensuels et règlements groupés prêts. Aucune facture historique modifiée.");
} finally { await pool.end(); }
