import type {Express,RequestHandler} from 'express';
import type {RowDataPacket} from 'mysql2';
import pool from './database.js';
import {rateLimit} from 'express-rate-limit';
import {analyzeMedicineStock,addAnalyticsDays,type AnalyticsEvent,type AnalyticsStock} from '../shared/medicine-analytics.js';
export function registerMedicineAnalytics(app:Express,auth:RequestHandler,read:RequestHandler){
 const limiter=rateLimit({windowMs:60_000,limit:30,standardHeaders:'draft-8',legacyHeaders:false});
 app.get('/api/clinic/medicines/analytics',auth,read,limiter,async(q,r,next)=>{try{
 const clinicId=Number(r.locals.auth.clinicId),days=Number(q.query.days??90),leadDays=Number(q.query.leadDays??7),safetyDays=Number(q.query.safetyDays??7),reviewDays=Number(q.query.reviewDays??30);
 if(![30,90,180,365].includes(days)||![leadDays,safetyDays,reviewDays].every(v=>Number.isInteger(v)&&v>=0&&v<=180)||reviewDays<1){r.status(400).json({error:{code:'invalid_analytics_filters'}});return;}
 const where=['l.clinic_id=?'],params:(string|number)[]=[clinicId];
 const eventWhere=['e.clinic_id=?'],eventParams:(string|number)[]=[clinicId];
 for(const key of ['locationId','productId'])if(q.query[key]){const id=Number(q.query[key]);if(!Number.isSafeInteger(id)||id<1){r.sendStatus(400);return;}where.push(key==='locationId'?'l.id=?':'b.product_id=?');params.push(id);eventWhere.push(key==='locationId'?'(e.source_id=? OR e.target_id=?)':'e.product_id=?');eventParams.push(id);if(key==='locationId')eventParams.push(id);}
 const c=await pool.getConnection();try{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');await c.beginTransaction();
 const [clock]=await c.query<RowDataPacket[]>("SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today");const asOf=String(clock[0].today),from=addAnalyticsDays(asOf,-days);
 const [stocks]=await c.execute<RowDataPacket[]>(`SELECT l.id AS locationId,l.name AS locationName,l.kind,(l.active AND p.hospelyvia_active) AS active,b.product_id AS productId,p.lib_prod AS name,p.emb_prod AS packaging,b.quantity AS stock,DATE_FORMAT(p.date_exp,'%Y-%m-%d') AS expiresOn FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id JOIN tproduit p ON p.code_prod=b.product_id WHERE ${where.join(' AND ')} ORDER BY l.id,b.product_id LIMIT 20001`,params);
 if(stocks.length>20000){await c.rollback();r.status(422).json({error:{code:'analytics_too_large'}});return;}
 const [first]=await c.execute<RowDataPacket[]>(`SELECT locationId,productId,MIN(date) AS firstDate FROM (SELECT source_id AS locationId,product_id AS productId,DATE_FORMAT(MIN(created_at),'%Y-%m-%d') AS date FROM medicine_location_events WHERE clinic_id=? AND source_id IS NOT NULL GROUP BY source_id,product_id UNION ALL SELECT target_id AS locationId,product_id AS productId,DATE_FORMAT(MIN(created_at),'%Y-%m-%d') AS date FROM medicine_location_events WHERE clinic_id=? AND target_id IS NOT NULL GROUP BY target_id,product_id) x GROUP BY locationId,productId`,[clinicId,clinicId]);
 const firstMap=new Map(first.map(v=>[`${v.locationId}:${v.productId}`,String(v.firstDate)]));
 // Only acquired delivery prices are used. No patient, prescription or staff identity is selected.
 const valid="ev.billed_unit_price IS NOT NULL AND ev.billed_unit_price>=0 AND ABS(ev.quantity-e.quantity)<0.000001";
 const matched=`${valid} AND ev.billed_purchase_price IS NOT NULL AND ev.billed_purchase_price>=0 AND ev.billed_exchange_rate>0`;
 const [events]=await c.execute<RowDataPacket[]>(`SELECT DATE_FORMAT(e.created_at,'%Y-%m-%d') AS date,e.product_id AS productId,e.source_id AS sourceId,e.target_id AS targetId,e.kind,SUM(e.quantity) AS quantity,
 SUM(CASE WHEN ${valid} THEN e.quantity*ev.billed_unit_price ELSE 0 END) AS revenue,
 SUM(CASE WHEN ${matched} THEN e.quantity*ev.billed_unit_price ELSE 0 END) AS marginRevenue,
 SUM(CASE WHEN ${matched} THEN e.quantity*ev.billed_purchase_price*ev.billed_exchange_rate ELSE 0 END) AS cost,
 SUM(CASE WHEN ${valid} THEN e.quantity ELSE 0 END) AS pricedQuantity,
 SUM(CASE WHEN ${matched} THEN e.quantity ELSE 0 END) AS marginQuantity
 FROM medicine_location_events e LEFT JOIN pharmacy_delivery_events ev ON ev.id=e.delivery_event_id AND ev.clinic_id=e.clinic_id AND ev.delivered_product_id=e.product_id AND CAST(ev.event_type AS BINARY)=CAST(e.kind AS BINARY)
 WHERE ${eventWhere.join(' AND ')} AND e.created_at>=? AND e.created_at<DATE_ADD(?,INTERVAL 1 DAY)
 GROUP BY DATE_FORMAT(e.created_at,'%Y-%m-%d'),e.product_id,e.source_id,e.target_id,e.kind ORDER BY date`,[...eventParams,from,asOf]);
 const [unallocated]=await c.execute<RowDataPacket[]>("SELECT COUNT(*) AS n FROM pharmacy_delivery_events ev WHERE ev.clinic_id=? AND ev.event_type IN ('delivered','substituted') AND ev.created_at>=? AND ev.created_at<DATE_ADD(?,INTERVAL 1 DAY) AND NOT EXISTS(SELECT 1 FROM medicine_location_events e WHERE e.delivery_event_id=ev.id AND e.clinic_id=ev.clinic_id)",[clinicId,from,asOf]);
 const [unlocated]=await c.execute<RowDataPacket[]>("SELECT COUNT(*) AS n FROM medicine_stock_movements m WHERE m.clinic_id=? AND m.occurred_on>=? AND m.occurred_on<=? AND NOT EXISTS(SELECT 1 FROM medicine_location_events e WHERE e.movement_id=m.id AND e.clinic_id=m.clinic_id)",[clinicId,from,asOf]);
 const [expiry]=await c.execute<RowDataPacket[]>("SELECT r.location_id AS locationId,d.product_id AS productId,DATE_FORMAT(MIN(d.expires_on),'%Y-%m-%d') AS expiresOn FROM medicine_receipt_lines d JOIN medicine_receipts r ON r.id=d.receipt_id WHERE r.clinic_id=? AND r.received_on>=? AND d.expires_on<=DATE_ADD(?,INTERVAL 90 DAY) GROUP BY r.location_id,d.product_id",[clinicId,from,asOf]);
 const expiryMap=new Map(expiry.map(v=>[String(v.locationId)+':'+String(v.productId),String(v.expiresOn)]));
 await c.commit();
 const normalizedStocks:AnalyticsStock[]=stocks.map(v=>({locationId:Number(v.locationId),locationName:String(v.locationName),kind:String(v.kind),active:Boolean(v.active),productId:Number(v.productId),name:String(v.name??'Médicament'),packaging:v.packaging,stock:Number(v.stock),expiresOn:v.expiresOn,receiptExpiry:expiryMap.get(`${v.locationId}:${v.productId}`)??null,firstDate:firstMap.get(`${v.locationId}:${v.productId}`)??null}));
 const normalizedEvents:AnalyticsEvent[]=events.map(v=>({date:String(v.date),productId:Number(v.productId),sourceId:v.sourceId===null?null:Number(v.sourceId),targetId:v.targetId===null?null:Number(v.targetId),kind:String(v.kind),quantity:Number(v.quantity),revenue:Number(v.revenue),marginRevenue:Number(v.marginRevenue),cost:Number(v.cost),pricedQuantity:Number(v.pricedQuantity),marginQuantity:Number(v.marginQuantity)}));
 r.set('Cache-Control','private, no-store').json({...analyzeMedicineStock({asOf,days,leadDays,safetyDays,reviewDays,stocks:normalizedStocks,events:normalizedEvents}),generatedAt:new Date().toISOString(),unallocatedDeliveries:Number(unallocated[0].n),unallocatedMovements:Number(unlocated[0].n)});
 }catch(e){await c.rollback();throw e;}finally{c.release();}
 }catch(e){next(e);}});
}
