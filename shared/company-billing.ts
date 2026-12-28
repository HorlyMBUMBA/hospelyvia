export const companyCategories = ["consultation", "nursing", "lab", "stay", "medicines", "other"] as const;
export type CompanyCategory = typeof companyCategories[number];
export const toCents = (value: number | string) => Math.round(Number(value) * 100);

export function companyCoverage(items: { category: string; total: number }[], percent: number, cap: number | null, categories: string[], total: number, alreadyPaid: number) {
  const eligible = items.filter(item => categories.includes(item.category)).reduce((sum, item) => sum + toCents(item.total), 0);
  return Math.max(0, Math.min(Math.round(eligible * percent / 100), cap === null ? Infinity : toCents(cap), toCents(total) - toCents(alreadyPaid))) / 100;
}

export type BillingCompany = { id: number; entityCode?:number|null;coverageStartsOn?:string|null; name: string; contact: string; address: string; coveragePercent: number; categories: string[]; invoiceCap: number | null; currency: string; active: boolean };
export type CompanyMember = { patientId: number; patientName: string; companyId: number; companyName: string; memberNumber: string; startsOn: string; endsOn: string | null };
export type CompanyStatementLine = { invoiceId: number; invoiceNumber: string; date: string; patientName: string; memberNumber: string; total: number; covered: number; paid: number; balance: number; patientBalance: number; status: string };
export type CompanyPayment = { id: number; currency: string; amount: number; allocated: number; credit: number; date: string; method: string; reference: string; status: string; cancellationReason: string | null; allocations: { invoiceId: number; invoiceNumber: string; amount: number; reversed: boolean }[] };
export type CompanyStatement = { company: BillingCompany; month: string; currency: string; lines: CompanyStatementLine[]; payments: CompanyPayment[]; totals: { covered: number; paid: number; balance: number; credit: number }; candidates: number };
export type CompanyFinancialRow = { companyId:number;name:string;active:boolean;currency:string;covered:number;paid:number;balance:number;credit:number;invoices:number;unprepared:number;pending:number };
export type CompanyFinancialOverview = { month:string|null;updatedAt:string;rows:CompanyFinancialRow[];totals:{currency:string;covered:number;paid:number;balance:number;credit:number}[] };
