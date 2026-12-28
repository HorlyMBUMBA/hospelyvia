import 'dotenv/config';
import pool from './database.js';
import {initializeLaboratoryReferences} from './lab-reference-config.js';
try{console.log(JSON.stringify(await initializeLaboratoryReferences()));}finally{await pool.end();}
