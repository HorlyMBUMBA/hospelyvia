import type { Express,RequestHandler,Request,Response } from "express";
import type { RowDataPacket,ResultSetHeader } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { createHash } from "node:crypto";
import pool from "./database.js";
import { ensureLegacyRemainder,legacyAvailable } from "./medicine-locations.js";
import { readMedicinePrices } from "./medicine-pricing.js";
import { MedicineStockError,lockMedicineStock,stockRound,writeMedicineStockMovement } from "./medicine-stock.js";
import { medicineMovementKinds,type MedicineMovementKind,type MedicineProductInput,type MedicineHistoryRow } from "../shared/medicine-stock.js";

const positiveId=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw new MedicineStockError('invalid_input');return n;};
const str=(v:unknown,max:number,required=false)=>{if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))throw new MedicineStockError('invalid_input');return v.trim();};
const amount=(v:unknown,max=1e9)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)throw new MedicineStockError('invalid_input');return v;};
const date=(v:unknown)=>{const value=str(v,10,true);if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new MedicineStockError('invalid_date');return value;};
const parseJson=(v:unknown)=>typeof v==='string'?JSON.parse(v):v;
const wrap=(fn:(req:Request,res:Response)=>Promise<void>):RequestHandler=>async(req,res,next)=>{try{await fn(req,res);}catch(error){if(error instanceof MedicineStockError)res.status(error.status).json({error:{code:error.code}});else if(['ER_DUP_ENTRY','ER_TRUNCATED_WRONG_VALUE_FOR_FIELD','ER_WARN_DATA_OUT_OF_RANGE','ER_DATA_TOO_LONG'].includes((error as {code?:string}).code??''))res.status(400).json({error:{code:'invalid_catalog_value'}});else next(error);}};
async function transaction<T>(operation:(connection:PoolConnection)=>Promise<T>){const connection=await pool.getConnection();try{await connection.beginTransaction();await lockMedicineStock(connection);const value=await operation(connection);await connection.commit();return value;}catch(error){await connection.rollback();throw error;}finally{connection.release();}}
async function actor(res:Response){const id=Number(res.locals.auth?.sub);if(!Number.isSafeInteger(id)||id<1)throw new MedicineStockError('unauthenticated',401);return id;}
function clinic(res:Response){return positiveId(res.locals.auth?.clinicId);}

async function replay(connection:PoolConnection,key:unknown,payload:unknown,perform:()=>Promise<unknown>){const requestKey=str(key,80,true),fingerprint=createHash('sha256').update(JSON.stringify(payload)).digest('hex');const [rows]=await connection.execute<RowDataPacket[]>("SELECT fingerprint,result_json FROM medicine_stock_requests WHERE request_key=?",[requestKey]);if(rows.length){if(rows[0].fingerprint!==fingerprint)throw new MedicineStockError('request_conflict',409);return parseJson(rows[0].result_json);}const result=await perform();await connection.execute("INSERT INTO medicine_stock_requests(request_key,fingerprint,result_json) VALUES (?,?,?)",[requestKey,fingerprint,JSON.stringify(result)]);return result;}

