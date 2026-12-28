import "dotenv/config";
import pool from "./database.js";
import { initializeClinicUserRoles } from "./clinic-user-roles.js";
try{await initializeClinicUserRoles();console.log("Rôles multiples : migration appliquée sans modification des permissions existantes.");}finally{await pool.end();}
