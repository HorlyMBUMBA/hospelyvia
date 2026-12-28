import 'dotenv/config';
import pool from './database.js';
import {initializeSupport} from './support.js';
try{await initializeSupport();console.log('Tables du support prêtes.');}finally{await pool.end();}
