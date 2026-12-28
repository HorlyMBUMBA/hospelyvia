import "dotenv/config";
import pool from "./database.js";
import { initializeClinicUserRoles } from "./clinic-user-roles.js";
import { initializeDoctorServiceAccess } from "./doctor-service-access.js";
try{await initializeClinicUserRoles();await initializeDoctorServiceAccess();console.log("Accès médecins par service : migration appliquée.");}finally{await pool.end();}
