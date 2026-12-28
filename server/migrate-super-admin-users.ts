import "dotenv/config";
import pool from "./database.js";
import { migrateSuperAdminToUsers } from "./super-admin.js";
try {
  await migrateSuperAdminToUsers();
  console.log("Migration terminée : super administrateur dans users, rôle super_admin.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Migration impossible.");
  process.exitCode = 1;
} finally { await pool.end(); }
