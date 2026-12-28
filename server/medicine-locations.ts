import type { Pool,PoolConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import { MedicineStockError,stockRound } from './medicine-stock.js';

export async function legacyAvailable(db:Pool|PoolConnection,productId:number,kind:'pharmacy'|'depot',total:number){
  const [rows]=await db.execute<RowDataPacket[]>(`SELECT COALESCE(SUM(b.quantity),0) AS allocated FROM medicine_location_balances b INNER JOIN medicine_locations l ON l.id=b.location_id WHERE b.product_id=? AND l.kind=?`,[productId,kind]);
  return stockRound(total-Number(rows[0].allocated));
}
export async function ensureLegacyRemainder(db:PoolConnection,productId:number,pharmacy:number,depot:number){
  if(await legacyAvailable(db,productId,'pharmacy',pharmacy)<-1e-8||await legacyAvailable(db,productId,'depot',depot)<-1e-8)throw new MedicineStockError('allocated_stock_protected',409);
}
export async function deliveryLocation(db:Pool|PoolConnection,clinicId:number,requested?:unknown){
  if(requested!==undefined&&requested!==null&&requested!==''){
    const id=Number(requested);if(!Number.isSafeInteger(id)||id<1)throw new MedicineStockError('invalid_location');
    const [rows]=await db.execute<RowDataPacket[]>("SELECT * FROM medicine_locations WHERE id=? AND clinic_id=? AND kind='pharmacy' AND active=1",[id,clinicId]);
    if(!rows.length)throw new MedicineStockError('invalid_location',403);return rows[0];
  }
  const [rows]=await db.execute<RowDataPacket[]>("SELECT * FROM medicine_locations WHERE clinic_id=? AND kind='pharmacy' AND active=1 ORDER BY is_default DESC,id LIMIT 1",[clinicId]);return rows[0]??null;
}
export async function locationQuantity(db:Pool|PoolConnection,locationId:number,productId:number){const [rows]=await db.execute<RowDataPacket[]>('SELECT quantity FROM medicine_location_balances WHERE location_id=? AND product_id=?',[locationId,productId]);return Number(rows[0]?.quantity??0);}
export async function setLocationQuantity(db:PoolConnection,locationId:number,productId:number,quantity:number){if(quantity<0||quantity>1e12||!Number.isFinite(quantity))throw new MedicineStockError('insufficient_stock',409);await db.execute('INSERT INTO medicine_location_balances(location_id,product_id,quantity) VALUES (?,?,?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity)',[locationId,productId,stockRound(quantity)]);}
