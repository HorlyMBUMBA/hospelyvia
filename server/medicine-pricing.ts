import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";

export type MedicinePrice={id:number;name:string;purchasePrice:number|null;retailMargin:number|null;exchangeRate:number|null;rateId:number|null;rateDate:string|null;unitPrice:number|null};
export async function readMedicinePrices(connection:Pick<PoolConnection,"execute">,productId?:number,asOfDate?:string):Promise<MedicinePrice[]>{
  const [rows]=await connection.execute<RowDataPacket[]>(`
    SELECT p.code_prod AS id,p.lib_prod AS name,p.pua AS purchasePrice,p.marge_det AS retailMargin,
           t.num_taux AS rateId,t.taux AS exchangeRate,DATE_FORMAT(t.date_taux,'%Y-%m-%d') AS rateDate,
           ROUND(CAST(p.pua AS DECIMAL(24,8))*CAST(p.marge_det AS DECIMAL(24,8))*CAST(t.taux AS DECIMAL(24,8)),2) AS unitPrice
    FROM tproduit p LEFT JOIN tdevise_taux t ON t.num_taux=(
      SELECT num_taux FROM tdevise_taux WHERE date_taux<=COALESCE(?,CURRENT_DATE)
      ORDER BY date_taux DESC,num_taux DESC LIMIT 1
    ) ${productId===undefined?"WHERE p.lib_prod IS NOT NULL ORDER BY p.lib_prod":"WHERE p.code_prod=?"}`,
    productId===undefined?[asOfDate??null]:[asOfDate??null,productId]);
  return rows.map(row=>{
    const numeric=(key:string)=>row[key]===null?null:Number(row[key]);
    const purchasePrice=numeric("purchasePrice"),retailMargin=numeric("retailMargin"),exchangeRate=numeric("exchangeRate"),calculated=numeric("unitPrice");
    const valid=[purchasePrice,retailMargin,exchangeRate,calculated].every(value=>value!==null&&Number.isFinite(value)&&value>=0)
      &&exchangeRate!==null&&exchangeRate>0&&calculated!==null&&calculated<=9_999_999_999.99;
    return {id:Number(row.id),name:String(row.name??"Médicament"),purchasePrice,retailMargin,exchangeRate,rateId:numeric("rateId"),rateDate:row.rateDate===null?null:String(row.rateDate),unitPrice:valid?calculated:null};
  });
}
