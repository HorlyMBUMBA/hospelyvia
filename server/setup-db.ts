import {initializePublicContact} from './public-contact.js';
import {initializeRegistrations} from "./registrations.js";
import {databaseConfig} from './database-config.js';
import {selectConfiguredDatabase,schemaWithoutDatabaseSelection} from './database-bootstrap.js';
import {initializeConsultationReferrals} from './consulted-patients.js';
import {initializeClinicalDiagnoses} from './clinical-diagnoses-schema.js';
import {initializeLaboratoryReferences} from "./lab-reference-config.js";
import { initializeSupport } from "./support.js";
import "dotenv/config";
import { initializeMedicineStock } from "./medicine-stock-schema.js";
import { initializeCompanyBilling } from "./company-billing-schema.js";
import { initializeDoctorServiceAccess } from "./doctor-service-access.js";
import { initializeClinicUserRoles } from "./clinic-user-roles.js";
import { initializeAutomaticBilling } from "./automatic-billing-schema.js";
import { initializeClinicSettings } from "./clinic-settings-schema.js";
import { initializeExamReferrals } from "./exam-referrals.js";
import { initializeSubscriptions } from "./subscriptions.js";
import { migrateSuperAdminToUsers } from "./super-admin.js";
import pool from "./database.js";
import { readFile } from "node:fs/promises";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";

const schema = schemaWithoutDatabaseSelection(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
const databaseName = databaseConfig.database;
const connection = await mysql.createConnection({
  host:databaseConfig.host,port:databaseConfig.port,user:databaseConfig.user,password:databaseConfig.password,
  multipleStatements: true,
});

async function tableColumns(tableName: string): Promise<Set<string>> {
  const [columns] = await connection.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
    [databaseName, tableName],
  );
  return new Set(columns.map((column) => String(column.COLUMN_NAME)));
}

async function tableExists(tableName: string): Promise<boolean> {
  const [rows] = await connection.query<RowDataPacket[]>(
    "SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1",
    [databaseName, tableName],
  );
  return rows.length > 0;
}

function legacyAppointmentStatus(value: unknown): "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show" | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (normalized === "realise" || normalized === "completed") return "completed";
  if (normalized === "en attente" || normalized === "scheduled") return "scheduled";
  if (normalized === "confirme" || normalized === "confirmed") return "confirmed";
  if (normalized === "annule" || normalized === "cancelled") return "cancelled";
  if (normalized === "absent" || normalized === "no_show") return "no_show";
  return null;
}

