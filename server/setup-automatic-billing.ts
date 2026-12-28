import "dotenv/config";
import pool from "./database.js";
import { initializeAutomaticBilling } from "./automatic-billing-schema.js";
try{await initializeAutomaticBilling();console.log("Facturation automatique : migration appliquée.");}finally{await pool.end();}
