import { summarizeInvoiceMedicines } from "./invoice-medicine-summary.js";

export type InvoiceFormat = "grouped" | "detailed";
type InvoiceLine = { sourceId?:number|null; sourceType?: string; sourceDate?: string | null; description: string; quantity: number; unitPrice: number; lineTotal: number; pricingPending?: boolean; prescriptionNumber?: string | null };
export type InvoiceDisplayLine = { sourceId?:number|null; sourceType: string; sourceDate: string | null; description: string; quantity: number | null; unitPrice: number | null; lineTotal: number; pricingPending: boolean; isSummary: boolean; prescriptionCount?: number; prescriptionNumber?:string|null };
export const invoiceGroupLabels: Record<string, string> = { consultation: "Consultation", nursing: "Soins infirmiers / prélèvements et surveillance", hospital_day: "Séjour", pharmacy: "Médicaments livrés", exam: "Laboratoire et examens", manual: "Actes et divers" };

// Presentation only: the underlying acts, prices, balances and payments are unchanged.
export function presentInvoiceLines(items: readonly InvoiceLine[], format: InvoiceFormat): InvoiceDisplayLine[] {
  if (format === "detailed") return items.map(item => ({ prescriptionNumber:item.prescriptionNumber, sourceId:item.sourceId, sourceType: item.sourceType ?? "manual", sourceDate: item.sourceDate ?? null, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal, pricingPending: Boolean(item.pricingPending), isSummary: false }));
  const groups = new Map<string, InvoiceDisplayLine>();
  for (const item of items) {
    const source = item.sourceType ?? "manual";
    const key = ["vitals", "hospital_vitals", "nursing"].includes(source) ? "nursing" : source in invoiceGroupLabels ? source : "manual";
    let group = groups.get(key);
    if (!group) { group = { sourceType: key, sourceDate: null, description: invoiceGroupLabels[key], quantity: null, unitPrice: null, lineTotal: 0, pricingPending: false, isSummary: true }; groups.set(key, group); }
    group.lineTotal = (Math.round(group.lineTotal * 100) + Math.round(item.lineTotal * 100)) / 100;
    group.pricingPending ||= Boolean(item.pricingPending);
  }
  const pharmacy = groups.get("pharmacy");
  if (pharmacy) { const count = summarizeInvoiceMedicines(items)?.orderCount ?? 0; pharmacy.prescriptionCount = count; pharmacy.quantity = count || null; }
  return [...groups.values()];
}

export function detailedInvoiceGroups(lines:readonly InvoiceDisplayLine[]) {
  const types=[
    ["consultation","Consultations"],
    ["vitals","Prélèvements et constantes"],
    ["exam","Recommandations d’examens"],
    ["pharmacy","Prescriptions — Médicaments livrés"],
    ["nursing","Soins infirmiers"],
    ["hospital_vitals","Surveillance hospitalière"],
    ["hospital_day","Séjour et chambres"],
    ["manual","Actes et divers"],
  ];
  return types.map(([type,label])=>{
    const items=lines.filter(line=>line.sourceType===type||type==="manual"&&!types.some(([known])=>known===line.sourceType));
    return {type,label,items,total:items.reduce((sum,item)=>sum+Math.round(item.lineTotal*100),0)/100,pending:items.some(item=>item.pricingPending)};
  }).filter(group=>group.items.length>0);
}
