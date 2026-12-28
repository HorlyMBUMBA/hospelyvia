import type { PoolConnection } from "mysql2/promise";
import type { ResultSetHeader,RowDataPacket } from "mysql2";

export class MedicineStockError extends Error{constructor(public code:string,public status=400){super(code);}}
export const stockRound=(value:number)=>Math.round(value*1e8)/1e8;
export async function lockMedicineStock(connection:PoolConnection){await connection.execute("SELECT id FROM medicine_stock_control WHERE id=1 FOR UPDATE");}

export async function writeMedicineStockMovement(connection:PoolConnection,input:{productId:number;kind:string;pharmacyBefore:number;pharmacyAfter:number;depotBefore:number;depotAfter:number;actorId:number;clinicId?:number;reference:string;reason:string;purchaseId?:number;deliveryEventId?:number;reversesId?:number;commercialKind?:string}){
  const i=input,delta=stockRound(i.pharmacyAfter-i.pharmacyBefore),kind=i.commercialKind??i.kind;
  await connection.execute("INSERT IGNORE INTO medicine_stock_baselines(product_id,pharmacy,depot) VALUES (?,?,?)",[i.productId,i.pharmacyBefore,i.depotBefore]);
  const [synthesis]=await connection.execute<ResultSetHeader>("INSERT INTO tsynthese(code_prod,date_mvt,qte_stock,qte_entree,qte_vendue,qretour_entree,qretour_vendue) VALUES (?,CURRENT_DATE,?,?,?,?,?)",[i.productId,i.pharmacyAfter,kind==='receipt'?Math.max(0,delta):0,['delivered','substituted'].includes(kind)?Math.max(0,-delta):0,kind==='supplier_return'?Math.max(0,-delta):0,kind==='return'?Math.max(0,delta):0]);
  const [result]=await connection.execute<ResultSetHeader>(`INSERT INTO medicine_stock_movements(product_id,kind,pharmacy_delta,depot_delta,pharmacy_before,pharmacy_after,depot_before,depot_after,occurred_on,reason,reference,actor_id,clinic_id,purchase_id,synthesis_id,delivery_event_id,reverses_id) VALUES (?,?,?,?,?,?,?,?,CURRENT_DATE,?,?,?,?,?,?,?,?)`,[i.productId,i.kind,delta,stockRound(i.depotAfter-i.depotBefore),i.pharmacyBefore,i.pharmacyAfter,i.depotBefore,i.depotAfter,i.reason,i.reference,i.actorId,i.clinicId??null,i.purchaseId??null,synthesis.insertId,i.deliveryEventId??null,i.reversesId??null]);
  return result.insertId;
}

// Called inside the existing delivery transaction, after its event was inserted.
export async function recordMedicineDeliveryStock(connection:PoolConnection,input:{productId:number;kind:string;before:number;after:number;actorId:number;clinicId:number;eventId:number;orderNumber:string}){
  const [rows]=await connection.execute<RowDataPacket[]>("SELECT COALESCE(qtedepot,0) AS depot FROM tproduit WHERE code_prod=?",[input.productId]);
  await writeMedicineStockMovement(connection,{productId:input.productId,kind:input.kind,pharmacyBefore:input.before,pharmacyAfter:input.after,depotBefore:Number(rows[0].depot),depotAfter:Number(rows[0].depot),actorId:input.actorId,clinicId:input.clinicId,deliveryEventId:input.eventId,reference:input.orderNumber,reason:"Délivrance de produits prescrits"});
  await connection.execute("UPDATE tproduit SET hospelyvia_version=hospelyvia_version+1 WHERE code_prod=?",[input.productId]);
}
