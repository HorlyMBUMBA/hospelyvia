type MedicineInvoiceLine = { sourceType?: string; prescriptionNumber?: string | null; lineTotal: number; pricingPending?: boolean };

// Delivery events from the same prescription count only once, including substitutions.
export function summarizeInvoiceMedicines(items: readonly MedicineInvoiceLine[]) {
  const medicines = items.filter(item => item.sourceType === "pharmacy");
  if (!medicines.length) return null;
  const orders = new Set(medicines.map(item => item.prescriptionNumber).filter((value): value is string => Boolean(value)));
  return {
    orderCount: orders.size,
    total: Math.round(medicines.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100,
    pending: medicines.some(item => item.pricingPending),
  };
}
