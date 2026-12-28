import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { parse } from "dotenv";
import pool from "./database.js";
import { getSuperAdmin, migrateSuperAdminToUsers, saveSuperAdmin } from "./super-admin.js";

try {
  const contents = await readFile(".env", "utf8");
  const values = parse(contents);
  const email = values.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const hash = values.SUPER_ADMIN_PASSWORD_HASH;
  await migrateSuperAdminToUsers();
  if (email || hash) {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        !hash || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) {
      throw new Error("Ancienne configuration invalide : fichier .env conservé.");
    }
    const existing = await getSuperAdmin();
    if (!existing) await saveSuperAdmin(email, hash);
    const admin = await getSuperAdmin();
    if (admin?.email !== email || admin.password_hash !== hash) {
      throw new Error("Un compte différent existe en base : aucune donnée écrasée, fichier .env conservé.");
    }
  }
  if (await readFile(".env", "utf8") !== contents) throw new Error("Le fichier .env a changé. Relancez la migration.");
  await writeFile(".env", contents.replace(/^\s*(?:export\s+)?SUPER_ADMIN_(?:EMAIL|PASSWORD_HASH)\s*=.*(?:\r?\n|$)/gm, ""), "utf8");
  console.log("Migration terminée. Identifiants conservés uniquement dans MySQL.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Migration impossible.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
