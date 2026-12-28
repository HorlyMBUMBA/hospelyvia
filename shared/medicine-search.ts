import type { MedicineStockProduct } from './medicine-stock.js';

const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[()]/g,' ').trim().toLocaleLowerCase();
export function medicineDisplayName(product:{name:string;packaging?:string|null}){
 const unit=product.packaging?.trim();return unit?`${product.name} (${unit})`:product.name;
}
export function medicineNameMatches(product:MedicineStockProduct|undefined,query:string){
 const tokens=normalize(query).split(/\s+/).filter(Boolean);
 return Boolean(product&&tokens.length&&tokens.every(t=>normalize(`${product.name} ${product.packaging??''}`).includes(t)));
}
export function searchMedicines(products:MedicineStockProduct[],query:string,limit=20){
 const text=normalize(query),tokens=text.split(/\s+/).filter(Boolean);
 return products.filter(p=>p.active&&tokens.every(t=>normalize(`${p.name} ${p.id} ${p.barcode==='0'?'':p.barcode} ${p.packaging??''}`).includes(t)))
  .sort((a,b)=>Number(b.barcode===query.trim())-Number(a.barcode===query.trim())||Number(String(b.id)===query.trim())-Number(String(a.id)===query.trim())||a.name.localeCompare(b.name)).slice(0,limit);
}

// Never navigate to scanned URLs or guess a medicine from a partial code.
export function resolveMedicineScan(products:MedicineStockProduct[],raw:string):MedicineStockProduct[]{
 const value=raw.trim();if(!value||value.length>2048)return [];
 let barcode:string|undefined=value,productId:string|undefined;
 const prefix=/^(?:MEDICAMENT|MEDICINE|PRODUCT):([1-9]\d*)$/i.exec(value);
 if(prefix){productId=prefix[1];barcode=undefined;}
 else if(value.startsWith('{')){
  try{const data=JSON.parse(value);if(!data||typeof data!=='object'||Array.isArray(data))return [];
   // A provided barcode is authoritative; a mismatched ID cannot override it.
   if(typeof data.barcode==='string')barcode=data.barcode.trim();else if(data.productId!==undefined||data.code_prod!==undefined){productId=String(data.productId??data.code_prod);barcode=undefined;}else return [];
  }catch{return [];}
 }else if(/^https?:\/\//i.test(value)){
  try{const url=new URL(value);if(url.searchParams.has('barcode'))barcode=url.searchParams.get('barcode')!.trim();else{productId=url.searchParams.get('productId')??url.searchParams.get('code_prod')??undefined;barcode=undefined;}}catch{return [];}
 }
 if(productId!==undefined&&!/^[1-9]\d*$/.test(productId))return [];
 return products.filter(p=>p.active&&(productId!==undefined?String(p.id)===productId:Boolean(barcode&&barcode!=='0'&&p.barcode===barcode)));
}
