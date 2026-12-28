import "dotenv/config";
import pool from "./database.js";
import { initializeMedicineStock } from "./medicine-stock-schema.js";
try{await initializeMedicineStock();console.log("Administration des médicaments et journal de stock prêts. Quantités et historiques existants conservés.");}finally{await pool.end();}