async function migrateLegacyAppointments(): Promise<void> {
  if (!await tableExists("rendezvous_legacy_backup")) return;
  const sourceColumns = await tableColumns("rendezvous_legacy_backup");
  const requiredColumns = ["IDRDV", "DateRDV", "HeureRDV", "IdPat", "medecin", "motifRDV", "StatutRDV"];
  if (requiredColumns.some((column) => !sourceColumns.has(column))) {
    throw new Error("La table rendezvous_legacy_backup a une structure inattendue. Aucune donnée n’a été migrée.");
  }
  const hasRealizedDate = sourceColumns.has("DateRealisee");
  const clinicJoin = sourceColumns.has("clinic_id") ? " AND p.clinic_id = r.clinic_id" : "";
  const realizedDate = hasRealizedDate
    ? "DATE_FORMAT(r.DateRealisee, '%Y-%m-%dT%H:%i:%s')"
    : "NULL";
  const [rows] = await connection.query<RowDataPacket[]>(
    `SELECT r.IDRDV, DATE_FORMAT(r.DateRDV, '%Y-%m-%d') AS appointment_date,
            TIME_FORMAT(r.HeureRDV, '%H:%i:%s') AS appointment_time,
            r.IdPat, p.clinic_id, r.medecin, r.motifRDV, r.StatutRDV,
            ${realizedDate} AS realized_at,
            COUNT(DISTINCT m.idmed) AS doctor_match_count,
            MIN(m.idmed) AS matched_doctor_id
     FROM rendezvous_legacy_backup r
     LEFT JOIN patient p ON p.IdPat = r.IdPat${clinicJoin}
     LEFT JOIN medecin m
       ON TRIM(CONVERT(m.noms_med USING utf8mb4)) = TRIM(CONVERT(r.medecin USING utf8mb4))
       OR (
         TRIM(CONVERT(r.medecin USING utf8mb4)) REGEXP '^[0-9]+$'
         AND CAST(TRIM(r.medecin) AS UNSIGNED) = m.idmed
       )
     GROUP BY r.IDRDV, r.DateRDV, r.HeureRDV, r.IdPat, p.clinic_id,
              r.medecin, r.motifRDV, r.StatutRDV${hasRealizedDate ? ", r.DateRealisee" : ""}`,
  );
  const unresolved = {
    missingPatient: 0,
    missingOrAmbiguousDoctor: 0,
    unsupportedStatus: 0,
    missingRealizedDate: 0,
    idConflict: 0,
  };
  let migrated = 0;
  await connection.beginTransaction();
  try {
    for (const row of rows) {
      const status = legacyAppointmentStatus(row.StatutRDV);
      const realizedAt = row.realized_at === null ? null : String(row.realized_at);
      if (row.clinic_id === null) {
        unresolved.missingPatient += 1;
        continue;
      }
      if (Number(row.doctor_match_count) !== 1 || row.matched_doctor_id === null) {
        unresolved.missingOrAmbiguousDoctor += 1;
        continue;
      }
      if (!status) {
        unresolved.unsupportedStatus += 1;
        continue;
      }
      if (status === "completed" && !realizedAt) {
        unresolved.missingRealizedDate += 1;
        continue;
      }
      const [existing] = await connection.execute<RowDataPacket[]>(
        `SELECT clinic_id, DATE_FORMAT(DateRDV, '%Y-%m-%d') AS DateRDV,
                TIME_FORMAT(HeureRDV, '%H:%i:%s') AS HeureRDV,
                IdPat, idmed, motifRDV, StatutRDV,
                DATE_FORMAT(DateRealisee, '%Y-%m-%dT%H:%i:%s') AS DateRealisee
         FROM rendezvous WHERE IDRDV = ? LIMIT 1`,
        [row.IDRDV],
      );
      if (existing.length) {
        const current = existing[0];
        const sameRecord = Number(current.clinic_id) === Number(row.clinic_id)
          && String(current.DateRDV).slice(0, 10) === String(row.appointment_date)
          && String(current.HeureRDV).slice(0, 8) === String(row.appointment_time)
          && Number(current.IdPat) === Number(row.IdPat)
          && Number(current.idmed) === Number(row.matched_doctor_id)
          && String(current.motifRDV) === String(row.motifRDV)
          && String(current.StatutRDV) === status
          && (current.DateRealisee === null ? null : String(current.DateRealisee)) === (status === "completed" ? realizedAt : null);
        if (sameRecord) continue;
        unresolved.idConflict += 1;
        continue;
      }
      await connection.execute(
        `INSERT INTO rendezvous
         (IDRDV, clinic_id, DateRDV, HeureRDV, IdPat, idmed, motifRDV, StatutRDV, DateRealisee)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.IDRDV,
          row.clinic_id,
          row.appointment_date,
          row.appointment_time,
          row.IdPat,
          row.matched_doctor_id,
          row.motifRDV,
          status,
          status === "completed" ? realizedAt : null,
        ],
      );
      migrated += 1;
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
  const retained = Object.values(unresolved).reduce((total, count) => total + count, 0);
  console.log(
    `Rendez-vous legacy : ${migrated} migré(s), ${retained} conservé(s) dans rendezvous_legacy_backup ` +
    `(patient absent ${unresolved.missingPatient}, médecin absent/ambigu ${unresolved.missingOrAmbiguousDoctor}, ` +
    `statut non reconnu ${unresolved.unsupportedStatus}, date de réalisation absente ${unresolved.missingRealizedDate}, ` +
    `conflit d’identifiant ${unresolved.idConflict}).`,
  );
}

try {
  await selectConfiguredDatabase(connection,databaseName,process.env.NODE_ENV==="production");
  const appointmentColumns = await tableColumns("rendezvous");
  if (appointmentColumns.size > 0 && !appointmentColumns.has("idmed")) {
    if (await tableExists("rendezvous_legacy_backup")) {
      throw new Error("La table rendezvous et rendezvous_legacy_backup sont toutes deux présentes avec l’ancien modèle. Vérifiez la migration avant de continuer.");
    }
    const escapedDatabaseName = databaseName.replace(/`/g, "``");
    await connection.query(
      `RENAME TABLE \`${escapedDatabaseName}\`.\`rendezvous\` TO \`${escapedDatabaseName}\`.\`rendezvous_legacy_backup\``,
    );
    console.log("Ancienne table rendezvous sauvegardée avant harmonisation.");
  }

  const entityColumns = await tableColumns("entite");
  const patientColumns = await tableColumns("patient");
  const hasLegacyData = entityColumns.size > 0 && patientColumns.size > 0
    && !entityColumns.has("clinic_id") && !patientColumns.has("clinic_id");

  if (hasLegacyData) {
    if (await tableExists("entite_legacy_backup") || await tableExists("patient_legacy_backup")) {
      throw new Error("Les tables de sauvegarde legacy existent déjà. Vérifiez la migration avant de la relancer.");
    }
    const [clinics] = await connection.query<RowDataPacket[]>("SELECT id FROM eclinic_db.clinics ORDER BY id");
    const requestedClinicId = process.env.LEGACY_DATA_CLINIC_ID
      ? Number(process.env.LEGACY_DATA_CLINIC_ID)
      : clinics.length === 1 ? Number(clinics[0].id) : Number.NaN;
    if (
      !Number.isSafeInteger(requestedClinicId) ||
      !clinics.some((clinic) => Number(clinic.id) === requestedClinicId)
    ) {
      throw new Error("Définissez LEGACY_DATA_CLINIC_ID avec l’établissement propriétaire des anciens patients avant la migration.");
    }
    await connection.query(
      `RENAME TABLE \`${databaseName.replace(/`/g, "``")}\`.\`patient\` TO \`${databaseName.replace(/`/g, "``")}\`.\`patient_legacy_backup\`,
                   \`${databaseName.replace(/`/g, "``")}\`.\`entite\` TO \`${databaseName.replace(/`/g, "``")}\`.\`entite_legacy_backup\``,
    );
    console.log(`Anciennes tables patient/entite sauvegardées et rattachées à la clinique ${requestedClinicId}.`);
  }

  for (const tableName of ["chambre", "hospitalisation", "preleverecept", "pelevement", "traitement"]) {
    const columns = await tableColumns(tableName);
    if (columns.size > 0 && !columns.has("clinic_id")) {
      const backupName = `${tableName}_legacy_backup`;
      if (await tableExists(backupName)) {
        throw new Error(`Les tables ${tableName} et ${backupName} sont toutes deux présentes. Vérifiez la migration legacy avant de continuer.`);
      }
      await connection.query(
        `RENAME TABLE \`${databaseName.replace(/`/g, "``")}\`.\`${tableName}\` TO \`${databaseName.replace(/`/g, "``")}\`.\`${backupName}\``,
      );
      console.log(`Ancienne table ${tableName} sauvegardée avant harmonisation.`);
    }
  }

  await connection.query(schema);
  const rendezvousColumnsAfterSchema = await tableColumns("rendezvous");
  if (!rendezvousColumnsAfterSchema.has("RescheduledFromID")) await connection.query("ALTER TABLE rendezvous ADD COLUMN RescheduledFromID BIGINT UNSIGNED NULL AFTER StatutRDV");
  if (await tableExists("tcommande")) {
    const orderColumns = await tableColumns("tcommande");
    if (!orderColumns.has("IdAdm")) await connection.query("ALTER TABLE tcommande ADD COLUMN IdAdm BIGINT UNSIGNED NULL AFTER IDCons");
    if (orderColumns.has("IdPatient")) {
      const [legacyOrderForeignKeys] = await connection.query<RowDataPacket[]>(
        "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME='tcommande' AND COLUMN_NAME='IdPatient' AND REFERENCED_TABLE_NAME='patient_legacy_backup' GROUP BY CONSTRAINT_NAME",
        [databaseName],
      );
      for (const row of legacyOrderForeignKeys) {
        const name = String(row.CONSTRAINT_NAME).replace(/`/g, "``");
        await connection.query(`ALTER TABLE tcommande DROP FOREIGN KEY \`${name}\``);
      }
      const [patientOrderForeignKeys] = await connection.query<RowDataPacket[]>(
        "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME='tcommande' AND COLUMN_NAME='IdPatient' AND REFERENCED_TABLE_NAME='patient' LIMIT 1",
        [databaseName],
      );
      if (!patientOrderForeignKeys.length) {
        const [orphanOrders] = await connection.query<RowDataPacket[]>(
          "SELECT COUNT(*) AS count FROM tcommande tc LEFT JOIN patient p ON p.IdPat=tc.IdPatient WHERE tc.IdPatient IS NOT NULL AND p.IdPat IS NULL",
        );
        const [columnTypes] = await connection.query<RowDataPacket[]>(
          "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND ((TABLE_NAME='tcommande' AND COLUMN_NAME='IdPatient') OR (TABLE_NAME='patient' AND COLUMN_NAME='IdPat'))",
          [databaseName],
        );
        const orderPatientType = columnTypes.find((column) => column.TABLE_NAME === "tcommande")?.COLUMN_TYPE;
        const currentPatientType = columnTypes.find((column) => column.TABLE_NAME === "patient")?.COLUMN_TYPE;
        const [tableEngines] = await connection.query<RowDataPacket[]>(
          "SELECT TABLE_NAME, ENGINE FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME IN ('tcommande','patient')",
          [databaseName],
        );
        const ordersEngine = tableEngines.find((table) => table.TABLE_NAME === "tcommande")?.ENGINE;
        const patientsEngine = tableEngines.find((table) => table.TABLE_NAME === "patient")?.ENGINE;
        if (Number(orphanOrders[0]?.count) > 0) {
          console.warn(`${Number(orphanOrders[0].count)} ancienne(s) commande(s) n’ont pas de patient dans la table active; elles restent conservées sans clé étrangère IdPatient.`);
        } else if (orderPatientType && currentPatientType && String(orderPatientType).toLowerCase() === String(currentPatientType).toLowerCase() && ordersEngine === "InnoDB" && patientsEngine === "InnoDB") {
          try {
            await connection.query("ALTER TABLE tcommande ADD CONSTRAINT tcommande_patient_foreign FOREIGN KEY (IdPatient) REFERENCES patient (IdPat) ON UPDATE CASCADE");
          } catch (error) {
            console.warn("La clé étrangère tcommande.IdPatient n’a pas été ajoutée (structure legacy incompatible); les nouvelles commandes hospitalières restent liées via IdAdm et clinic_id.", error);
          }
        } else {
          console.warn(`Clé étrangère tcommande.IdPatient ignorée: types ${String(orderPatientType ?? "absent")} / ${String(currentPatientType ?? "absent")}, moteurs ${String(ordersEngine ?? "absent")} / ${String(patientsEngine ?? "absent")}. Le lien hospitalier fiable utilise IdAdm et clinic_id.`);
        }
      }
    }
  }
  if (await tableExists("tligne_commande")) {
    const prescriptionLineColumns = await tableColumns("tligne_commande");
    if (prescriptionLineColumns.has("NonLivre")) await connection.query("ALTER TABLE tligne_commande MODIFY NonLivre VARCHAR(255) NULL");
    if (prescriptionLineColumns.has("subtitution")) await connection.query("ALTER TABLE tligne_commande MODIFY subtitution VARCHAR(255) NULL");
  }
  let consultationColumns = await tableColumns("consultation");
  const consultationMetadataColumns: [string, string][] = [
    ["clinic_id", "ALTER TABLE consultation ADD COLUMN clinic_id BIGINT UNSIGNED NULL AFTER IDCons"],
    ["IDRDV", "ALTER TABLE consultation ADD COLUMN IDRDV BIGINT UNSIGNED NULL AFTER clinic_id"],
    ["created_by_user_id", "ALTER TABLE consultation ADD COLUMN created_by_user_id BIGINT UNSIGNED NULL"],
    ["author_name", "ALTER TABLE consultation ADD COLUMN author_name VARCHAR(140) NULL"],
    ["created_at", "ALTER TABLE consultation ADD COLUMN created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP"],
  ];
  for (const [columnName, statement] of consultationMetadataColumns) {
    if (!consultationColumns.has(columnName)) await connection.query(statement);
  }
  consultationColumns = await tableColumns("consultation");
  const requiredConsultationColumns = [
    "IDCons", "clinic_id", "IDRDV", "idmed", "IdPat", "dateCons", "HeureCons",
    "plainte", "examenClinique", "Diagnostic", "trait_soins", "hma", "CA",
    "created_by_user_id", "author_name", "created_at",
  ];
  if (requiredConsultationColumns.some((column) => !consultationColumns.has(column))) {
    throw new Error("La table consultation a une structure inattendue. Aucune consultation n’a été modifiée.");
  }
  await connection.query(
    `UPDATE consultation c
     INNER JOIN patient p ON p.IdPat = c.IdPat
     SET c.clinic_id = p.clinic_id
     WHERE c.clinic_id IS NULL`,
  );
  const [unassignedConsultations] = await connection.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS count
     FROM consultation c
     LEFT JOIN clinics cl ON cl.id = c.clinic_id
     LEFT JOIN patient p ON p.clinic_id = c.clinic_id AND p.IdPat = c.IdPat
     WHERE c.clinic_id IS NULL OR cl.id IS NULL OR p.IdPat IS NULL`,
  );
  if (Number(unassignedConsultations[0]?.count) > 0) {
    throw new Error(
      `${Number(unassignedConsultations[0]?.count)} consultation(s) ne correspondent pas à un patient et un établissement actifs. Les relations ont été conservées sans ajouter de contrainte.`,
    );
  }
  const [legacyConsultationForeignKeys] = await connection.query<RowDataPacket[]>(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation'
       AND REFERENCED_TABLE_NAME IN ('patient_legacy_backup', 'agent')
     GROUP BY CONSTRAINT_NAME`,
  );
  for (const row of legacyConsultationForeignKeys) {
    const constraintName = String(row.CONSTRAINT_NAME).replace(/`/g, "``");
    await connection.query(`ALTER TABLE consultation DROP FOREIGN KEY \`${constraintName}\``);
  }
  const [consultationRelationColumns] = await connection.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND COLUMN_NAME IN ('IdPat', 'clinic_id')",
  );
  const consultationRelationColumnMap = new Map(
    consultationRelationColumns.map((column) => [String(column.COLUMN_NAME), column]),
  );
  const patientIdColumn = consultationRelationColumnMap.get("IdPat");
  if (
    patientIdColumn
    && (String(patientIdColumn.COLUMN_TYPE).toLowerCase() !== "bigint(20) unsigned" || patientIdColumn.IS_NULLABLE === "YES")
  ) {
    await connection.query("ALTER TABLE consultation MODIFY COLUMN IdPat BIGINT UNSIGNED NOT NULL");
  }
  const clinicIdColumn = consultationRelationColumnMap.get("clinic_id");
  if (clinicIdColumn && clinicIdColumn.IS_NULLABLE === "YES") {
    const [clinicForeignKey] = await connection.query<RowDataPacket[]>(
      "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND CONSTRAINT_NAME = 'consultation_model_clinic_foreign' LIMIT 1",
    );
    if (clinicForeignKey.length) {
      await connection.query("ALTER TABLE consultation DROP FOREIGN KEY consultation_model_clinic_foreign");
    }
    await connection.query("ALTER TABLE consultation MODIFY COLUMN clinic_id BIGINT UNSIGNED NOT NULL");
  }
  await connection.query(
    `UPDATE consultation c
     LEFT JOIN medecin m ON m.idmed = c.idmed
     SET c.author_name = COALESCE(CONVERT(m.noms_med USING utf8mb4), CONCAT('Médecin #', c.idmed))
     WHERE c.author_name IS NULL OR c.author_name = ''`,
  );
  for (const columnName of ["plainte", "examenClinique", "Diagnostic", "trait_soins", "hma", "CA"]) {
    await connection.query(
      `UPDATE consultation SET \`${columnName}\` = '' WHERE \`${columnName}\` IS NULL`,
    );
  }
  await connection.query("UPDATE consultation SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL");
  const [invalidConsultations] = await connection.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS count FROM consultation WHERE IDCons < 0 OR idmed IS NULL",
  );
  if (Number(invalidConsultations[0]?.count) > 0) {
    throw new Error(
      `${Number(invalidConsultations[0]?.count)} consultation(s) ont un identifiant ou médecin invalide; les enregistrements ont été conservés.`,
    );
  }
  await connection.query(
    `ALTER TABLE consultation
     CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
     MODIFY COLUMN idmed BIGINT NOT NULL,
     MODIFY COLUMN plainte MEDIUMTEXT NOT NULL,
     MODIFY COLUMN examenClinique MEDIUMTEXT NOT NULL,
     MODIFY COLUMN Diagnostic MEDIUMTEXT NOT NULL,
     MODIFY COLUMN trait_soins MEDIUMTEXT NOT NULL,
     MODIFY COLUMN hma MEDIUMTEXT NOT NULL,
     MODIFY COLUMN CA MEDIUMTEXT NOT NULL,
     MODIFY COLUMN author_name VARCHAR(140) NOT NULL,
     MODIFY COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`,
  );
  await connection.query(
    `UPDATE consultation c
     INNER JOIN (
       SELECT clinic_id, IdPat, idmed, dateCons, HeureCons, MIN(IDCons) AS IDCons
       FROM consultation
       WHERE clinic_id IS NOT NULL AND IDRDV IS NULL
       GROUP BY clinic_id, IdPat, idmed, dateCons, HeureCons
       HAVING COUNT(*) = 1
     ) unique_consultation ON unique_consultation.IDCons = c.IDCons
     INNER JOIN (
       SELECT clinic_id, IdPat, idmed, DateRDV, HeureRDV, MIN(IDRDV) AS IDRDV
       FROM rendezvous
       GROUP BY clinic_id, IdPat, idmed, DateRDV, HeureRDV
       HAVING COUNT(*) = 1
     ) unique_appointment
       ON unique_appointment.clinic_id = c.clinic_id
       AND unique_appointment.IdPat = c.IdPat
       AND unique_appointment.idmed = c.idmed
       AND unique_appointment.DateRDV = c.dateCons
       AND unique_appointment.HeureRDV = c.HeureCons
     SET c.IDRDV = unique_appointment.IDRDV`,
  );
  const [consultationIndexes] = await connection.query<RowDataPacket[]>(
    "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND INDEX_NAME = 'consultation_appointment_unique' LIMIT 1",
  );
  if (!consultationIndexes.length) {
    await connection.query("ALTER TABLE consultation ADD UNIQUE KEY consultation_appointment_unique (clinic_id, IDRDV)");
  }
  const [consultationHistoryIndexes] = await connection.query<RowDataPacket[]>(
    "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND INDEX_NAME = 'consultation_patient_date_index' LIMIT 1",
  );
  if (!consultationHistoryIndexes.length) {
    await connection.query("ALTER TABLE consultation ADD KEY consultation_patient_date_index (clinic_id, IdPat, dateCons, HeureCons)");
  }
  const consultationForeignKeys: [string, string][] = [
    ["consultation_model_clinic_foreign", "FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE"],
    ["consultation_model_patient_foreign", "FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat) ON DELETE RESTRICT"],
    ["consultation_model_appointment_foreign", "FOREIGN KEY (clinic_id, IDRDV) REFERENCES rendezvous (clinic_id, IDRDV) ON DELETE RESTRICT"],
    ["consultation_model_author_foreign", "FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL"],
  ];
  for (const [constraintName, definition] of consultationForeignKeys) {
    const [existingConstraint] = await connection.query<RowDataPacket[]>(
      "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND CONSTRAINT_NAME = ? LIMIT 1",
      [constraintName],
    );
    if (!existingConstraint.length) {
      await connection.query(`ALTER TABLE consultation ADD CONSTRAINT ${constraintName} ${definition}`);
    }
  }
  const [orphanDoctors] = await connection.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS count FROM consultation c
     LEFT JOIN medecin m ON m.idmed = c.idmed
     WHERE m.idmed IS NULL`,
  );
  if (Number(orphanDoctors[0]?.count) === 0) {
    const [doctorConstraint] = await connection.query<RowDataPacket[]>(
      "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'consultation' AND CONSTRAINT_NAME = 'consultation_model_doctor_foreign' LIMIT 1",
    );
    if (!doctorConstraint.length) {
      await connection.query(
        "ALTER TABLE consultation ADD CONSTRAINT consultation_model_doctor_foreign FOREIGN KEY (idmed) REFERENCES medecin (idmed) ON UPDATE CASCADE",
      );
    }
  } else {
    console.warn(`${Number(orphanDoctors[0]?.count)} consultation(s) historique(s) référencent un médecin absent; les références sont conservées sans contrainte médecin.`);
  }
  await connection.query(
    `CREATE TABLE IF NOT EXISTS app_migrations (
      migration_key VARCHAR(120) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`,
  );
  if (await tableExists("consultations")) {
    const legacyConsultationColumns = await tableColumns("consultations");
    const requiredLegacyConsultationColumns = [
      "id", "clinic_id", "appointment_id", "patient_id", "doctor_id",
      "created_by_user_id", "author_name", "observations", "diagnosis", "plan",
      "consulted_at", "created_at",
    ];
    if (requiredLegacyConsultationColumns.some((column) => !legacyConsultationColumns.has(column))) {
      throw new Error("La table consultations legacy a une structure inattendue. Aucune consultation n’a été migrée.");
    }
    const [migrationResult] = await connection.execute<ResultSetHeader>(
      `INSERT IGNORE INTO consultation
       (IDCons, clinic_id, IDRDV, idmed, IdPat, dateCons, HeureCons,
        plainte, examenClinique, Diagnostic, trait_soins, hma, CA,
        created_by_user_id, author_name, created_at)
       SELECT c.id, c.clinic_id,
              CASE WHEN r.IDRDV IS NULL THEN NULL ELSE c.appointment_id END,
              c.doctor_id, c.patient_id, DATE(c.consulted_at), TIME(c.consulted_at),
              COALESCE(r.motifRDV, ''), c.observations, c.diagnosis, c.plan, '', '',
              c.created_by_user_id, c.author_name, c.created_at
       FROM consultations c
       LEFT JOIN rendezvous r
         ON r.clinic_id = c.clinic_id AND r.IDRDV = c.appointment_id`,
    );
    if (migrationResult.affectedRows > 0) {
      console.log(`${migrationResult.affectedRows} consultation(s) historique(s) migrée(s) vers consultation.`);
    }
  }
  const existingColumns = await tableColumns("clinics");
  const migrations: [string, string][] = [
    ["national_id", "ALTER TABLE clinics ADD COLUMN national_id VARCHAR(80) NULL"],
    ["rccm", "ALTER TABLE clinics ADD COLUMN rccm VARCHAR(80) NULL"],
    ["tax_number", "ALTER TABLE clinics ADD COLUMN tax_number VARCHAR(80) NULL"],
    ["phone", "ALTER TABLE clinics ADD COLUMN phone VARCHAR(40) NULL"],
    ["address", "ALTER TABLE clinics ADD COLUMN address VARCHAR(255) NULL"],
    ["logo_data", "ALTER TABLE clinics ADD COLUMN logo_data MEDIUMTEXT NULL"],
    ["reviewed_at", "ALTER TABLE clinics ADD COLUMN reviewed_at TIMESTAMP NULL DEFAULT NULL"],
    ["reviewed_by", "ALTER TABLE clinics ADD COLUMN reviewed_by VARCHAR(254) NULL"],
  ];
  for (const [columnName, statement] of migrations) {
    if (!existingColumns.has(columnName)) await connection.query(statement);
  }
  const existingUserColumns = await tableColumns("users");
  if (!existingUserColumns.has("account_status")) {
    await connection.query(
      "ALTER TABLE users ADD COLUMN account_status ENUM('active', 'invited', 'disabled') NOT NULL DEFAULT 'active' AFTER role",
    );
  }
  if (!existingUserColumns.has("permissions")) {
    await connection.query("ALTER TABLE users ADD COLUMN permissions JSON NULL AFTER account_status");
  }
  await connection.query("ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL");
  await connection.query(
    "ALTER TABLE users MODIFY role ENUM('clinic_admin', 'clinic_user', 'super_admin') NOT NULL DEFAULT 'clinic_admin'",
  );
  if (!existingUserColumns.has("doctor_id")) {
    await connection.query("ALTER TABLE users ADD COLUMN doctor_id BIGINT NULL AFTER permissions");
  }
  const [doctorIndexes] = await connection.query<RowDataPacket[]>(
    "SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'users_clinic_doctor_unique' LIMIT 1",
  );
  if (!doctorIndexes.length) {
    await connection.query("ALTER TABLE users ADD UNIQUE KEY users_clinic_doctor_unique (clinic_id, doctor_id)");
  }
  const [doctorConstraints] = await connection.query<RowDataPacket[]>(
    "SELECT CONSTRAINT_NAME, DELETE_RULE FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND CONSTRAINT_NAME = 'users_doctor_foreign' LIMIT 1",
  );
  const [doctorReferences] = await connection.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS count FROM users u
     LEFT JOIN medecin m ON m.idmed = u.doctor_id
     WHERE u.doctor_id IS NOT NULL AND m.idmed IS NULL`,
  );
  if (Number(doctorReferences[0]?.count) > 0) {
    throw new Error(
      `${Number(doctorReferences[0]?.count)} compte(s) référencent un médecin absent; la contrainte de suppression n’a pas été modifiée.`,
    );
  }
  if (doctorConstraints.length && doctorConstraints[0].DELETE_RULE !== "RESTRICT") {
    await connection.query("ALTER TABLE users DROP FOREIGN KEY users_doctor_foreign");
  }
  if (!doctorConstraints.length || doctorConstraints[0].DELETE_RULE !== "RESTRICT") {
    await connection.query(
      "ALTER TABLE users ADD CONSTRAINT users_doctor_foreign FOREIGN KEY (doctor_id) REFERENCES medecin (idmed) ON DELETE RESTRICT ON UPDATE CASCADE",
    );
  }
  const [currentPatientColumns] = await connection.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'patient'",
  );
  if (!currentPatientColumns.some((column) => column.COLUMN_NAME === "fingerprint_consent_at")) {
    await connection.query(
      "ALTER TABLE patient ADD COLUMN fingerprint_consent_at TIMESTAMP NULL DEFAULT NULL AFTER fingerprint_consent",
    );
  }
  await connection.query(
    "ALTER TABLE clinics MODIFY status ENUM('pending', 'active', 'suspended') NOT NULL DEFAULT 'pending'",
  );
  await connection.query(
    "INSERT IGNORE INTO entite (clinic_id, nom_entite) SELECT id, 'Privé' FROM clinics",
  );
  if (await tableExists("patient_legacy_backup") && await tableExists("entite_legacy_backup")) {
    const [migrationRows] = await connection.execute<RowDataPacket[]>(
      "SELECT migration_key FROM app_migrations WHERE migration_key = 'legacy-patients-to-clinic-v1' LIMIT 1",
    );
    if (migrationRows.length) {
      console.log("Les dossiers legacy ont déjà été migrés.");
    } else {
    const [clinics] = await connection.query<RowDataPacket[]>("SELECT id FROM eclinic_db.clinics ORDER BY id");
    const requestedClinicId = process.env.LEGACY_DATA_CLINIC_ID
      ? Number(process.env.LEGACY_DATA_CLINIC_ID)
      : clinics.length === 1 ? Number(clinics[0].id) : Number.NaN;
    if (!clinics.some((clinic) => Number(clinic.id) === requestedClinicId)) {
      throw new Error("La clinique de migration legacy n’existe plus.");
    }
    await connection.beginTransaction();
    try {
    const [legacyCounts] = await connection.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS patient_count,
              SUM(e.code_entite IS NOT NULL) AS linked_patient_count
       FROM patient_legacy_backup p
       LEFT JOIN entite_legacy_backup e ON e.code_entite = p.code_entite`,
    );
    if (Number(legacyCounts[0]?.patient_count) !== Number(legacyCounts[0]?.linked_patient_count)) {
      throw new Error("Certains patients legacy référencent une entité manquante. Migration interrompue sans supprimer la sauvegarde.");
    }
    await connection.execute(
      `INSERT INTO entite (code_entite, clinic_id, nom_entite)
       SELECT code_entite, ?, nom_entite FROM entite_legacy_backup
       ON DUPLICATE KEY UPDATE nom_entite = VALUES(nom_entite)`,
      [requestedClinicId],
    );
    await connection.execute(
      `INSERT IGNORE INTO entite (clinic_id, nom_entite)
       SELECT ?, 'Privé' WHERE NOT EXISTS (
         SELECT 1 FROM entite WHERE clinic_id = ? AND nom_entite = 'Privé'
       )`,
      [requestedClinicId, requestedClinicId],
    );
    await connection.execute(
      `INSERT INTO patient
       (IdPat, clinic_id, NomPat, SexePat, DateNaisPat, AdressePat, TelephonePat,
        categorie, Lieunais, code_entite, Profession, etatCivil, antecedent, idParent)
       SELECT p.IdPat, ?, p.NomPat,
              CASE UPPER(p.SexePat)
                WHEN 'F' THEN 'Femme' WHEN 'FEMME' THEN 'Femme'
                WHEN 'M' THEN 'Homme' WHEN 'H' THEN 'Homme' WHEN 'HOMME' THEN 'Homme'
                WHEN 'AUTRE' THEN 'Autre' ELSE 'Non renseigné'
              END,
              p.DateNaisPat, p.AdressePat, p.TelephonePat, p.categorie,
              p.Lieunais, p.code_entite, p.Profession, p.etatCivil, p.antecedent, NULL
       FROM patient_legacy_backup p
       INNER JOIN entite e ON e.code_entite = p.code_entite AND e.clinic_id = ?`,
      [requestedClinicId, requestedClinicId],
    );
    await connection.execute(
      `UPDATE patient target
       INNER JOIN patient_legacy_backup legacy ON legacy.IdPat = target.IdPat
       SET target.idParent = legacy.idParent
       WHERE target.clinic_id = ? AND legacy.idParent IS NOT NULL`,
      [requestedClinicId],
    );
    await connection.execute(
      `INSERT IGNORE INTO patient_relations (clinic_id, patient_id, related_patient_id, relation_type)
       SELECT ?, p.idParent, p.IdPat, 'child'
       FROM patient_legacy_backup p
       INNER JOIN patient parent ON parent.IdPat = p.idParent AND parent.clinic_id = ?
       WHERE p.idParent IS NOT NULL`,
      [requestedClinicId, requestedClinicId],
    );
    await connection.execute(
      `INSERT IGNORE INTO patient_relations (clinic_id, patient_id, related_patient_id, relation_type)
       SELECT ?, p.IdPat, p.idParent, 'parent'
       FROM patient_legacy_backup p
       INNER JOIN patient parent ON parent.IdPat = p.idParent AND parent.clinic_id = ?
       WHERE p.idParent IS NOT NULL`,
      [requestedClinicId, requestedClinicId],
    );
    await connection.execute(
      "INSERT INTO app_migrations (migration_key) VALUES ('legacy-patients-to-clinic-v1')",
    );
    await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
    }
  }
  if (await tableExists("preleverecept_legacy_backup")) {
    const [migrationRows] = await connection.execute<RowDataPacket[]>("SELECT migration_key FROM app_migrations WHERE migration_key='legacy-vitals-to-clinic-v1' LIMIT 1");
    if (!migrationRows.length) {
      const columns = await tableColumns("preleverecept_legacy_backup");
      const required = ["IdPrel", "IdPat", "DatePrel", "HeurePrel", "Temperature", "poids", "taille", "pt", "ta_systolique", "ta_diastolique", "pouls"];
      if (required.some((column) => !columns.has(column))) throw new Error("La table preleverecept legacy a une structure inattendue; les prélèvements sont conservés dans la sauvegarde.");
      const [clinics] = await connection.query<RowDataPacket[]>("SELECT id FROM clinics ORDER BY id");
      const clinicId = process.env.LEGACY_DATA_CLINIC_ID ? Number(process.env.LEGACY_DATA_CLINIC_ID) : clinics.length === 1 ? Number(clinics[0].id) : Number.NaN;
      if (!clinics.some((clinic) => Number(clinic.id) === clinicId)) throw new Error("Définissez LEGACY_DATA_CLINIC_ID pour rattacher les prélèvements legacy à la bonne clinique.");
      await connection.execute(
        `INSERT IGNORE INTO preleverecept (IdPrel, clinic_id, IdPat, DatePrel, HeurePrel, Temperature, poids, taille, pt, ta_systolique, ta_diastolique, pouls)
         SELECT old.IdPrel, ?, old.IdPat, old.DatePrel, old.HeurePrel, old.Temperature, old.poids, old.taille, old.pt, old.ta_systolique, old.ta_diastolique, old.pouls
         FROM preleverecept_legacy_backup old INNER JOIN patient p ON p.clinic_id=? AND p.IdPat=old.IdPat`,
        [clinicId, clinicId],
      );
      await connection.execute("INSERT INTO app_migrations (migration_key) VALUES ('legacy-vitals-to-clinic-v1')");
      console.log("Les prélèvements legacy ont été migrés; la table d’origine reste sauvegardée.");
    }
  }
  if (await tableExists("chambre_legacy_backup") || await tableExists("hospitalisation_legacy_backup")) {
    const [clinics] = await connection.query<RowDataPacket[]>("SELECT id FROM clinics ORDER BY id");
    const legacyClinicId = process.env.LEGACY_DATA_CLINIC_ID
      ? Number(process.env.LEGACY_DATA_CLINIC_ID)
      : clinics.length === 1 ? Number(clinics[0].id) : Number.NaN;
    if (!Number.isSafeInteger(legacyClinicId) || !clinics.some((clinic) => Number(clinic.id) === legacyClinicId)) {
      throw new Error("Définissez LEGACY_DATA_CLINIC_ID pour rattacher les chambres et hospitalisations legacy à la bonne clinique.");
    }
    await connection.beginTransaction();
    try {
      if (await tableExists("chambre_legacy_backup")) {
        const roomColumns = await tableColumns("chambre_legacy_backup");
        if (["IdCh", "NomCh", "CapaciteCh"].some((column) => !roomColumns.has(column))) {
          throw new Error("La table chambre_legacy_backup a une structure inattendue. Les chambres sauvegardées n’ont pas été modifiées.");
        }
        await connection.execute(
          `INSERT IGNORE INTO chambre (IdCh, clinic_id, NomCh, CapaciteCh, EtatCh)
           SELECT IdCh, ?, NomCh, GREATEST(COALESCE(CapaciteCh, 1), 1), 0
           FROM chambre_legacy_backup WHERE NomCh IS NOT NULL`,
          [legacyClinicId],
        );
      }
      let importedStays = 0;
      if (await tableExists("hospitalisation_legacy_backup")) {
        const stayColumns = await tableColumns("hospitalisation_legacy_backup");
        const requiredColumns = ["IdAdm", "IdPat", "idmed", "IdCh", "DateAdm", "HeureAdm", "TypeAdm", "MotifAdm", "NomAccompagnant", "LienParental", "DateSortie", "HeureSortie", "MotifSortie", "Observation"];
        if (requiredColumns.some((column) => !stayColumns.has(column))) {
          throw new Error("La table hospitalisation_legacy_backup a une structure inattendue. Les séjours sauvegardés n’ont pas été modifiés.");
        }
        const [result] = await connection.execute<ResultSetHeader>(
          `INSERT IGNORE INTO hospitalisation
           (IdAdm, clinic_id, IdPat, idmed, IdCh, DateAdm, HeureAdm, TypeAdm, MotifAdm,
            NomAccompagnant, LienParental, DateSortie, HeureSortie, MotifSortie, Observation)
           SELECT h.IdAdm, ?, h.IdPat, h.idmed, h.IdCh, h.DateAdm, h.HeureAdm, h.TypeAdm, h.MotifAdm,
                  h.NomAccompagnant, h.LienParental, h.DateSortie, h.HeureSortie, h.MotifSortie, h.Observation
           FROM hospitalisation_legacy_backup h
           INNER JOIN patient p ON p.clinic_id = ? AND p.IdPat = h.IdPat
           INNER JOIN chambre c ON c.clinic_id = ? AND c.IdCh = h.IdCh
           INNER JOIN medecin m ON m.idmed = h.idmed`,
          [legacyClinicId, legacyClinicId, legacyClinicId],
        );
        importedStays = result.affectedRows;
      }
      await connection.execute(
        `UPDATE chambre c
         SET c.EtatCh = (
           SELECT COUNT(*) FROM hospitalisation h
           WHERE h.clinic_id = c.clinic_id AND h.IdCh = c.IdCh AND h.DateSortie IS NULL
         )
         WHERE c.clinic_id = ?`,
        [legacyClinicId],
      );
      await connection.commit();
      console.log(`Hospitalisations legacy : ${importedStays} séjour(s) rattaché(s) à la clinique ${legacyClinicId}; les tables sauvegardées sont conservées.`);
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }

  for (const [tableName, migrationKey, requiredColumns] of [
    ["pelevement_legacy_backup", "legacy-hospital-vitals-v1", ["IdPrel", "IdAdm", "DatePrel", "HeurePrel", "Temperature", "Pouls", "Respiration", "TA_Systolique", "TA_Diastolique", "Sa02", "Intervention", "Observation", "poid"]],
    ["traitement_legacy_backup", "legacy-hospital-treatments-v1", ["IdTraite", "IdAdm", "DateTraite", "JourTraite", "HeureTraite", "Traitement_Pat"]],
  ] as const) {
    if (!await tableExists(tableName)) continue;
    const [migrationRows] = await connection.execute<RowDataPacket[]>("SELECT migration_key FROM app_migrations WHERE migration_key=? LIMIT 1", [migrationKey]);
    if (migrationRows.length) continue;
    const legacyColumns = await tableColumns(tableName);
    if (requiredColumns.some((column) => !legacyColumns.has(column))) throw new Error(`La table ${tableName} a une structure inattendue; les données sauvegardées sont conservées.`);
    const [clinics] = await connection.query<RowDataPacket[]>("SELECT id FROM clinics ORDER BY id");
    const clinicId = process.env.LEGACY_DATA_CLINIC_ID ? Number(process.env.LEGACY_DATA_CLINIC_ID) : clinics.length === 1 ? Number(clinics[0].id) : Number.NaN;
    if (!clinics.some((clinic) => Number(clinic.id) === clinicId)) throw new Error(`Définissez LEGACY_DATA_CLINIC_ID pour rattacher ${tableName} à la bonne clinique.`);
    if (tableName.startsWith("pelevement")) {
      await connection.execute(`INSERT IGNORE INTO pelevement (IdPrel,clinic_id,IdAdm,DatePrel,HeurePrel,Temperature,Pouls,Respiration,TA_Systolique,TA_Diastolique,Sa02,Intervention,Observation,poid) SELECT old.IdPrel,?,old.IdAdm,old.DatePrel,old.HeurePrel,old.Temperature,old.Pouls,old.Respiration,old.TA_Systolique,old.TA_Diastolique,old.Sa02,old.Intervention,old.Observation,old.poid FROM pelevement_legacy_backup old INNER JOIN hospitalisation h ON h.clinic_id=? AND h.IdAdm=old.IdAdm`, [clinicId, clinicId]);
    } else {
      await connection.execute(`INSERT IGNORE INTO traitement (IdTraite,clinic_id,IdAdm,DateTraite,JourTraite,HeureTraite,Traitement_Pat) SELECT old.IdTraite,?,old.IdAdm,old.DateTraite,old.JourTraite,old.HeureTraite,old.Traitement_Pat FROM traitement_legacy_backup old INNER JOIN hospitalisation h ON h.clinic_id=? AND h.IdAdm=old.IdAdm`, [clinicId, clinicId]);
    }
    await connection.execute("INSERT INTO app_migrations (migration_key) VALUES (?)", [migrationKey]);
    console.log(`Données historiques de ${tableName} rattachées à la clinique ${clinicId}; la sauvegarde d’origine est conservée.`);
  }

  await migrateLegacyAppointments();
  // Traçabilité des actes : les anciens événements restent explicitement non rattachés.
  // Aucun lien n'est déduit automatiquement par proximité de date ou de patient.
  const consultationColumnsForTrace = await tableColumns("consultation");
  const hospitalizationColumnsForTrace = await tableColumns("hospitalisation");
  const vitalsColumnsForTrace = await tableColumns("preleverecept");
  const requestColumnsForTrace = await tableColumns("vitals_intake_requests");
  if (!consultationColumnsForTrace.has("IDCons") || !consultationColumnsForTrace.has("clinic_id")) {
    throw new Error("La structure de consultation ne permet pas d’ajouter des liens de parcours sûrs.");
  }
  if (!hospitalizationColumnsForTrace.has("IDCons")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN IDCons BIGINT NULL AFTER IdPat");
  if (!vitalsColumnsForTrace.has("IDRDV")) await connection.query("ALTER TABLE preleverecept ADD COLUMN IDRDV BIGINT UNSIGNED NULL AFTER IdPat");
  const updatedVitalsColumnsForTrace = await tableColumns("preleverecept");
  if (!updatedVitalsColumnsForTrace.has("IDCons")) await connection.query("ALTER TABLE preleverecept ADD COLUMN IDCons BIGINT NULL AFTER IDRDV");
  if (!requestColumnsForTrace.has("IDRDV")) await connection.query("ALTER TABLE vitals_intake_requests ADD COLUMN IDRDV BIGINT UNSIGNED NULL AFTER IdPat");
  const [consultationIdTypeRows] = await connection.query<RowDataPacket[]>(
    "SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='consultation' AND COLUMN_NAME='IDCons' LIMIT 1",
    [databaseName],
  );
  const consultationIdType = String(consultationIdTypeRows[0]?.COLUMN_TYPE ?? "").toLowerCase();
  if (!/^bigint(?:\(\d+\))?(?: unsigned)?$/.test(consultationIdType)) {
    throw new Error(`Type inattendu pour consultation.IDCons (${consultationIdType || "absent"}); les liens de parcours n’ont pas été ajoutés.`);
  }
  const desiredUnsigned = consultationIdType.includes("unsigned");
  for (const childTable of ["hospitalisation", "preleverecept"] as const) {
    const [childTypeRows] = await connection.query<RowDataPacket[]>(
      "SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='IDCons' LIMIT 1",
      [databaseName, childTable],
    );
    const childType = String(childTypeRows[0]?.COLUMN_TYPE ?? "").toLowerCase();
    if (!/^bigint(?:\(\d+\))?(?: unsigned)?$/.test(childType)) {
      throw new Error(`Type inattendu pour ${childTable}.IDCons (${childType || "absent"}); aucun lien clinique n’a été modifié.`);
    }
    if (childType.includes("unsigned") !== desiredUnsigned) {
      if (childType.includes("unsigned") && !desiredUnsigned) {
        const [outOfRangeRows] = await connection.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${childTable}\` WHERE IDCons > 9223372036854775807`);
        if (Number(outOfRangeRows[0]?.count) > 0) {
          throw new Error(`${childTable}.IDCons contient des valeurs au-delà de la capacité de consultation.IDCons; aucune conversion destructive n’a été effectuée.`);
        }
      }
      await connection.query(`ALTER TABLE \`${childTable}\` MODIFY COLUMN IDCons BIGINT${desiredUnsigned ? " UNSIGNED" : ""} NULL`);
    }
  }
  const [traceIndexes] = await connection.query<RowDataPacket[]>(
    "SELECT TABLE_NAME, INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = ? AND INDEX_NAME IN ('consultation_clinic_id_unique', 'consultation_clinic_consultation_patient_unique', 'rendezvous_clinic_appointment_patient_unique', 'rendezvous_rescheduled_from_index', 'hospitalisation_consultation_index', 'preleverecept_appointment_index', 'preleverecept_consultation_index', 'vitals_intake_appointment_index')",
    [databaseName],
  );
  const hasTraceIndex = (table: string, name: string) => traceIndexes.some((row) => row.TABLE_NAME === table && row.INDEX_NAME === name);
  if (!hasTraceIndex("consultation", "consultation_clinic_id_unique")) await connection.query("ALTER TABLE consultation ADD UNIQUE KEY consultation_clinic_id_unique (clinic_id, IDCons)");
  if (!hasTraceIndex("consultation", "consultation_clinic_consultation_patient_unique")) await connection.query("ALTER TABLE consultation ADD UNIQUE KEY consultation_clinic_consultation_patient_unique (clinic_id, IDCons, IdPat)");
  if (!hasTraceIndex("rendezvous", "rendezvous_clinic_appointment_patient_unique")) await connection.query("ALTER TABLE rendezvous ADD UNIQUE KEY rendezvous_clinic_appointment_patient_unique (clinic_id, IDRDV, IdPat)");
  if (!hasTraceIndex("rendezvous", "rendezvous_rescheduled_from_index")) await connection.query("ALTER TABLE rendezvous ADD KEY rendezvous_rescheduled_from_index (clinic_id, RescheduledFromID)");
  if (!hasTraceIndex("hospitalisation", "hospitalisation_consultation_index")) await connection.query("ALTER TABLE hospitalisation ADD KEY hospitalisation_consultation_index (clinic_id, IDCons, IdPat)");
  if (!hasTraceIndex("preleverecept", "preleverecept_appointment_index")) await connection.query("ALTER TABLE preleverecept ADD KEY preleverecept_appointment_index (clinic_id, IDRDV, IdPat)");
  if (!hasTraceIndex("preleverecept", "preleverecept_consultation_index")) await connection.query("ALTER TABLE preleverecept ADD KEY preleverecept_consultation_index (clinic_id, IDCons, IdPat)");
  if (!hasTraceIndex("vitals_intake_requests", "vitals_intake_appointment_index")) await connection.query("ALTER TABLE vitals_intake_requests ADD KEY vitals_intake_appointment_index (clinic_id, IDRDV, IdPat)");
  const [mismatchedTraceRows] = await connection.query<RowDataPacket[]>(
    `SELECT
       (SELECT COUNT(*) FROM consultation c LEFT JOIN rendezvous r ON r.clinic_id=c.clinic_id AND r.IDRDV=c.IDRDV AND r.IdPat=c.IdPat WHERE c.IDRDV IS NOT NULL AND r.IDRDV IS NULL) AS consultationCount,
       (SELECT COUNT(*) FROM hospitalisation h LEFT JOIN consultation c ON c.clinic_id=h.clinic_id AND c.IDCons=h.IDCons AND c.IdPat=h.IdPat WHERE h.IDCons IS NOT NULL AND c.IDCons IS NULL) AS hospitalizationCount,
       (SELECT COUNT(*) FROM preleverecept v LEFT JOIN rendezvous r ON r.clinic_id=v.clinic_id AND r.IDRDV=v.IDRDV AND r.IdPat=v.IdPat WHERE v.IDRDV IS NOT NULL AND r.IDRDV IS NULL) AS vitalsCount,
       (SELECT COUNT(*) FROM preleverecept v LEFT JOIN consultation c ON c.clinic_id=v.clinic_id AND c.IDCons=v.IDCons AND c.IdPat=v.IdPat WHERE v.IDCons IS NOT NULL AND c.IDCons IS NULL) AS vitalsConsultationCount,
       (SELECT COUNT(*) FROM vitals_intake_requests q LEFT JOIN rendezvous r ON r.clinic_id=q.clinic_id AND r.IDRDV=q.IDRDV AND r.IdPat=q.IdPat WHERE q.IDRDV IS NOT NULL AND r.IDRDV IS NULL) AS requestCount`,
  );
  const traceMismatch = mismatchedTraceRows[0];
  if (Number(traceMismatch.consultationCount) + Number(traceMismatch.hospitalizationCount) + Number(traceMismatch.vitalsCount) + Number(traceMismatch.vitalsConsultationCount) + Number(traceMismatch.requestCount) > 0) {
    throw new Error(`Liens cliniques incohérents détectés (consultations ${Number(traceMismatch.consultationCount)}, hospitalisations ${Number(traceMismatch.hospitalizationCount)}, prélèvements/RDV ${Number(traceMismatch.vitalsCount)}, prélèvements/consultation ${Number(traceMismatch.vitalsConsultationCount)}, demandes ${Number(traceMismatch.requestCount)}). Les enregistrements ont été conservés; corrigez ces références avant d’ajouter les contraintes, sans rattachement automatique.`);
  }
  const [traceConstraints] = await connection.query<RowDataPacket[]>(
    "SELECT TABLE_NAME, CONSTRAINT_NAME FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME IN ('hospitalisation_consultation_foreign', 'preleverecept_appointment_foreign', 'preleverecept_consultation_foreign', 'vitals_intake_appointment_foreign', 'consultation_appointment_patient_foreign', 'rendezvous_rescheduled_from_foreign')",
    [databaseName],
  );
  const hasTraceConstraint = (table: string, name: string) => traceConstraints.some((row) => row.TABLE_NAME === table && row.CONSTRAINT_NAME === name);
  if (!hasTraceConstraint("hospitalisation", "hospitalisation_consultation_foreign")) await connection.query("ALTER TABLE hospitalisation ADD CONSTRAINT hospitalisation_consultation_foreign FOREIGN KEY (clinic_id, IDCons, IdPat) REFERENCES consultation (clinic_id, IDCons, IdPat) ON DELETE RESTRICT");
  if (!hasTraceConstraint("preleverecept", "preleverecept_appointment_foreign")) await connection.query("ALTER TABLE preleverecept ADD CONSTRAINT preleverecept_appointment_foreign FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat) ON DELETE RESTRICT");
  if (!hasTraceConstraint("preleverecept", "preleverecept_consultation_foreign")) await connection.query("ALTER TABLE preleverecept ADD CONSTRAINT preleverecept_consultation_foreign FOREIGN KEY (clinic_id, IDCons, IdPat) REFERENCES consultation (clinic_id, IDCons, IdPat) ON DELETE RESTRICT");
  if (!hasTraceConstraint("vitals_intake_requests", "vitals_intake_appointment_foreign")) await connection.query("ALTER TABLE vitals_intake_requests ADD CONSTRAINT vitals_intake_appointment_foreign FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat) ON DELETE RESTRICT");
  if (!hasTraceConstraint("consultation", "consultation_appointment_patient_foreign")) await connection.query("ALTER TABLE consultation ADD CONSTRAINT consultation_appointment_patient_foreign FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat) ON DELETE RESTRICT");
  if (!hasTraceConstraint("rendezvous", "rendezvous_rescheduled_from_foreign")) await connection.query("ALTER TABLE rendezvous ADD CONSTRAINT rendezvous_rescheduled_from_foreign FOREIGN KEY (clinic_id, RescheduledFromID) REFERENCES rendezvous (clinic_id, IDRDV) ON DELETE RESTRICT");
  const [transferTableRows] = await connection.execute<RowDataPacket[]>("SELECT COUNT(*) AS count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME='hospitalisation_transferts'", [databaseName]);
  if (Number(transferTableRows[0]?.count ?? 0) === 0) {
    await connection.query(`CREATE TABLE hospitalisation_transferts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      clinic_id BIGINT UNSIGNED NOT NULL,
      IdAdm BIGINT UNSIGNED NOT NULL,
      from_room_id BIGINT UNSIGNED NOT NULL,
      to_room_id BIGINT UNSIGNED NOT NULL,
      from_doctor_id BIGINT NULL,
      to_doctor_id BIGINT NULL,
      transfer_date DATE NOT NULL,
      transfer_time TIME NOT NULL,
      reason VARCHAR(255) NOT NULL,
      observation TEXT NULL,
      transferred_by_user_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY hospitalization_transfer_history (clinic_id, IdAdm, transfer_date, transfer_time),
      CONSTRAINT hospitalization_transfer_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
      CONSTRAINT hospitalization_transfer_stay_foreign FOREIGN KEY (clinic_id, IdAdm) REFERENCES hospitalisation (clinic_id, IdAdm) ON DELETE CASCADE,
      CONSTRAINT hospitalization_transfer_from_room_foreign FOREIGN KEY (clinic_id, from_room_id) REFERENCES chambre (clinic_id, IdCh) ON DELETE RESTRICT,
      CONSTRAINT hospitalization_transfer_to_room_foreign FOREIGN KEY (clinic_id, to_room_id) REFERENCES chambre (clinic_id, IdCh) ON DELETE RESTRICT,
      CONSTRAINT hospitalization_transfer_from_doctor_foreign FOREIGN KEY (from_doctor_id) REFERENCES medecin (idmed) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT hospitalization_transfer_to_doctor_foreign FOREIGN KEY (to_doctor_id) REFERENCES medecin (idmed) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT hospitalization_transfer_user_foreign FOREIGN KEY (transferred_by_user_id) REFERENCES users (id) ON DELETE SET NULL
    ) ENGINE=InnoDB`);
    console.log("Journal des transferts internes créé.");
  }
  const dischargeColumns = await tableColumns("hospitalisation");
  if (!dischargeColumns.has("TypeSortie")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN TypeSortie ENUM('standard','transfert_externe') NULL AFTER Observation");
  if (!dischargeColumns.has("EtablissementDestination")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN EtablissementDestination VARCHAR(180) NULL AFTER TypeSortie");
  if (!dischargeColumns.has("ServiceDestination")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN ServiceDestination VARCHAR(120) NULL AFTER EtablissementDestination");
  if (!dischargeColumns.has("MotifMedicalTransfert")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN MotifMedicalTransfert TEXT NULL AFTER ServiceDestination");
  if (!dischargeColumns.has("DocumentsTransmis")) await connection.query("ALTER TABLE hospitalisation ADD COLUMN DocumentsTransmis TEXT NULL AFTER MotifMedicalTransfert");
  const [dischargeTypes] = await connection.execute<RowDataPacket[]>("SELECT COLUMN_NAME,DATA_TYPE,CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='hospitalisation' AND COLUMN_NAME IN ('MotifSortie','Observation')", [databaseName]);
  const dischargeTypeMap = new Map(dischargeTypes.map((row) => [String(row.COLUMN_NAME), { type: String(row.DATA_TYPE).toLowerCase(), length: Number(row.CHARACTER_MAXIMUM_LENGTH ?? 0) }]));
  if ((dischargeTypeMap.get("MotifSortie")?.length ?? 0) < 50) await connection.query("ALTER TABLE hospitalisation MODIFY MotifSortie VARCHAR(50) NULL");
  if (dischargeTypeMap.get("Observation")?.type !== "text") await connection.query("ALTER TABLE hospitalisation MODIFY Observation TEXT NULL");
  const feeColumns = await tableColumns("clinic_invoice_items");
  if (!feeColumns.has("fee_id")) await connection.query("ALTER TABLE clinic_invoice_items ADD COLUMN fee_id BIGINT UNSIGNED NULL AFTER line_total");
  if (!feeColumns.has("source_type")) await connection.query("ALTER TABLE clinic_invoice_items ADD COLUMN source_type ENUM('manual','consultation','vitals','exam','hospital_day') NOT NULL DEFAULT 'manual' AFTER fee_id");
  if (!feeColumns.has("source_id")) await connection.query("ALTER TABLE clinic_invoice_items ADD COLUMN source_id BIGINT UNSIGNED NULL AFTER source_type");
  if (!feeColumns.has("source_date")) await connection.query("ALTER TABLE clinic_invoice_items ADD COLUMN source_date DATE NULL AFTER source_id");
  const [sourceIndexRows] = await connection.execute<RowDataPacket[]>("SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME='clinic_invoice_items' AND INDEX_NAME='clinic_invoice_item_source_unique'", [databaseName]);
  if (!sourceIndexRows.length) await connection.query("ALTER TABLE clinic_invoice_items ADD UNIQUE KEY clinic_invoice_item_source_unique (clinic_id,source_type,source_id,source_date)");
  if (!await tableExists("clinic_fee_catalog")) await connection.query(`CREATE TABLE clinic_fee_catalog (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, clinic_id BIGINT UNSIGNED NOT NULL,
    fee_code VARCHAR(60) NOT NULL, label VARCHAR(180) NOT NULL,
    category ENUM('consultation','vitals','exam','hospital_day','other') NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id), UNIQUE KEY clinic_fee_code_unique (clinic_id, fee_code),
    KEY clinic_fee_active_category (clinic_id, active, category),
    CONSTRAINT clinic_fee_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);
  await migrateSuperAdminToUsers();
  await initializeSubscriptions();
  await initializeRegistrations(pool);
  await initializePublicContact(pool);
  await initializeExamReferrals();
  await initializeClinicSettings();
  await initializeAutomaticBilling();
  await initializeClinicUserRoles();
  await initializeDoctorServiceAccess();
  await initializeCompanyBilling();
  await initializeMedicineStock();
  await initializeSupport();
  await initializeLaboratoryReferences();
  await initializeClinicalDiagnoses();
  await initializeConsultationReferrals(pool);
  const emailColumns=await tableColumns("patient");
  if(!emailColumns.has("contact_email"))await connection.query("ALTER TABLE patient ADD COLUMN contact_email VARCHAR(254) NULL");
  console.log("Base eclinic_db et tables de gestion prêtes.");
} finally {
  await connection.end();
  await pool.end();
}

