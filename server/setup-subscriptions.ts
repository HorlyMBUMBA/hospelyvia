import "dotenv/config";
import pool from "./database.js";
import { initializeSubscriptions } from "./subscriptions.js";
try { await initializeSubscriptions(); console.log("Abonnements prêts. Évaluation de 30 jours attribuée aux cliniques actives sans abonnement."); }
catch (error) { console.error(error instanceof Error ? error.message : "Migration impossible."); process.exitCode = 1; }
finally { await pool.end(); }
