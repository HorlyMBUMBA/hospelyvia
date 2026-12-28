import 'dotenv/config';
import pool from './database.js';
import {initializeClinicalDiagnoses} from './clinical-diagnoses-schema.js';
try{console.log(JSON.stringify(await initializeClinicalDiagnoses()));}finally{await pool.end();}
