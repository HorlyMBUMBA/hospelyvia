import type { Express,Request,Response,RequestHandler } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import type { RowDataPacket,ResultSetHeader } from 'mysql2';
import { createHash } from 'node:crypto';
import pool from './database.js';
import {registerMedicineReceiptReports} from './medicine-receipt-reports.js';
import {registerMedicineAnalytics} from './medicine-analytics-routes.js';
import { MedicineStockError,lockMedicineStock,stockRound,writeMedicineStockMovement } from './medicine-stock.js';
import { initializeOpeningStock } from './medicine-opening-stock.js';
import { legacyAvailable,locationQuantity,setLocationQuantity,ensureLegacyRemainder } from './medicine-locations.js';

const id=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw new MedicineStockError('invalid_input');return n;};
const text=(v:unknown,max:number,required=true)=>{if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))throw new MedicineStockError('invalid_input');return v.trim();};
const num=(v:unknown,zero=false)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<(zero?0:0.001)||v>1e9||Math.abs(v*1000-Math.round(v*1000))>0.00001)throw new MedicineStockError('invalid_quantity');return v;};
const price=(v:unknown)=>{if(v==null||v==='')return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e9)throw new MedicineStockError('invalid_price');return v;};
const date=(v:unknown)=>{const s=text(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new MedicineStockError('invalid_date');return s;};
const clinic=(r:Response)=>id(r.locals.auth?.clinicId),actor=(r:Response)=>id(r.locals.auth?.sub);
const wrap=(fn:(r:Request,s:Response)=>Promise<void>):RequestHandler=>async(r,s,next)=>{try{await fn(r,s);}catch(e){if(e instanceof MedicineStockError)s.status(e.status).json({error:{code:e.code}});else if((e as {code?:string}).code==='ER_DUP_ENTRY')s.status(409).json({error:{code:'duplicate_reference'}});else next(e);}};
async function tx<T>(fn:(c:PoolConnection)=>Promise<T>){const c=await pool.getConnection();try{await c.beginTransaction();await lockMedicineStock(c);const result=await fn(c);await c.commit();return result;}catch(e){await c.rollback();throw e;}finally{c.release();}}
async function replay(c:PoolConnection,key:unknown,payload:unknown,fn:()=>Promise<unknown>){const k=text(key,80),hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');const [rows]=await c.execute<RowDataPacket[]>('SELECT fingerprint,result_json FROM medicine_stock_requests WHERE request_key=?',[k]);if(rows.length){if(rows[0].fingerprint!==hash)throw new MedicineStockError('request_conflict',409);return typeof rows[0].result_json==='string'?JSON.parse(rows[0].result_json):rows[0].result_json;}const result=await fn();await c.execute('INSERT INTO medicine_stock_requests(request_key,fingerprint,result_json) VALUES (?,?,?)',[k,hash,JSON.stringify(result)]);return result;}
async function place(c:PoolConnection,clinicId:number,value:unknown){const locationId=id(value);const [rows]=await c.execute<RowDataPacket[]>('SELECT * FROM medicine_locations WHERE id=? AND clinic_id=? AND active=1',[locationId,clinicId]);if(!rows.length)throw new MedicineStockError('invalid_location',403);return rows[0];}
async function product(c:PoolConnection,productId:number){const [rows]=await c.execute<RowDataPacket[]>('SELECT * FROM tproduit WHERE code_prod=? FOR UPDATE',[productId]);if(!rows.length)throw new MedicineStockError('product_not_found',404);if(!rows[0].hospelyvia_active)throw new MedicineStockError('product_inactive',409);return rows[0];}
async function event(c:PoolConnection,v:{clinicId:number;productId:number;kind:string;source?:RowDataPacket;target?:RowDataPacket;quantity:number;sourceBefore?:number;sourceAfter?:number;targetBefore?:number;targetAfter?:number;movementId:number;receiptId?:number;reference:string;reason:string;actorId:number;sourceLabel?:string;targetLabel?:string}){await c.execute('INSERT INTO medicine_location_events(clinic_id,product_id,kind,source_id,target_id,source_label,target_label,quantity,source_before,source_after,target_before,target_after,movement_id,receipt_id,reference,reason,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[v.clinicId,v.productId,v.kind,v.source?.id??null,v.target?.id??null,v.sourceLabel??v.source?.name??'',v.targetLabel??v.target?.name??'',v.quantity,v.sourceBefore??null,v.sourceAfter??null,v.targetBefore??null,v.targetAfter??null,v.movementId,v.receiptId??null,v.reference,v.reason,v.actorId]);}

export function registerMedicineLocationRoutes(app:Express,m:{auth:RequestHandler;read:RequestHandler;create:RequestHandler;update:RequestHandler;admin:RequestHandler;stockRead:RequestHandler}){
 registerMedicineReceiptReports(app,m.auth,m.read);
 registerMedicineAnalytics(app,m.auth,m.read);
 const base='/api/clinic/medicines';
 app.post(base+'/opening-balances',m.auth,m.read,m.admin,wrap(async(_req,res)=>{res.json(await initializeOpeningStock(clinic(res),actor(res)));}));
 const readPlaces=wrap(async(_req,res)=>{const [locations]=await pool.execute<RowDataPacket[]>('SELECT id,name,kind,is_default AS isDefault,active,version FROM medicine_locations WHERE clinic_id=? ORDER BY kind,name',[clinic(res)]);const [balances]=await pool.execute<RowDataPacket[]>('SELECT b.location_id AS locationId,b.product_id AS productId,b.quantity FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id WHERE l.clinic_id=?',[clinic(res)]);res.set('Cache-Control','private, no-store').json({locations,balances});});
 app.get(base+'/locations',m.auth,m.read,readPlaces);
 app.get('/api/pharmacy/locations',m.auth,m.stockRead,readPlaces);
 app.get(base+'/logistics',m.auth,m.read,wrap(async(_req,res)=>{
  const clinicId=clinic(res);
  const [locations]=await pool.execute<RowDataPacket[]>('SELECT id,name,kind,is_default AS isDefault,active,version FROM medicine_locations WHERE clinic_id=? ORDER BY kind,name',[clinicId]);
  const [suppliers]=await pool.execute<RowDataPacket[]>('SELECT id,name,contact,active,version FROM medicine_suppliers WHERE clinic_id=? ORDER BY name',[clinicId]);
  const [balances]=await pool.execute<RowDataPacket[]>('SELECT b.location_id AS locationId,b.product_id AS productId,b.quantity FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id WHERE l.clinic_id=?',[clinicId]);
  const [receipts]=await pool.execute<RowDataPacket[]>("SELECT r.id,r.reference,r.supplier_name AS supplierName,DATE_FORMAT(r.received_on,'%Y-%m-%d') AS date,l.name AS locationName,u.name AS actor FROM medicine_receipts r JOIN medicine_locations l ON l.id=r.location_id LEFT JOIN users u ON u.id=r.actor_id WHERE r.clinic_id=? ORDER BY r.id DESC LIMIT 100",[clinicId]);
  const [receiptLines]=await pool.execute<RowDataPacket[]>("SELECT d.receipt_id AS receiptId,d.product_id AS productId,p.lib_prod AS name,d.quantity,d.purchase_price AS purchasePrice,DATE_FORMAT(d.expires_on,'%Y-%m-%d') AS expiresOn FROM medicine_receipt_lines d JOIN medicine_receipts r ON r.id=d.receipt_id JOIN tproduit p ON p.code_prod=d.product_id WHERE r.clinic_id=? AND r.id >= COALESCE((SELECT MIN(x.id) FROM (SELECT id FROM medicine_receipts WHERE clinic_id=? ORDER BY id DESC LIMIT 100) x),0) ORDER BY d.id",[clinicId,clinicId]);
  const [events]=await pool.execute<RowDataPacket[]>("SELECT e.id,e.product_id AS productId,p.lib_prod AS name,e.kind,e.source_label AS source,e.target_label AS target,e.quantity,e.source_before AS sourceBefore,e.source_after AS sourceAfter,e.target_before AS targetBefore,e.target_after AS targetAfter,e.reference,e.reason,u.name AS actor,DATE_FORMAT(e.created_at,'%Y-%m-%d %H:%i') AS date FROM medicine_location_events e JOIN tproduit p ON p.code_prod=e.product_id LEFT JOIN users u ON u.id=e.actor_id WHERE e.clinic_id=? ORDER BY e.id DESC LIMIT 200",[clinicId]);
  const [openingRows]=await pool.query<RowDataPacket[]>('SELECT clinic_id,result_json FROM medicine_opening_imports WHERE id=1');const opening=openingRows.length?{initialized:true,assignedHere:Number(openingRows[0].clinic_id)===clinicId,result:Number(openingRows[0].clinic_id)===clinicId?(typeof openingRows[0].result_json==='string'?JSON.parse(openingRows[0].result_json):openingRows[0].result_json):null}:{initialized:false,assignedHere:false,result:null};
  res.set('Cache-Control','private, no-store').json({locations,suppliers,balances,opening,receipts:receipts.map(r=>({...r,lines:receiptLines.filter(l=>Number(l.receiptId)===Number(r.id))})),events});
 }));
 for(const collection of ['locations','suppliers'] as const)for(const method of ['post','put'] as const)app[method](base+'/'+collection+(method==='put'?'/:id':''),m.auth,m.read,m.admin,wrap(async(req,res)=>{
  const b=req.body??{},clinicId=clinic(res),actorId=actor(res),recordId=method==='put'?id(req.params.id):null,name=text(b.name,100),active=b.active===undefined?true:b.active;
  if(typeof active!=='boolean')throw new MedicineStockError('invalid_input');
  const result=await tx(async c=>{
   const table=collection==='locations'?'medicine_locations':'medicine_suppliers';
   if(recordId){const [rows]=await c.execute<RowDataPacket[]>(`SELECT * FROM ${table} WHERE id=? AND clinic_id=? FOR UPDATE`,[recordId,clinicId]);if(!rows.length)throw new MedicineStockError('invalid_location',404);if(Number(b.version)!==Number(rows[0].version))throw new MedicineStockError('configuration_changed',409);
    if(collection==='locations'){if(b.kind!==rows[0].kind)throw new MedicineStockError('location_kind_immutable');if(!active){const [balances]=await c.execute<RowDataPacket[]>('SELECT 1 FROM medicine_location_balances WHERE location_id=? AND quantity<>0 LIMIT 1',[recordId]);if(balances.length)throw new MedicineStockError('location_has_stock',409);}}
   }
   let key=recordId;
   if(collection==='locations'){
    const kind=b.kind;if(kind!=='pharmacy'&&kind!=='depot')throw new MedicineStockError('invalid_input');const isDefault=b.isDefault===true;if(isDefault&&(!active||kind!=='pharmacy'))throw new MedicineStockError('invalid_input');
    if(isDefault)await c.execute('UPDATE medicine_locations SET is_default=0,version=version+1 WHERE clinic_id=? AND is_default=1 AND id<>?',[clinicId,recordId??0]);
    if(key)await c.execute('UPDATE medicine_locations SET name=?,active=?,is_default=?,version=version+1 WHERE id=?',[name,active,isDefault,key]);
    else{const [r]=await c.execute<ResultSetHeader>('INSERT INTO medicine_locations(clinic_id,name,kind,active,is_default) VALUES (?,?,?,?,?)',[clinicId,name,kind,active,isDefault]);key=r.insertId;}
   }else{
    const contact=text(b.contact??'',150,false);
    if(key)await c.execute('UPDATE medicine_suppliers SET name=?,contact=?,active=?,version=version+1 WHERE id=?',[name,contact,active,key]);
    else{const [r]=await c.execute<ResultSetHeader>('INSERT INTO medicine_suppliers(clinic_id,name,contact,active) VALUES (?,?,?,?)',[clinicId,name,contact,active]);key=r.insertId;}
   }
   await c.execute('INSERT INTO medicine_location_config_events(clinic_id,actor_id,kind,record_id,payload) VALUES (?,?,?,?,?)',[clinicId,actorId,collection,key,JSON.stringify(b)]);return{id:key};
  });res.status(method==='post'?201:200).json(result);
 }));
 app.post(base+'/receipts',m.auth,m.create,wrap(async(req,res)=>{
  const b=req.body??{},clinicId=clinic(res),actorId=actor(res),supplierId=id(b.supplierId),locationId=id(b.locationId),reference=text(b.reference,80),receivedOn=date(b.receivedOn);
  if(!Array.isArray(b.lines)||b.lines.length<1||b.lines.length>100)throw new MedicineStockError('invalid_cart');
  const lines=b.lines.map((v:Record<string,unknown>)=>{if(!v||typeof v!=='object')throw new MedicineStockError('invalid_cart');return{productId:id(v.productId),quantity:num(v.quantity),purchasePrice:price(v.purchasePrice),expiresOn:v.expiresOn?date(v.expiresOn):null,updatePurchasePrice:v.updatePurchasePrice!==false};});
  const result=await tx(c=>replay(c,b.requestKey,{op:'receipt-cart',clinicId,actorId,supplierId,locationId,reference,receivedOn,lines},async()=>{
   const target=await place(c,clinicId,locationId);const [suppliers]=await c.execute<RowDataPacket[]>('SELECT name FROM medicine_suppliers WHERE id=? AND clinic_id=? AND active=1',[supplierId,clinicId]);if(!suppliers.length)throw new MedicineStockError('invalid_supplier');
   const [receipt]=await c.execute<ResultSetHeader>('INSERT INTO medicine_receipts(clinic_id,supplier_id,supplier_name,reference,received_on,location_id,actor_id) VALUES (?,?,?,?,?,?,?)',[clinicId,supplierId,suppliers[0].name,reference,receivedOn,locationId,actorId]);
   for(const line of lines){
    const p=await product(c,line.productId),before=Number(p.qte_prod??0),depotBefore=Number(p.qtedepot??0),quantityBefore=await locationQuantity(c,locationId,line.productId),after=stockRound(before+(target.kind==='pharmacy'?line.quantity:0)),depotAfter=stockRound(depotBefore+(target.kind==='depot'?line.quantity:0));
    if(after>1e12||depotAfter>1e12)throw new MedicineStockError('invalid_quantity');
    const [purchase]=await c.execute<ResultSetHeader>('INSERT INTO tachat(num_fact,code_prod,prix_achat,qte_achat,date_achat,mois_achat,an_achat) VALUES (?,?,?,?,?,MONTH(?),YEAR(?))',[`APP-${receipt.insertId}`,line.productId,line.purchasePrice??0,line.quantity,receivedOn,receivedOn,receivedOn]);
    const [current]=await c.execute<RowDataPacket[]>('SELECT qte_prod FROM tproduit WHERE code_prod=?',[line.productId]);const actual=Number(current[0].qte_prod??0);if(Math.abs(actual-before)>1e-7&&Math.abs(actual-before-line.quantity)>1e-7)throw new MedicineStockError('unexpected_purchase_trigger',409);
    await c.execute('UPDATE tproduit SET qte_prod=?,qtedepot=?,pua=IF(?,?,pua),hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?',[after,depotAfter,line.updatePurchasePrice&&line.purchasePrice!==null&&line.purchasePrice>0,line.purchasePrice,line.productId]);
    const quantityAfter=stockRound(quantityBefore+line.quantity);await setLocationQuantity(c,locationId,line.productId,quantityAfter);
    const movementId=await writeMedicineStockMovement(c,{productId:line.productId,kind:'receipt',pharmacyBefore:before,pharmacyAfter:after,depotBefore,depotAfter,actorId,clinicId,reference,reason:`Approvisionnement ${suppliers[0].name} → ${target.name}`.slice(0,255),purchaseId:purchase.insertId});
    await c.execute('INSERT INTO medicine_receipt_lines(receipt_id,product_id,quantity,purchase_price,expires_on,purchase_id,movement_id) VALUES (?,?,?,?,?,?,?)',[receipt.insertId,line.productId,line.quantity,line.purchasePrice,line.expiresOn,purchase.insertId,movementId]);
    await event(c,{clinicId,productId:line.productId,kind:'receipt',target,quantity:line.quantity,targetBefore:quantityBefore,targetAfter:quantityAfter,movementId,receiptId:receipt.insertId,reference,reason:'Approvisionnement',actorId});
   }return{id:receipt.insertId};
  }));res.status(201).json(result);
 }));
 app.post(base+'/write-offs',m.auth,m.update,wrap(async(req,res)=>{
  const b=req.body??{},clinicId=clinic(res),actorId=actor(res),productId=id(b.productId),locationId=id(b.locationId),quantity=num(b.quantity),category=b.category,reason=text(b.reason,255),reference=text(b.reference??'',120,false);
  if(category!=='expired'&&category!=='damaged')throw new MedicineStockError('invalid_writeoff_category');
  const result=await tx(c=>replay(c,b.requestKey,{op:'writeoff',clinicId,actorId,productId,locationId,quantity,category,reason,reference},async()=>{
   const source=await place(c,clinicId,locationId);
   // Archived products can still require a physical withdrawal from inventory.
   const [products]=await c.execute<RowDataPacket[]>('SELECT code_prod,qte_prod,qtedepot FROM tproduit WHERE code_prod=? FOR UPDATE',[productId]);if(!products.length)throw new MedicineStockError('product_not_found',404);
   const p=products[0],sourceBefore=await locationQuantity(c,locationId,productId);if(sourceBefore<quantity)throw new MedicineStockError('insufficient_stock',409);
   const sourceAfter=stockRound(sourceBefore-quantity),before=Number(p.qte_prod??0),depotBefore=Number(p.qtedepot??0),after=stockRound(before-(source.kind==='pharmacy'?quantity:0)),depotAfter=stockRound(depotBefore-(source.kind==='depot'?quantity:0));
   if(after<0||depotAfter<0)throw new MedicineStockError('stock_inconsistent',409);
   await setLocationQuantity(c,locationId,productId,sourceAfter);await ensureLegacyRemainder(c,productId,after,depotAfter);
   await c.execute('UPDATE tproduit SET qte_prod=?,qtedepot=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?',[after,depotAfter,productId]);
   const kind=category==='expired'?'writeoff_expired':'writeoff_damaged',label=category==='expired'?'Périmé':'Altéré';
   const movementId=await writeMedicineStockMovement(c,{productId,kind,pharmacyBefore:before,pharmacyAfter:after,depotBefore,depotAfter,actorId,clinicId,reference,reason});
   await event(c,{clinicId,productId,kind,source,targetLabel:'Hors stock — '+label,quantity,sourceBefore,sourceAfter,movementId,reference,reason,actorId});
   return{movementId,locationId,productId,quantityBefore:sourceBefore,quantityAfter:sourceAfter,category};
  }));res.status(201).json(result);
 }));
 app.post(base+'/transfers',m.auth,m.create,wrap(async(req,res)=>{
  const b=req.body??{},clinicId=clinic(res),actorId=actor(res),targetId=id(b.targetId),reference=text(b.reference??'',120,false),reason=text(b.reason,255),sourceKey=typeof b.sourceId==='string'&&b.sourceId.startsWith('legacy_')?b.sourceId:id(b.sourceId);
  if(typeof sourceKey==='string'&&!['legacy_pharmacy','legacy_depot'].includes(sourceKey))throw new MedicineStockError('invalid_location');
  if(!Array.isArray(b.lines)||!b.lines.length||b.lines.length>100)throw new MedicineStockError('invalid_cart');const lines=b.lines.map((l:Record<string,unknown>)=>{if(!l||typeof l!=='object')throw new MedicineStockError('invalid_cart');return{productId:id(l.productId),quantity:num(l.quantity)};});
  const result=await tx(c=>replay(c,b.requestKey,{op:'location-transfer',clinicId,actorId,targetId,sourceKey,reference,reason,lines},async()=>{
   const target=await place(c,clinicId,targetId),source=typeof sourceKey==='number'?await place(c,clinicId,sourceKey):undefined;
   if(source&&Number(source.id)===targetId)throw new MedicineStockError('same_location');
   if(!source&&res.locals.auth?.role!=='clinic_admin')throw new MedicineStockError('permission_denied',403);
   const sourceKind=source?.kind??(sourceKey==='legacy_depot'?'depot':'pharmacy');const ids=[];
   for(const l of lines){const p=await product(c,l.productId),before=Number(p.qte_prod??0),depotBefore=Number(p.qtedepot??0),sourceBefore=source?await locationQuantity(c,Number(source.id),l.productId):await legacyAvailable(c,l.productId,sourceKind,sourceKind==='pharmacy'?before:depotBefore),targetBefore=await locationQuantity(c,targetId,l.productId);
    if(sourceBefore<l.quantity)throw new MedicineStockError('insufficient_stock',409);const sourceAfter=stockRound(sourceBefore-l.quantity),targetAfter=stockRound(targetBefore+l.quantity),after=stockRound(before+(target.kind==='pharmacy'?l.quantity:0)-(sourceKind==='pharmacy'?l.quantity:0)),depotAfter=stockRound(depotBefore+(target.kind==='depot'?l.quantity:0)-(sourceKind==='depot'?l.quantity:0));
    if(after<0||depotAfter<0||after>1e12||depotAfter>1e12)throw new MedicineStockError('insufficient_stock',409);
    if(source)await setLocationQuantity(c,Number(source.id),l.productId,sourceAfter);await setLocationQuantity(c,targetId,l.productId,targetAfter);
    await c.execute('UPDATE tproduit SET qte_prod=?,qtedepot=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?',[after,depotAfter,l.productId]);
    const movementId=await writeMedicineStockMovement(c,{productId:l.productId,kind:'location_transfer',pharmacyBefore:before,pharmacyAfter:after,depotBefore,depotAfter,actorId,clinicId,reference,reason});ids.push(movementId);
    await event(c,{clinicId,productId:l.productId,kind:source?'transfer':'legacy_allocation',source,target,sourceLabel:source?.name??(sourceKind==='depot'?'Dépôt historique non affecté':'Pharmacie historique non affectée'),quantity:l.quantity,sourceBefore,sourceAfter,targetBefore,targetAfter,movementId,reference,reason,actorId});
   }return{movementIds:ids};
  }));res.status(201).json(result);
 }));
}
