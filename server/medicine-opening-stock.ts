import type { PoolConnection } from 'mysql2/promise';
import type { RowDataPacket,ResultSetHeader } from 'mysql2';
import pool from './database.js';
import { lockMedicineStock,MedicineStockError,stockRound,writeMedicineStockMovement } from './medicine-stock.js';
import { setLocationQuantity } from './medicine-locations.js';

export type OpeningStockResult={clinicId:number;depotId:number;pharmacyId:number;depotProducts:number;pharmacyProducts:number;depotQuantity:number;pharmacyQuantity:number;alreadyInitialized:boolean};

async function openingPlace(c:PoolConnection,clinicId:number,actorId:number,name:string,kind:'depot'|'pharmacy'){
 const [rows]=await c.execute<RowDataPacket[]>('SELECT * FROM medicine_locations WHERE clinic_id=? AND name=? FOR UPDATE',[clinicId,name]);
 if(rows.length){if(rows[0].kind!==kind||!rows[0].active)throw new MedicineStockError('opening_location_conflict',409);return Number(rows[0].id);}
 const [defaults]=await c.execute<RowDataPacket[]>("SELECT id FROM medicine_locations WHERE clinic_id=? AND kind='pharmacy' AND active=1 AND is_default=1",[clinicId]);
 const [result]=await c.execute<ResultSetHeader>('INSERT INTO medicine_locations(clinic_id,name,kind,is_default) VALUES (?,?,?,?)',[clinicId,name,kind,kind==='pharmacy'&&!defaults.length]);
 await c.execute('INSERT INTO medicine_location_config_events(clinic_id,actor_id,kind,record_id,payload) VALUES (?,?,?,?,?)',[clinicId,actorId,'locations',result.insertId,JSON.stringify({operation:'opening_stock',name,kind})]);
 return result.insertId;
}

// One global source inventory may be claimed once, never copied into every clinic.
export async function initializeOpeningStock(clinicId:number,actorId=0):Promise<OpeningStockResult>{
 const c=await pool.getConnection();
 try{
  await c.beginTransaction();await lockMedicineStock(c);
  const [imports]=await c.execute<RowDataPacket[]>('SELECT clinic_id,result_json FROM medicine_opening_imports WHERE id=1 FOR UPDATE');
  if(imports.length){if(Number(imports[0].clinic_id)!==clinicId)throw new MedicineStockError('opening_stock_already_assigned',409);const saved=typeof imports[0].result_json==='string'?JSON.parse(imports[0].result_json):imports[0].result_json;await c.commit();return {...saved,alreadyInitialized:true};}
  const [clinics]=await c.execute<RowDataPacket[]>("SELECT id FROM clinics WHERE id=? AND status='active'",[clinicId]);if(!clinics.length)throw new MedicineStockError('clinic_not_found',404);
  const [products]=await c.query<RowDataPacket[]>('SELECT code_prod,COALESCE(qte_prod,0) AS pharmacy,COALESCE(qtedepot,0) AS depot FROM tproduit ORDER BY code_prod FOR UPDATE');
  const [allocated]=await c.query<RowDataPacket[]>('SELECT b.product_id,l.kind,SUM(b.quantity) AS quantity FROM medicine_location_balances b JOIN medicine_locations l ON l.id=b.location_id GROUP BY b.product_id,l.kind');
  const amounts=new Map(allocated.map(r=>[`${r.product_id}:${r.kind}`,Number(r.quantity)]));
  const pending=products.map(p=>({code_prod:Number(p.code_prod),pharmacy:Number(p.pharmacy),depot:Number(p.depot),pharmacyAvailable:stockRound(Number(p.pharmacy)-(amounts.get(`${p.code_prod}:pharmacy`)??0)),depotAvailable:stockRound(Number(p.depot)-(amounts.get(`${p.code_prod}:depot`)??0))}));
  if(pending.some(p=>!Number.isFinite(p.pharmacyAvailable)||!Number.isFinite(p.depotAvailable)||p.pharmacyAvailable<0||p.depotAvailable<0))throw new MedicineStockError('opening_stock_inconsistent',409);
  const depotId=await openingPlace(c,clinicId,actorId,'Dépôt 1','depot'),pharmacyId=await openingPlace(c,clinicId,actorId,'Pharmacie 1','pharmacy');
  const result:OpeningStockResult={clinicId,depotId,pharmacyId,depotProducts:0,pharmacyProducts:0,depotQuantity:0,pharmacyQuantity:0,alreadyInitialized:false};
  for(const p of pending){for(const kind of ['depot','pharmacy'] as const){
   const quantity=kind==='depot'?p.depotAvailable:p.pharmacyAvailable;if(quantity<=0)continue;
   const locationId=kind==='depot'?depotId:pharmacyId,name=kind==='depot'?'Dépôt 1':'Pharmacie 1';
   const [balances]=await c.execute<RowDataPacket[]>('SELECT quantity FROM medicine_location_balances WHERE location_id=? AND product_id=?',[locationId,p.code_prod]);const before=Number(balances[0]?.quantity??0),after=stockRound(before+quantity);
   await setLocationQuantity(c,locationId,Number(p.code_prod),after);
   const movementId=await writeMedicineStockMovement(c,{productId:Number(p.code_prod),kind:'opening_balance',pharmacyBefore:Number(p.pharmacy),pharmacyAfter:Number(p.pharmacy),depotBefore:Number(p.depot),depotAfter:Number(p.depot),actorId,clinicId,reference:'STOCK-INITIAL',reason:`Reprise du stock historique non affecté vers ${name}`});
   await c.execute('INSERT INTO medicine_location_events(clinic_id,product_id,kind,target_id,source_label,target_label,quantity,source_before,source_after,target_before,target_after,movement_id,reference,reason,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[clinicId,p.code_prod,'opening_balance',locationId,kind==='depot'?'Dépôt historique non affecté':'Pharmacie historique non affectée',name,quantity,quantity,0,before,after,movementId,'STOCK-INITIAL','Reprise initiale des quantités existantes, sans nouvel achat',actorId]);
   if(kind==='depot'){result.depotProducts++;result.depotQuantity=stockRound(result.depotQuantity+quantity);}else{result.pharmacyProducts++;result.pharmacyQuantity=stockRound(result.pharmacyQuantity+quantity);}
  }}
  await c.execute('INSERT INTO medicine_opening_imports(id,clinic_id,actor_id,result_json) VALUES (1,?,?,?)',[clinicId,actorId||null,JSON.stringify(result)]);
  await c.commit();return result;
 }catch(e){await c.rollback();throw e;}finally{c.release();}
}