async function stockData(admin:boolean){
  const [rows]=await pool.query<RowDataPacket[]>(`SELECT p.*,(COALESCE(p.qte_prod,0)-(SELECT COALESCE(SUM(b.quantity),0) FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id WHERE b.product_id=p.code_prod AND l.kind='pharmacy')) AS available_pharmacy,(COALESCE(p.qtedepot,0)-(SELECT COALESCE(SUM(b.quantity),0) FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id WHERE b.product_id=p.code_prod AND l.kind='depot')) AS available_depot,CAST(p.Barcode AS CHAR) AS barcodeText,f.nom_four AS familyName,DATE_FORMAT(p.date_exp,'%Y-%m-%d') AS expiresOn,p.date_exp<CURRENT_DATE AS expired FROM tproduit p LEFT JOIN tfamille f ON f.code_four=p.code_four WHERE p.lib_prod IS NOT NULL AND TRIM(p.lib_prod)<>'' ORDER BY p.lib_prod,p.code_prod`);
  const pricing=admin?await readMedicinePrices(pool):[];
  const prices=new Map(pricing.map(p=>[p.id,p.unitPrice]));
  const costs=new Map(pricing.map(p=>{const value=p.purchasePrice!==null&&p.exchangeRate!==null&&p.purchasePrice>=0&&p.exchangeRate>0?p.purchasePrice*p.exchangeRate:null;return[p.id,value!==null&&Number.isFinite(value)?stockRound(value):null] as const;}));
  const products=rows.map(p=>({id:Number(p.code_prod),name:String(p.lib_prod),packaging:p.emb_prod??null,family:p.code_four??null,familyName:p.familyName??null,category:p.categorieProd??null,barcode:String(p.hospelyvia_barcode??p.barcodeText??'0'),pharmacy:Number(p.available_pharmacy??0),depot:Number(p.available_depot??0),alert:Number(p.qte_alertprod??0),expiresOn:p.expiresOn??null,expired:Boolean(p.expired),low:Number(p.available_pharmacy??0)<=Number(p.qte_alertprod??0),active:Boolean(p.hospelyvia_active),version:Number(p.hospelyvia_version),unitPrice:admin?prices.get(Number(p.code_prod))??null:null,...(admin?{purchasePrice:p.pua==null?null:Number(p.pua),purchasePriceCdf:costs.get(Number(p.code_prod))??null,retailMargin:p.marge_det==null?null:Number(p.marge_det)}:{})}));
  if(!admin)return {sharedStock:true,products};
  const [families]=await pool.query<RowDataPacket[]>("SELECT code_four AS code,nom_four AS name FROM tfamille ORDER BY nom_four");
  const [rates]=await pool.query<RowDataPacket[]>("SELECT num_taux AS id,DATE_FORMAT(date_taux,'%Y-%m-%d') AS date,taux AS rate FROM tdevise_taux ORDER BY date_taux DESC,num_taux DESC LIMIT 200");
  return {sharedStock:true,products,families,rates:rates.map(r=>({id:Number(r.id),date:String(r.date),rate:Number(r.rate)}))};
}

function productInput(body:Record<string,unknown>):MedicineProductInput{
  if(['stock','pharmacy','depot','qte_prod','qtedepot'].some(key=>key in body))throw new MedicineStockError('stock_movement_required');
  const name=str(body.name,100,true),packaging=str(body.packaging??'',10),family=str(body.family,10,true),category=str(body.category??'',10),barcode=str(body.barcode??'0',18,true);
  if(!/^\d{1,18}$/.test(barcode)||typeof body.active!=='boolean')throw new MedicineStockError('invalid_input');
  return{name,packaging,family,category,barcode,alert:amount(body.alert),expiresOn:body.expiresOn?date(body.expiresOn):null,purchasePrice:body.purchasePrice==null?null:amount(body.purchasePrice),retailMargin:amount(body.retailMargin,1000),active:body.active};
}

