import "dotenv/config";
import pool from "./database.js";
import { initializeExamReferrals } from "./exam-referrals.js";
try { await initializeExamReferrals(); console.log("Orientations externes et tarifs par catégorie prêts. Examens existants conservés sur place."); }
catch (error) { console.error(error instanceof Error ? error.message : "Migration impossible."); process.exitCode = 1; }
finally { await pool.end(); }
