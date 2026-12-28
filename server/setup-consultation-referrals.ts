import 'dotenv/config';
import pool from './database.js';
import {initializeConsultationReferrals} from './consulted-patients.js';
try{await initializeConsultationReferrals(pool);console.log('Orientations interservices : configuration prête.');}finally{await pool.end();}