export function registerMedicineStockRoutes(app:Express,middleware:{auth:RequestHandler;stockRead:RequestHandler;read:RequestHandler;create:RequestHandler;update:RequestHandler;remove:RequestHandler}){
  const base='/api/clinic/medicines';
  app.get('/api/pharmacy/stock',middleware.auth,middleware.stockRead,wrap(async(_req,res)=>{res.set('Cache-Control','private, no-store').json(await stockData(false));}));
  app.get(base,middleware.auth,middleware.read,wrap(async(_req,res)=>{res.set('Cache-Control','private, no-store').json(await stockData(true));}));
  app.patch(base+'/products/:id/alert',middleware.auth,middleware.update,wrap(async(req,res)=>{
    const productId=positiveId(req.params.id),alert=amount(req.body?.alert),version=positiveId(req.body?.version),actorId=await actor(res);
    await transaction(async connection=>{const [rows]=await connection.execute<RowDataPacket[]>('SELECT qte_alertprod,hospelyvia_version FROM tproduit WHERE code_prod=? FOR UPDATE',[productId]);if(!rows.length)throw new MedicineStockError('product_not_found',404);if(Number(rows[0].hospelyvia_version)!==version)throw new MedicineStockError('product_changed',409);await connection.execute('UPDATE tproduit SET qte_alertprod=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?',[alert,productId]);await connection.execute('INSERT INTO medicine_product_events(product_id,actor_id,previous_json,current_json) VALUES (?,?,?,?)',[productId,actorId,JSON.stringify({alert:Number(rows[0].qte_alertprod),version}),JSON.stringify({alert,version:version+1})]);});res.json({saved:true,version:version+1});
  }));
  app.patch(base+'/products/:id/status',middleware.auth,middleware.remove,wrap(async(req,res)=>{
    const productId=positiveId(req.params.id),actorId=await actor(res);if(typeof req.body?.active!=='boolean')throw new MedicineStockError('invalid_input');
    await transaction(async connection=>{const [rows]=await connection.execute<RowDataPacket[]>("SELECT *,CAST(Barcode AS CHAR) AS Barcode FROM tproduit WHERE code_prod=? FOR UPDATE",[productId]);if(!rows.length)throw new MedicineStockError('product_not_found',404);if(Number(req.body.version)!==Number(rows[0].hospelyvia_version))throw new MedicineStockError('product_changed',409);await connection.execute("UPDATE tproduit SET hospelyvia_active=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?",[req.body.active,productId]);await connection.execute("INSERT INTO medicine_product_events(product_id,actor_id,previous_json,current_json) VALUES (?,?,?,?)",[productId,actorId,JSON.stringify(rows[0]),JSON.stringify({active:req.body.active})]);});res.json({saved:true});
  }));
  for(const method of ['post','put'] as const)app[method](base+'/products'+(method==='put'?'/:id':''),middleware.auth,method==='post'?middleware.create:middleware.update,wrap(async(req,res)=>{
    const productId=method==='put'?positiveId(req.params.id):null,input=productInput(req.body??{}),actorId=await actor(res);
    const result=await transaction(async connection=>{
      const [family]=await connection.execute<RowDataPacket[]>("SELECT code_four FROM tfamille WHERE code_four=?",[input.family]);if(!family.length)throw new MedicineStockError('invalid_family');
      const [before]=productId?await connection.execute<RowDataPacket[]>("SELECT *,CAST(Barcode AS CHAR) AS Barcode FROM tproduit WHERE code_prod=? FOR UPDATE",[productId]):[[]];
      if(productId&&!before.length)throw new MedicineStockError('product_not_found',404);
      if(productId&&Number(req.body?.version)!==Number(before[0].hospelyvia_version))throw new MedicineStockError('product_changed',409);
      const values=[input.name,input.packaging||null,input.family,input.category||null,input.barcode,input.alert,input.expiresOn,input.purchasePrice,input.retailMargin,input.active,input.barcode];
      let id=productId;
      if(id)await connection.execute("UPDATE tproduit SET lib_prod=?,emb_prod=?,code_four=?,categorieProd=?,Barcode=?,qte_alertprod=?,date_exp=?,pua=?,marge_det=?,hospelyvia_active=?,hospelyvia_barcode=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?",[...values,id]);
      else{const [insert]=await connection.execute<ResultSetHeader>("INSERT INTO tproduit(lib_prod,emb_prod,code_four,categorieProd,Barcode,qte_alertprod,date_exp,pua,marge_det,hospelyvia_active,hospelyvia_barcode,qte_prod,qtedepot,qte_initiale,qteInitialDep) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,0,0,0)",values);id=insert.insertId;await connection.execute("INSERT INTO medicine_stock_baselines(product_id,pharmacy,depot) VALUES (?,0,0)",[id]);}
      await connection.execute("INSERT INTO medicine_product_events(product_id,actor_id,previous_json,current_json) VALUES (?,?,?,?)",[id,actorId,before[0]?JSON.stringify(before[0]):null,JSON.stringify(input)]);return{id};
    });res.status(method==='post'?201:200).json(result);
  }));
  app.post(base+'/movements',middleware.auth,middleware.create,wrap(async(req,res)=>{
    const b=req.body??{},productId=positiveId(b.productId),kind=str(b.kind,40,true) as MedicineMovementKind,quantity=amount(b.quantity),reason=str(b.reason,255,true),reference=str(b.reference??'',120),actorId=await actor(res);
    if(!medicineMovementKinds.some(value=>value===kind)||(!kind.startsWith('adjust_')&&quantity<=0)||Math.abs(quantity*1000-Math.round(quantity*1000))>0.00001)throw new MedicineStockError('invalid_input');
    const purchasePrice=kind==='receipt'&&b.purchasePrice!=null&&b.purchasePrice!==''?amount(b.purchasePrice):null;if(kind==='receipt'&&reference.length>20)throw new MedicineStockError('purchase_reference_too_long');
    const updatePurchasePrice=b.updatePurchasePrice===true,location=b.location??'pharmacy';if(location!=='pharmacy'&&location!=='depot')throw new MedicineStockError('invalid_input');
    const result=await transaction(connection=>replay(connection,b.requestKey,{op:'move',actorId,productId,kind,quantity,reason,reference,purchasePrice,updatePurchasePrice,location},async()=>{
      const [rows]=await connection.execute<RowDataPacket[]>("SELECT *,CAST(Barcode AS CHAR) AS Barcode FROM tproduit WHERE code_prod=? FOR UPDATE",[productId]);if(!rows.length)throw new MedicineStockError('product_not_found',404);const p=rows[0];
      if(!p.hospelyvia_active&&!kind.startsWith('adjust_'))throw new MedicineStockError('product_inactive',409);
      const before=Number(p.qte_prod??0),depotBefore=Number(p.qtedepot??0);let after=before,depotAfter=depotBefore;
      if(kind==='receipt'||kind==='return'){if(location==='depot')depotAfter+=quantity;else after+=quantity;}
      if(kind==='issue'||kind==='supplier_return'){if(location==='depot')depotAfter-=quantity;else after-=quantity;}
      if(kind==='adjust_pharmacy')after=stockRound(quantity+before-await legacyAvailable(connection,productId,'pharmacy',before));if(kind==='adjust_depot')depotAfter=stockRound(quantity+depotBefore-await legacyAvailable(connection,productId,'depot',depotBefore));
      if(kind==='transfer_to_depot'){after-=quantity;depotAfter+=quantity;}
      if(kind==='transfer_to_pharmacy'){after+=quantity;depotAfter-=quantity;}
      after=stockRound(after);depotAfter=stockRound(depotAfter);
      if(!Number.isFinite(after)||!Number.isFinite(depotAfter)||after<0||depotAfter<0)throw new MedicineStockError('insufficient_stock',409);
      if(after>1e12||depotAfter>1e12)throw new MedicineStockError('invalid_input');
      if(after===before&&depotAfter===depotBefore)throw new MedicineStockError('unchanged_inventory');
      await ensureLegacyRemainder(connection,productId,after,depotAfter);
      let purchaseId:number|undefined;
      if(kind==='receipt'){
        const price=(await readMedicinePrices(connection,productId))[0];const [purchase]=await connection.execute<ResultSetHeader>(`INSERT INTO tachat(num_fact,code_prod,prix_achat,pa_cdf,qte_achat,puvusd,puvcdf,date_achat,mois_achat,an_achat) VALUES (?,?,?,?,?,?,?,CURRENT_DATE,MONTH(CURRENT_DATE),YEAR(CURRENT_DATE))`,[reference||'ENTREE',productId,purchasePrice??0,(purchasePrice??0)*(price?.exchangeRate??0),quantity,purchasePrice!*Number(p.marge_det??0),purchasePrice!*Number(p.marge_det??0)*(price?.exchangeRate??0)]);purchaseId=purchase.insertId;
        const [current]=await connection.execute<RowDataPacket[]>("SELECT qte_prod FROM tproduit WHERE code_prod=?",[productId]);const actual=Number(current[0].qte_prod??0);
        // Legacy tachat triggers already increment the stock. Without such a trigger, update once below.
        if(Math.abs(actual-before)>0.0000001&&Math.abs(actual-(before+quantity))>0.0000001)throw new MedicineStockError('unexpected_purchase_trigger',409);
      }
      await connection.execute("UPDATE tproduit SET qte_prod=?,qtedepot=?,pua=IF(?, ?,pua),hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?",[after,depotAfter,kind==='receipt'&&updatePurchasePrice&&purchasePrice!==null&&purchasePrice>0,purchasePrice,productId]);
      const id=await writeMedicineStockMovement(connection,{productId,kind,pharmacyBefore:before,pharmacyAfter:after,depotBefore,depotAfter,actorId,clinicId:clinic(res),reason,reference,purchaseId});return{id,pharmacy:after,depot:depotAfter};
    }));res.status(201).json(result);
  }));
  app.post(base+'/movements/:id/reverse',middleware.auth,middleware.remove,wrap(async(req,res)=>{
    const id=positiveId(req.params.id),reason=str(req.body?.reason,255,true),actorId=await actor(res);
    const result=await transaction(connection=>replay(connection,req.body?.requestKey,{op:'reverse',actorId,id,reason},async()=>{
      const [rows]=await connection.execute<RowDataPacket[]>("SELECT * FROM medicine_stock_movements WHERE id=? FOR UPDATE",[id]);if(!rows.length)throw new MedicineStockError('movement_not_found',404);const original=rows[0];if(original.clinic_id!==null&&Number(original.clinic_id)!==clinic(res))throw new MedicineStockError('permission_denied',403);
      const [located]=await connection.execute<RowDataPacket[]>('SELECT id FROM medicine_location_events WHERE movement_id=? LIMIT 1',[id]);if(located.length)throw new MedicineStockError('located_movement_not_reversible',409);
      if(original.delivery_event_id!==null||original.reverses_id!==null)throw new MedicineStockError('movement_not_reversible',409);
      const [reversed]=await connection.execute<RowDataPacket[]>("SELECT id FROM medicine_stock_movements WHERE reverses_id=?",[id]);if(reversed.length)throw new MedicineStockError('movement_already_reversed',409);
      const [products]=await connection.execute<RowDataPacket[]>("SELECT COALESCE(qte_prod,0) AS pharmacy,COALESCE(qtedepot,0) AS depot FROM tproduit WHERE code_prod=? FOR UPDATE",[original.product_id]);const before=Number(products[0].pharmacy),depotBefore=Number(products[0].depot);
      const [latest]=await connection.execute<RowDataPacket[]>("SELECT MAX(id) AS id FROM medicine_stock_movements WHERE product_id=?",[original.product_id]);
      if(Number(latest[0].id)!==id||Math.abs(before-Number(original.pharmacy_after))>1e-8||Math.abs(depotBefore-Number(original.depot_after))>1e-8)throw new MedicineStockError('movement_not_latest',409);
      const after=stockRound(before-Number(original.pharmacy_delta)),depotAfter=stockRound(depotBefore-Number(original.depot_delta));if(after<0||depotAfter<0)throw new MedicineStockError('insufficient_stock',409);
      await ensureLegacyRemainder(connection,Number(original.product_id),after,depotAfter);
      await connection.execute("UPDATE tproduit SET qte_prod=?,qtedepot=?,hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?",[after,depotAfter,original.product_id]);
      const commercialKind=original.kind==='receipt'?'supplier_return':original.kind==='supplier_return'?'receipt':original.kind==='return'?'delivered':undefined;
      const reversalId=await writeMedicineStockMovement(connection,{productId:Number(original.product_id),kind:'reversal',pharmacyBefore:before,pharmacyAfter:after,depotBefore,depotAfter,actorId,clinicId:clinic(res),reason,reference:`Annulation mouvement #${id}`,reversesId:id,commercialKind});return{id:reversalId,pharmacy:after,depot:depotAfter};
    }));res.json(result);
  }));
  app.post(base+'/rates',middleware.auth,middleware.update,wrap(async(req,res)=>{
    const rate=amount(req.body?.rate),on=date(req.body?.date),actorId=await actor(res);if(rate<=0)throw new MedicineStockError('invalid_input');
    const result=await transaction(connection=>replay(connection,req.body?.requestKey,{op:'rate',actorId,rate,on},async()=>{const [r]=await connection.execute<ResultSetHeader>("INSERT INTO tdevise_taux(date_taux,taux) VALUES (?,?)",[on,rate]);await connection.execute("INSERT INTO medicine_rate_events(rate_id,actor_id) VALUES (?,?)",[r.insertId,actorId]);return{id:r.insertId};}));res.status(201).json(result);
  }));

  app.get(base+'/history',middleware.auth,middleware.read,wrap(async(req,res)=>{
    const source=typeof req.query.source==='string'?req.query.source:'journal';if(!['journal','purchases','synthesis','deliveries','changes'].includes(source))throw new MedicineStockError('invalid_input');
    const productId=req.query.productId?positiveId(req.query.productId):null,page=req.query.page?positiveId(req.query.page):1;if(page>200)throw new MedicineStockError('invalid_input');
    const from=req.query.from?date(req.query.from):null,to=req.query.to?date(req.query.to):null;if(Boolean(from)!==Boolean(to)||(from&&to&&from>to))throw new MedicineStockError('invalid_date');
    const pageSize=50,limit=page*pageSize;let total=0;const collected:MedicineHistoryRow[]=[];
    async function collect(sql:string,countSql:string,params:unknown[],map:(r:RowDataPacket)=>MedicineHistoryRow){const [[rows],[counts]]=await Promise.all([pool.query<RowDataPacket[]>(sql+` LIMIT ${limit}`,params),pool.query<RowDataPacket[]>(countSql,params)]);total+=Number(counts[0].count);collected.push(...rows.map(map));}
    const dates=(field:string)=>from?` AND ${field} BETWEEN ? AND ?`:'';const params=(prefix:unknown[]=[])=>[...prefix,...(productId?[productId]:[]),...(from?[from,to]:[])];
    const common=(r:RowDataPacket):MedicineHistoryRow=>({id:String(r.key),productId:Number(r.productId),name:String(r.name??`Produit #${r.productId}`),kind:String(r.kind),date:String(r.date),quantity:Number(r.quantity??0),pharmacyDelta:r.pharmacyDelta==null?null:Number(r.pharmacyDelta),depotDelta:r.depotDelta==null?null:Number(r.depotDelta),pharmacyBefore:r.pharmacyBefore==null?null:Number(r.pharmacyBefore),pharmacyAfter:r.pharmacyAfter==null?null:Number(r.pharmacyAfter),depotBefore:r.depotBefore==null?null:Number(r.depotBefore),depotAfter:r.depotAfter==null?null:Number(r.depotAfter),reference:String(r.reference??''),reason:String(r.reason??''),actor:r.actor??null,clinic:r.clinic??null,canReverse:Boolean(r.canReverse),movementId:r.movementId==null?null:Number(r.movementId)});
    if(source==='journal'){
      const where=` WHERE 1=1${productId?' AND m.product_id=?':''}${dates('m.occurred_on')}`;
      const joins=' FROM medicine_stock_movements m LEFT JOIN tproduit p ON p.code_prod=m.product_id LEFT JOIN users u ON u.id=m.actor_id LEFT JOIN clinics c ON c.id=m.clinic_id';
      await collect(`SELECT CONCAT('M-',m.id) AS \`key\`,m.product_id AS productId,p.lib_prod AS name,m.kind,DATE_FORMAT(m.occurred_on,'%Y-%m-%d') AS date,GREATEST(ABS(m.pharmacy_delta),ABS(m.depot_delta)) AS quantity,m.pharmacy_delta AS pharmacyDelta,m.depot_delta AS depotDelta,m.pharmacy_before AS pharmacyBefore,m.pharmacy_after AS pharmacyAfter,m.depot_before AS depotBefore,m.depot_after AS depotAfter,m.reference,m.reason,u.name AS actor,c.name AS clinic,m.id AS movementId,(m.delivery_event_id IS NULL AND m.reverses_id IS NULL AND NOT EXISTS(SELECT 1 FROM medicine_location_events loc WHERE loc.movement_id=m.id) AND NOT EXISTS(SELECT 1 FROM medicine_stock_movements rev WHERE rev.reverses_id=m.id) AND m.id=(SELECT MAX(last.id) FROM medicine_stock_movements last WHERE last.product_id=m.product_id)) AS canReverse`+joins+where+' ORDER BY m.occurred_on DESC,m.id DESC','SELECT COUNT(*) AS count'+joins+where,params(),common);
    }
    if(source==='journal'||source==='purchases'){
      const where=` WHERE 1=1${source==='journal'?' AND NOT EXISTS(SELECT 1 FROM medicine_stock_movements m WHERE m.purchase_id=a.num_acha)':''}${productId?' AND a.code_prod=?':''}${dates('a.date_achat')}`;const joins=' FROM tachat a LEFT JOIN tproduit p ON p.code_prod=a.code_prod';
      await collect(`SELECT CONCAT('A-',a.num_acha) AS \`key\`,a.code_prod AS productId,p.lib_prod AS name,'legacy_purchase' AS kind,DATE_FORMAT(a.date_achat,'%Y-%m-%d') AS date,a.qte_achat AS quantity,a.qte_achat AS pharmacyDelta,a.num_fact AS reference`+joins+where+' ORDER BY a.date_achat DESC,a.num_acha DESC','SELECT COUNT(*) AS count'+joins+where,params(),common);
    }
    if(source==='journal'||source==='deliveries'){
      const where=` WHERE 1=1${source==='journal'?' AND NOT EXISTS(SELECT 1 FROM medicine_stock_movements m WHERE m.delivery_event_id=e.id)':''}${productId?' AND COALESCE(e.delivered_product_id,e.prescribed_product_id)=?':''}${dates('DATE(e.created_at)')}`;const joins=' FROM pharmacy_delivery_events e LEFT JOIN users u ON u.id=e.performed_by_user_id LEFT JOIN clinics c ON c.id=e.clinic_id';
      await collect(`SELECT CONCAT('D-',e.id) AS \`key\`,COALESCE(e.delivered_product_id,e.prescribed_product_id) AS productId,COALESCE(e.delivered_product_name,e.prescribed_product_name) AS name,e.event_type AS kind,DATE_FORMAT(e.created_at,'%Y-%m-%d') AS date,e.quantity,e.stock_before AS pharmacyBefore,e.stock_after AS pharmacyAfter,IF(e.stock_after IS NULL,0,e.stock_after-e.stock_before) AS pharmacyDelta,e.order_number AS reference,e.reason,u.name AS actor,c.name AS clinic`+joins+where+' ORDER BY e.created_at DESC,e.id DESC','SELECT COUNT(*) AS count'+joins+where,params(),common);
    }
    if(source==='synthesis'){
      const where=` WHERE 1=1${productId?' AND s.code_prod=?':''}${dates('s.date_mvt')}`;const joins=' FROM tsynthese s LEFT JOIN tproduit p ON p.code_prod=s.code_prod';
      await collect(`SELECT CONCAT('S-',s.code_mvt) AS \`key\`,s.code_prod AS productId,p.lib_prod AS name,'legacy_synthesis' AS kind,DATE_FORMAT(s.date_mvt,'%Y-%m-%d') AS date,s.qte_stock AS pharmacyAfter,(s.qte_entree+s.qretour_vendue-s.qte_vendue-s.qretour_entree) AS pharmacyDelta,CONCAT('Entrées ',s.qte_entree,' · Livraisons ',s.qte_vendue,' · Retours fournisseur ',s.qretour_entree,' · Retours stock ',s.qretour_vendue) AS reason`+joins+where+' ORDER BY s.date_mvt DESC,s.code_mvt DESC','SELECT COUNT(*) AS count'+joins+where,params(),common);
    }
    if(source==='changes'){
      const where=` WHERE 1=1${productId?' AND m.product_id=?':''}${dates('DATE(m.created_at)')}`;const joins=' FROM medicine_product_events m LEFT JOIN tproduit p ON p.code_prod=m.product_id LEFT JOIN users u ON u.id=m.actor_id';
      await collect(`SELECT CONCAT('C-',m.id) AS \`key\`,m.product_id AS productId,p.lib_prod AS name,'product_edit' AS kind,DATE_FORMAT(m.created_at,'%Y-%m-%d') AS date,'Modification du catalogue (audit conservé)' AS reason,u.name AS actor`+joins+where+' ORDER BY m.created_at DESC,m.id DESC','SELECT COUNT(*) AS count'+joins+where,params(),common);
    }
    collected.sort((a,b)=>b.date.localeCompare(a.date)||Number(b.id.split('-')[1])-Number(a.id.split('-')[1])||a.id.localeCompare(b.id));
    res.set('Cache-Control','private, no-store').json({rows:collected.slice((page-1)*pageSize,page*pageSize),total,page,pageSize});
  }));
}
