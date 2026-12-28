import type { RowDataPacket } from "mysql2";
import pool from "./database.js";

export async function readInvoiceItems(clinicId:number,invoiceIds?:number|number[]) {
  const selected=invoiceIds===undefined?null:Array.isArray(invoiceIds)?invoiceIds:[invoiceIds];
  if(selected?.length===0)return [];
  const [rows]=await pool.query<RowDataPacket[]>(`SELECT ev.order_number AS prescriptionNumber,el.id AS examCatalogId,el.categorieExam AS examCategory,
    it.invoice_id AS invoiceId,it.description,it.pricing_pending AS pricingPending,it.billing_category AS billingCategory,it.quantity,it.unit_price AS unitPrice,it.line_total AS lineTotal,it.fee_id AS feeId,it.source_type AS sourceType,it.source_id AS sourceId,DATE_FORMAT(it.source_date,'%Y-%m-%d') AS sourceDate
    FROM clinic_invoice_items it
    LEFT JOIN pharmacy_delivery_events ev ON it.source_type='pharmacy' AND ev.clinic_id=it.clinic_id AND ev.id=it.source_id
    LEFT JOIN examen ex ON it.source_type='exam' AND ex.examenID=it.source_id
    LEFT JOIN consultation ec ON ec.IDCons=ex.IDCons AND ec.clinic_id=it.clinic_id
    LEFT JOIN examenlabo el ON el.id=ex.idExamenLabo AND ec.IDCons IS NOT NULL
    WHERE it.clinic_id=? ${selected?'AND it.invoice_id IN (?)':''} ORDER BY it.id`,selected?[clinicId,selected]:[clinicId]);
  return rows;
}

export function invoiceItemDto(row:RowDataPacket) {
  return {examCatalogId:row.examCatalogId==null?null:Number(row.examCatalogId),examCategory:row.examCategory==null?null:String(row.examCategory),prescriptionNumber:row.prescriptionNumber==null?null:String(row.prescriptionNumber),description:String(row.description),pricingPending:Boolean(row.pricingPending),billingCategory:String(row.billingCategory),quantity:Number(row.quantity),unitPrice:Number(row.unitPrice),lineTotal:Number(row.lineTotal),feeId:row.feeId==null?null:Number(row.feeId),sourceType:String(row.sourceType),sourceId:row.sourceId==null?null:Number(row.sourceId),sourceDate:row.sourceDate==null?null:String(row.sourceDate)};
}

export async function readInvoiceDetail(clinicId:number,invoiceId:number) {
  const [rows]=await pool.execute<RowDataPacket[]>(`SELECT i.*,p.NomPat,co.name AS companyName,ci.covered_amount,
    DATE_FORMAT(i.invoice_date,'%Y-%m-%d') AS dateLabel,DATE_FORMAT(i.care_closed_on,'%Y-%m-%d') AS closedLabel,
    (SELECT COALESCE(SUM(pay.amount),0) FROM clinic_invoice_payments pay WHERE pay.clinic_id=i.clinic_id AND pay.invoice_id=i.id) AS received,
    (SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=i.clinic_id AND a.invoice_id=i.id AND a.reversal_payment_id IS NULL) AS companyPaid
    FROM clinic_invoices i INNER JOIN patient p ON p.clinic_id=i.clinic_id AND p.IdPat=i.patient_id
    LEFT JOIN clinic_company_invoices ci ON ci.clinic_id=i.clinic_id AND ci.invoice_id=i.id
    LEFT JOIN clinic_billing_companies co ON co.clinic_id=ci.clinic_id AND co.id=ci.company_id
    WHERE i.clinic_id=? AND i.id=?`,[clinicId,invoiceId]);
  if(!rows.length)return null;
  const row=rows[0],items=await readInvoiceItems(clinicId,invoiceId);
  const [payments]=await pool.execute<RowDataPacket[]>("SELECT amount,payment_method AS method,reference,DATE_FORMAT(paid_at,'%Y-%m-%d %H:%i') AS date FROM clinic_invoice_payments WHERE clinic_id=? AND invoice_id=? ORDER BY paid_at DESC,id DESC",[clinicId,invoiceId]);
  return {id:Number(row.id),invoiceNumber:String(row.invoice_number),date:String(row.dateLabel),patientId:Number(row.patient_id),patientName:String(row.NomPat),status:String(row.status),autoEpisodeKey:row.auto_episode_key??null,currency:String(row.currency),careClosedOn:row.closedLabel??null,total:Number(row.total_amount),paid:Number(row.received),balance:Math.max(0,Math.round((Number(row.total_amount)-Number(row.received))*100))/100,
    companyShare:row.covered_amount==null?null:{name:String(row.companyName),covered:Number(row.covered_amount),paid:Number(row.companyPaid),balance:Math.max(0,Math.round((Number(row.covered_amount)-Number(row.companyPaid))*100))/100},
    items:items.map(invoiceItemDto),payments:payments.map(pay=>({amount:Number(pay.amount),method:String(pay.method),reference:pay.reference??null,date:String(pay.date)}))};
}
