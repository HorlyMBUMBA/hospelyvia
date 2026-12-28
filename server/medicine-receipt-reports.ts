import type {Express,RequestHandler} from 'express';
import type {RowDataPacket} from 'mysql2';
import pool from './database.js';
export function registerMedicineReceiptReports(app:Express,auth:RequestHandler,read:RequestHandler){
 const base='/api/clinic/medicines/receipt-reports';
 app.get(base,auth,read,async(q,r,next)=>{try{
 const filters=['r.clinic_id=?'],params:(string|number)[]=[Number(r.locals.auth.clinicId)];
 const invalid=()=>r.status(400).json({error:{code:'invalid_report_filters'}});
 const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 for(const [key,op] of [['from','>='],['to','<=']])if(q.query[key]){if(!date(q.query[key])){invalid();return;}filters.push(`r.received_on ${op} ?`);params.push(String(q.query[key]));}
 if(q.query.from&&q.query.to&&String(q.query.from)>String(q.query.to)){invalid();return;}
 for(const [key,column] of [['locationId','location_id'],['supplierId','supplier_id']])if(q.query[key]){const id=Number(q.query[key]);if(!Number.isSafeInteger(id)||id<1){invalid();return;}filters.push(`r.${column}=?`);params.push(id);}
 if(q.query.reference){if(typeof q.query.reference!=='string'||q.query.reference.length>80){invalid();return;}filters.push('LOCATE(?,r.reference)>0');params.push(q.query.reference.trim());}
 const page=q.query.page===undefined?1:Number(q.query.page);if(!Number.isSafeInteger(page)||page<1||page>1e6){invalid();return;}
 const exporting=q.query.export==='1',pageSize=50;
 const c=await pool.getConnection();try{await c.beginTransaction();
 const from=`FROM medicine_receipts r JOIN medicine_locations l ON l.id=r.location_id LEFT JOIN users u ON u.id=r.actor_id LEFT JOIN medicine_receipt_lines d ON d.receipt_id=r.id WHERE ${filters.join(' AND ')}`;
 const [totals]=await c.execute<RowDataPacket[]>(`SELECT COUNT(DISTINCT r.id) AS receipts,COUNT(d.id) AS 'lines',COALESCE(SUM(d.quantity),0) AS quantity,COALESCE(SUM(d.quantity*d.purchase_price),0) AS amount,COALESCE(SUM(d.id IS NOT NULL AND d.purchase_price IS NULL),0) AS unpriced ${from}`,params);
 if(exporting&&Number(totals[0].receipts)>10000){await c.rollback();r.status(422).json({error:{code:'report_too_large'}});return;}
 const [rows]=await c.execute<RowDataPacket[]>(`SELECT r.id,r.reference,DATE_FORMAT(r.received_on,'%Y-%m-%d') AS date,r.supplier_name AS supplierName,l.name AS locationName,u.name AS actor,COUNT(d.id) AS 'lines',COALESCE(SUM(d.quantity),0) AS quantity,COALESCE(SUM(d.quantity*d.purchase_price),0) AS amount,COALESCE(SUM(d.id IS NOT NULL AND d.purchase_price IS NULL),0) AS unpriced ${from} GROUP BY r.id,r.reference,r.received_on,r.supplier_name,l.name,u.name ORDER BY r.received_on DESC,r.id DESC LIMIT ${exporting?10000:pageSize} OFFSET ${exporting?0:(page-1)*pageSize}`,params);
 const [clinic]=await c.execute<RowDataPacket[]>('SELECT name,address,phone FROM clinics WHERE id=?',[Number(r.locals.auth.clinicId)]);
 await c.commit();r.set('Cache-Control','private, no-store').json({rows,totals:totals[0],page,pageSize,clinic:clinic[0]??null});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
 }catch(e){next(e);}});
 app.get(base+'/:id',auth,read,async(q,r,next)=>{try{
 const id=Number(q.params.id);if(!Number.isSafeInteger(id)||id<1){r.sendStatus(400);return;}
 const clinicId=Number(r.locals.auth.clinicId);
 const [rows]=await pool.execute<RowDataPacket[]>(`SELECT r.id,r.reference,DATE_FORMAT(r.received_on,'%Y-%m-%d') AS date,r.supplier_name AS supplierName,l.name AS locationName,u.name AS actor FROM medicine_receipts r JOIN medicine_locations l ON l.id=r.location_id LEFT JOIN users u ON u.id=r.actor_id WHERE r.id=? AND r.clinic_id=?`,[id,clinicId]);
 if(!rows.length){r.sendStatus(404);return;}
 const [lines]=await pool.execute<RowDataPacket[]>(`SELECT d.id,d.product_id AS productId,p.lib_prod AS name,p.emb_prod AS packaging,d.quantity,d.purchase_price AS purchasePrice,d.quantity*d.purchase_price AS amount,DATE_FORMAT(d.expires_on,'%Y-%m-%d') AS expiresOn FROM medicine_receipt_lines d JOIN medicine_receipts r ON r.id=d.receipt_id LEFT JOIN tproduit p ON p.code_prod=d.product_id WHERE r.id=? AND r.clinic_id=? ORDER BY d.id`,[id,clinicId]);
 const [clinic]=await pool.execute<RowDataPacket[]>('SELECT name,address,phone FROM clinics WHERE id=?',[clinicId]);
 r.set('Cache-Control','private, no-store').json({receipt:rows[0],lines,clinic:clinic[0]??null});
 }catch(e){next(e);}});
}
