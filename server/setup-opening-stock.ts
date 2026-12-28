import 'dotenv/config';
import pool from './database.js';
import { initializeMedicineStock } from './medicine-stock-schema.js';
import { initializeOpeningStock } from './medicine-opening-stock.js';

try{
 const clinicId=Number(process.argv.find(v=>v.startsWith('--clinic='))?.slice(9));
 if(!Number.isSafeInteger(clinicId)||clinicId<1)throw new Error('Indiquez explicitement la clinique : --clinic=<id>');
 await initializeMedicineStock();
 console.log(JSON.stringify(await initializeOpeningStock(clinicId)));
}finally{await pool.end();}
