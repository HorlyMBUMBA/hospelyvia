import type { MedicineLocation,MedicineStockProduct } from './medicine-stock.js';
import { isDateOnly } from './subscriptions.js';

export type CatalogueSurveillance='all'|'low'|'soon'|'expired'|'out'|'watch';
export type CatalogueRow={key:string;product:MedicineStockProduct;location:MedicineLocation|null;quantity:number;expiry:'expired'|'soon'|'valid'|'unknown';low:boolean;out:boolean;stockValueCdf:number|null};
export function expiryHorizon(today:string){
 const [year,month,day]=today.split('-').map(Number),last=new Date(Date.UTC(year,month+6,0)).getUTCDate();
 return new Date(Date.UTC(year,month-1+6,Math.min(day,last))).toISOString().slice(0,10);
}
export function catalogueExpiry(expiresOn:string|null,today:string):CatalogueRow['expiry']{
 if(!expiresOn||!isDateOnly(expiresOn))return 'unknown';return expiresOn<today?'expired':expiresOn<=expiryHorizon(today)?'soon':'valid';
}
export function buildCatalogueRows(products:MedicineStockProduct[],locations:MedicineLocation[],balances:{locationId:number;productId:number;quantity:number}[],today:string):CatalogueRow[]{
 const productMap=new Map(products.map(p=>[p.id,p])),locationMap=new Map(locations.map(l=>[Number(l.id),l])),referenced=new Set<number>(),rows:CatalogueRow[]=[];
 function row(product:MedicineStockProduct,location:MedicineLocation|null,quantity:number):CatalogueRow{
  const unitCost=product.purchasePriceCdf,value=unitCost==null?null:quantity*unitCost;
  return{key:`${product.id}:${location?.id??'unassigned'}`,product,location,quantity,expiry:catalogueExpiry(product.expiresOn,today),low:quantity<=product.alert,out:quantity<=0,stockValueCdf:value!==null&&Number.isFinite(value)?value:null};
 }
 for(const balance of balances){const p=productMap.get(Number(balance.productId)),l=locationMap.get(Number(balance.locationId));if(p&&l){referenced.add(p.id);rows.push(row(p,l,Number(balance.quantity)));}}
 // Keep new catalogue entries available for editing before their first receipt.
 for(const product of products)if(!referenced.has(product.id))rows.push(row(product,null,0));
 return rows;
}
export function catalogueMatches(row:CatalogueRow,filter:CatalogueSurveillance){
 return filter==='all'||filter==='low'&&row.low||filter==='out'&&row.out||filter==='soon'&&row.expiry==='soon'||filter==='expired'&&row.expiry==='expired'||filter==='watch'&&(row.low||row.expiry==='soon'||row.expiry==='expired');
}
