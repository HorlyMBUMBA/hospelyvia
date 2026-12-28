import "dotenv/config";
import pool from "./database.js";
import { initializeClinicSettings } from "./clinic-settings-schema.js";
try {await initializeClinicSettings();console.log("Paramètres clinique : migration appliquée.");} finally {await pool.end();}
