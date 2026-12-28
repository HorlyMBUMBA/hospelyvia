import type { Express, RequestHandler, Request, Response } from "express";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { createHash } from "node:crypto";
import pool from "./database.js";
import { syncAutomaticBilling } from "./automatic-billing.js";
import { companyAudit, companyInvoiceBalance, ensureCompanyEntityProfiles, jsonValue, syncCompanyCoverage, updateCompanyInvoiceStatus } from "./company-billing.js";
import { companyCategories, toCents, type BillingCompany, type CompanyStatement } from "../shared/company-billing.js";
import { readInvoiceDetail, readInvoiceItems, invoiceItemDto } from "./invoice-data.js";
import { presentInvoiceLines, detailedInvoiceGroups } from "../shared/invoice-presentation.js";

class BillingError extends Error { constructor(public code: string, public status = 400) { super(code); } }
const id = (value: unknown) => { const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw new BillingError("invalid_input"); return n; };
const text = (value: unknown, max: number, required = false) => { if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) throw new BillingError("invalid_input"); return value.trim(); };
const date = (value: unknown) => { const s = text(value, 10, true); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new BillingError("invalid_date"); return s; };
const month = (value: unknown) => { const s = text(value, 7, true); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new BillingError("invalid_month"); return s; };
const money = (value: unknown) => { if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1e9 || Math.abs(value * 100 - Math.round(value * 100)) > 0.00001) throw new BillingError("invalid_amount"); return value; };
const ids = (value: unknown): number[] => { if (!Array.isArray(value) || value.length > 500) throw new BillingError("invalid_invoices"); return [...new Set(value.map(id))].sort((a, b) => a - b); };
const currency = (value: unknown) => { if (value !== "CDF" && value !== "USD") throw new BillingError("invalid_currency"); return value; };
const companyDto = (row: RowDataPacket): BillingCompany => ({ id: Number(row.id), entityCode:row.entity_code==null?null:Number(row.entity_code),coverageStartsOn:row.coverageStart??(row.coverage_starts_on instanceof Date?`${row.coverage_starts_on.getFullYear()}-${String(row.coverage_starts_on.getMonth()+1).padStart(2,'0')}-${String(row.coverage_starts_on.getDate()).padStart(2,'0')}`:row.coverage_starts_on??null), name: row.name, contact: row.contact, address: row.address, coveragePercent: Number(row.coverage_percent), categories: jsonValue<string[]>(row.categories), invoiceCap: row.invoice_cap === null ? null : Number(row.invoice_cap), currency: row.currency, active: Boolean(row.active) });
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

async function statement(clinicId: number, companyId: number, period: string, unit: string): Promise<CompanyStatement> {
  const [companies] = await pool.execute<RowDataPacket[]>("SELECT * FROM clinic_billing_companies WHERE clinic_id=? AND id=?", [clinicId, companyId]);
  if (!companies.length) throw new BillingError("company_not_found", 404);
  const [invoices] = await pool.execute<RowDataPacket[]>(`SELECT ci.*,i.invoice_number,i.total_amount,i.status,p.NomPat,DATE_FORMAT(i.invoice_date,'%Y-%m-%d') AS dateLabel,
    (SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=ci.clinic_id AND a.invoice_id=ci.invoice_id AND a.reversal_payment_id IS NULL) AS received,
    (SELECT COALESCE(SUM(pay.amount),0) FROM clinic_invoice_payments pay WHERE pay.clinic_id=ci.clinic_id AND pay.invoice_id=ci.invoice_id) AS allPaid
    FROM clinic_company_invoices ci INNER JOIN clinic_invoices i ON i.clinic_id=ci.clinic_id AND i.id=ci.invoice_id
    INNER JOIN patient p ON p.clinic_id=i.clinic_id AND p.IdPat=i.patient_id
    WHERE ci.clinic_id=? AND ci.company_id=? AND ci.statement_month=? AND i.currency=? AND i.status<>'cancelled' AND ci.locked=1 ORDER BY i.invoice_date,i.id`, [clinicId, companyId, period, unit]);
  const lines = invoices.map(row => ({ invoiceId: Number(row.invoice_id), invoiceNumber: row.invoice_number, date: row.dateLabel, patientName: row.NomPat, memberNumber: row.member_number, total: Number(row.total_amount), covered: Number(row.covered_amount), paid: Number(row.received), balance: Math.max(0, toCents(row.covered_amount) - toCents(row.received)) / 100, patientBalance: Math.max(0, toCents(row.total_amount) - toCents(row.covered_amount) - toCents(row.allPaid) + toCents(row.received)) / 100, status: row.status }));
  const [payments] = await pool.execute<RowDataPacket[]>(`SELECT p.*,DATE_FORMAT(p.paid_on,'%Y-%m-%d') AS dateLabel,
    (SELECT COALESCE(SUM(a.amount),0) FROM clinic_company_allocations a WHERE a.clinic_id=p.clinic_id AND a.payment_id=p.id AND a.reversal_payment_id IS NULL) AS allocated
    FROM clinic_company_payments p WHERE p.clinic_id=? AND p.company_id=? AND p.currency=? ORDER BY p.paid_on DESC,p.id DESC`, [clinicId, companyId, unit]);
  const [allocations] = await pool.execute<RowDataPacket[]>(`SELECT a.payment_id,a.invoice_id,a.amount,a.reversal_payment_id,i.invoice_number FROM clinic_company_allocations a
    INNER JOIN clinic_company_payments p ON p.clinic_id=a.clinic_id AND p.id=a.payment_id
    INNER JOIN clinic_invoices i ON i.clinic_id=a.clinic_id AND i.id=a.invoice_id
    WHERE p.clinic_id=? AND p.company_id=? AND p.currency=? ORDER BY a.id`, [clinicId, companyId, unit]);
  const paymentDtos = payments.map(row => ({ id: Number(row.id), currency: row.currency, amount: Number(row.amount), allocated: Number(row.allocated), credit: row.status === "active" ? (toCents(row.amount) - toCents(row.allocated)) / 100 : 0, date: row.dateLabel, method: row.method, reference: row.reference, status: row.status, cancellationReason: row.cancellation_reason, allocations: allocations.filter(a => Number(a.payment_id) === Number(row.id)).map(a => ({ invoiceId: Number(a.invoice_id), invoiceNumber: a.invoice_number, amount: Number(a.amount), reversed: a.reversal_payment_id !== null })) }));
  const [candidates] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM clinic_company_invoices ci INNER JOIN clinic_invoices i ON i.clinic_id=ci.clinic_id AND i.id=ci.invoice_id
    WHERE ci.clinic_id=? AND ci.company_id=? AND ci.statement_month=? AND i.currency=? AND ci.locked=0 AND i.status<>'cancelled'`, [clinicId, companyId, period, unit]);
  const total = (key: "covered" | "paid" | "balance") => lines.reduce((sum, row) => sum + toCents(row[key]), 0) / 100;
  return { company: companyDto(companies[0]), month: period, currency: unit, lines, payments: paymentDtos, candidates: Number(candidates[0].count), totals: { covered: total("covered"), paid: total("paid"), balance: total("balance"), credit: paymentDtos.reduce((sum, row) => sum + toCents(row.credit), 0) / 100 } };
}

async function allocate(connection: PoolConnection, clinicId: number, companyId: number, paymentId: number, invoiceIds: number[], actor: number) {
  const [payments] = await connection.execute<RowDataPacket[]>("SELECT *,DATE_FORMAT(paid_on,'%Y-%m-%d') AS paidDate FROM clinic_company_payments WHERE clinic_id=? AND company_id=? AND id=? FOR UPDATE", [clinicId, companyId, paymentId]);
  if (!payments.length) throw new BillingError("payment_not_found", 404);
  const payment = payments[0];
  if (payment.status !== "active") throw new BillingError("payment_cancelled", 409);
  const [used] = await connection.execute<RowDataPacket[]>("SELECT COALESCE(SUM(amount),0) AS used FROM clinic_company_allocations WHERE clinic_id=? AND payment_id=? AND reversal_payment_id IS NULL", [clinicId, paymentId]);
  let available = toCents(payment.amount) - toCents(used[0].used);
  if (!invoiceIds.length) return { allocated: 0, credit: available / 100 };
  const [invoices] = await connection.query<RowDataPacket[]>(`SELECT i.id,i.currency,i.status,ci.locked FROM clinic_company_invoices ci INNER JOIN clinic_invoices i ON i.clinic_id=ci.clinic_id AND i.id=ci.invoice_id
    WHERE ci.clinic_id=? AND ci.company_id=? AND i.id IN (?) ORDER BY i.invoice_date,i.id FOR UPDATE`, [clinicId, companyId, invoiceIds]);
  if (invoices.length !== invoiceIds.length) throw new BillingError("invalid_invoices");
  let allocated = 0;
  // Validate the whole selection before writing anything; a stale preview cannot overpay an invoice.
  for (const invoice of invoices) {
    if (invoice.currency !== payment.currency) throw new BillingError("currency_mismatch", 409);
    if (!invoice.locked || invoice.status === "cancelled") throw new BillingError("statement_not_prepared", 409);
    const [pending] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_invoice_items WHERE clinic_id=? AND invoice_id=? AND pricing_pending=1 LIMIT 1", [clinicId, invoice.id]);
    if (pending.length) throw new BillingError("invoice_pricing_pending", 409);
  }
  for (const invoice of invoices) {
    const balance = await companyInvoiceBalance(connection, clinicId, Number(invoice.id));
    const part = Math.min(available, toCents(balance!.companyBalance));
    if (part <= 0) continue;
    const [result] = await connection.execute<ResultSetHeader>("INSERT INTO clinic_invoice_payments(clinic_id,invoice_id,amount,payment_method,reference,received_by_user_id,paid_at) VALUES (?,?,?,?,?,?,?)", [clinicId, invoice.id, part / 100, payment.method, `Entreprise #${paymentId} ${payment.reference}`.slice(0, 120), actor, `${payment.paidDate} 12:00:00`]);
    await connection.execute("INSERT INTO clinic_company_allocations(clinic_id,payment_id,invoice_id,amount,invoice_payment_id,actor_id) VALUES (?,?,?,?,?,?)", [clinicId, paymentId, invoice.id, part / 100, result.insertId, actor]);
    await updateCompanyInvoiceStatus(connection, clinicId, Number(invoice.id));
    available -= part; allocated += part;
    await companyAudit(connection, clinicId, actor, "payment_allocated", { paymentId, invoiceId: invoice.id, amount: part / 100 });
  }
  return { allocated: allocated / 100, credit: available / 100 };
}

export function registerCompanyBillingRoutes(app: Express, middleware: { auth: RequestHandler; admin: RequestHandler; read: RequestHandler; pay: RequestHandler; remove: RequestHandler }) {
  const route = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler => async (req, res, next) => { try { await handler(req, res); } catch (error) { if (error instanceof BillingError) res.status(error.status).json({ error: { code: error.code } }); else if ((error as {code?:string}).code === 'ER_DUP_ENTRY') res.status(409).json({error:{code:'company_name_exists'}}); else next(error); } };
  const transaction = async <T>(clinicId: number, operation: (connection: PoolConnection) => Promise<T>) => {
    const connection = await pool.getConnection();
    try { await connection.beginTransaction(); await connection.execute("SELECT id FROM clinics WHERE id=? FOR UPDATE", [clinicId]); const result = await operation(connection); await connection.commit(); return result; }
    catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  };
  const replayable = async (clinicId: number, key: unknown, payload: unknown, operation: (connection: PoolConnection) => Promise<unknown>) => {
    const requestKey = text(key, 80, true);
    const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    return transaction(clinicId, async connection => {
      const [previous] = await connection.execute<RowDataPacket[]>("SELECT fingerprint,result_json FROM clinic_company_requests WHERE clinic_id=? AND request_key=?", [clinicId, requestKey]);
      if (previous.length) { if (previous[0].fingerprint !== fingerprint) throw new BillingError("request_conflict", 409); return jsonValue(previous[0].result_json); }
      const result = await operation(connection);
      await connection.execute("INSERT INTO clinic_company_requests(clinic_id,request_key,fingerprint,result_json) VALUES (?,?,?,?)", [clinicId, requestKey, fingerprint, JSON.stringify(result)]);
      return result;
    });
  };
  const sync = async (clinicId: number, actor: number) => { await syncAutomaticBilling(clinicId, actor); await syncCompanyCoverage(clinicId, actor); };

  app.get("/api/company-billing/overview",middleware.auth,middleware.read,route(async(req,res)=>{
    const clinicId=Number(res.locals.auth.clinicId),period=req.query.month===undefined?null:month(req.query.month);
    await sync(clinicId,Number(res.locals.auth.sub));
    const connection=await pool.getConnection();
    try{
    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await connection.beginTransaction();
    const [companies]=await connection.execute<RowDataPacket[]>("SELECT id,name,active,currency FROM clinic_billing_companies WHERE clinic_id=? ORDER BY name",[clinicId]);
    // Aggregate allocations before joining invoices so that multiple receipts cannot multiply the share.
    const [invoices]=await connection.execute<RowDataPacket[]>(`SELECT ci.company_id,i.currency,SUM(ci.covered_amount) AS covered,SUM(COALESCE(a.received,0)) AS paid,
      SUM(GREATEST(0,ci.covered_amount-COALESCE(a.received,0))) AS balance,COUNT(*) AS invoices,SUM(ci.locked=0) AS unprepared,
      SUM(EXISTS(SELECT 1 FROM clinic_invoice_items it WHERE it.clinic_id=i.clinic_id AND it.invoice_id=i.id AND it.pricing_pending=1)) AS pending
      FROM clinic_company_invoices ci INNER JOIN clinic_invoices i ON i.clinic_id=ci.clinic_id AND i.id=ci.invoice_id
      LEFT JOIN (SELECT invoice_id,SUM(amount) AS received FROM clinic_company_allocations WHERE clinic_id=? AND reversal_payment_id IS NULL GROUP BY invoice_id) a ON a.invoice_id=i.id
      WHERE ci.clinic_id=? AND i.status<>'cancelled' AND (? IS NULL OR ci.statement_month=?) GROUP BY ci.company_id,i.currency`,[clinicId,clinicId,period,period]);
    const [credits]=await connection.execute<RowDataPacket[]>(`SELECT p.company_id,p.currency,SUM(p.amount-COALESCE(a.allocated,0)) AS credit FROM clinic_company_payments p
      LEFT JOIN (SELECT payment_id,SUM(amount) AS allocated FROM clinic_company_allocations WHERE clinic_id=? AND reversal_payment_id IS NULL GROUP BY payment_id) a ON a.payment_id=p.id
      WHERE p.clinic_id=? AND p.status='active' GROUP BY p.company_id,p.currency`,[clinicId,clinicId]);
    const rows:import('../shared/company-billing.js').CompanyFinancialRow[]=[];
    for(const company of companies){
      const shares=invoices.filter(row=>Number(row.company_id)===Number(company.id)),advances=credits.filter(row=>Number(row.company_id)===Number(company.id));
      const currencies=new Set([...shares.map(row=>String(row.currency)),...advances.map(row=>String(row.currency))]);
      if(!currencies.size)currencies.add(String(company.currency));
      for(const currency of currencies){const share=shares.find(row=>row.currency===currency),credit=advances.find(row=>row.currency===currency);rows.push({companyId:Number(company.id),name:String(company.name),active:Boolean(company.active),currency,covered:Number(share?.covered??0),paid:Number(share?.paid??0),balance:Number(share?.balance??0),credit:Number(credit?.credit??0),invoices:Number(share?.invoices??0),unprepared:Number(share?.unprepared??0),pending:Number(share?.pending??0)});}
    }
    const totals=[...new Set(rows.map(row=>row.currency))].sort().map(currency=>{const matching=rows.filter(row=>row.currency===currency);const sum=(key:'covered'|'paid'|'balance'|'credit')=>matching.reduce((total,row)=>total+toCents(row[key]),0)/100;return{currency,covered:sum('covered'),paid:sum('paid'),balance:sum('balance'),credit:sum('credit')};});
    await connection.commit();
    res.set('Cache-Control','private, no-store').json({month:period,updatedAt:new Date().toISOString(),rows,totals});
    }catch(error){await connection.rollback();throw error;}finally{connection.release();}
  }));

  app.get("/api/company-billing", middleware.auth, middleware.read, route(async (_req, res) => {
    const clinicId = Number(res.locals.auth.clinicId);
    await transaction(clinicId,connection=>ensureCompanyEntityProfiles(connection,clinicId));
    const [companies] = await pool.execute<RowDataPacket[]>("SELECT *,DATE_FORMAT(coverage_starts_on,'%Y-%m-%d') AS coverageStart FROM clinic_billing_companies WHERE clinic_id=? ORDER BY active DESC,name", [clinicId]);
    const [members] = await pool.execute<RowDataPacket[]>(`SELECT p.IdPat AS patient_id,co.id AS company_id,COALESCE(m.member_number,'') AS member_number,p.NomPat,co.name,DATE_FORMAT(COALESCE(m.starts_on,co.coverage_starts_on,CURRENT_DATE),'%Y-%m-%d') AS startsOn,DATE_FORMAT(m.ends_on,'%Y-%m-%d') AS endsOn FROM patient p INNER JOIN clinic_billing_companies co ON co.clinic_id=p.clinic_id AND co.entity_code=p.code_entite LEFT JOIN clinic_company_members m ON m.clinic_id=p.clinic_id AND m.patient_id=p.IdPat AND m.company_id=co.id WHERE p.clinic_id=? ORDER BY p.NomPat`, [clinicId]);
    const [patients] = await pool.execute<RowDataPacket[]>("SELECT IdPat AS id,NomPat AS name FROM patient WHERE clinic_id=? ORDER BY NomPat", [clinicId]);
    res.json({ companies: companies.map(companyDto), members: members.map(row => ({ patientId: Number(row.patient_id), patientName: row.NomPat, companyId: Number(row.company_id), companyName: row.name, memberNumber: row.member_number, startsOn: row.startsOn, endsOn: row.endsOn })), patients });
  }));
  for (const method of ["post", "put"] as const) app[method](method === "post" ? "/api/company-billing/companies" : "/api/company-billing/companies/:id", middleware.auth, middleware.admin, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), companyId = method === "put" ? id(req.params.id) : null;
    const b = req.body ?? {}, name = text(b.name, 160, true), contact = text(b.contact ?? "", 180), address = text(b.address ?? "", 255), coverageStart=b.coverageStartsOn?date(b.coverageStartsOn):null;
    if(name==='Privé')throw new BillingError('private_entity_not_company');
    if (typeof b.coveragePercent !== "number" || !Number.isFinite(b.coveragePercent) || b.coveragePercent <= 0 || b.coveragePercent > 100 || !Array.isArray(b.categories) || !b.categories.length || b.categories.some((c: unknown) => !companyCategories.some(category => category === c)) || typeof b.active !== "boolean") throw new BillingError("invalid_input");
    const categories = [...new Set(b.categories)].sort(), cap = b.invoiceCap == null ? null : money(b.invoiceCap), unit = currency(b.currency);
    const result = await transaction(clinicId, async connection => {
      await ensureCompanyEntityProfiles(connection,clinicId);
      let entityCode:number;
      if (companyId) { const [found] = await connection.execute<RowDataPacket[]>("SELECT entity_code FROM clinic_billing_companies WHERE clinic_id=? AND id=?", [clinicId, companyId]); if (!found.length) throw new BillingError("company_not_found", 404);if(!found[0].entity_code)throw new BillingError('private_entity_not_company'); entityCode=Number(found[0].entity_code); }
      else {const [found]=await connection.execute<RowDataPacket[]>("SELECT code_entite FROM entite WHERE clinic_id=? AND nom_entite=?",[clinicId,name]);if(found.length)throw new BillingError('company_name_exists',409);const [created]=await connection.execute<ResultSetHeader>("INSERT INTO entite(clinic_id,nom_entite) VALUES (?,?)",[clinicId,name]);entityCode=created.insertId;}
      const values = [name, contact, address, b.coveragePercent, JSON.stringify(categories), cap, unit, b.active];
      await connection.execute("UPDATE entite SET nom_entite=? WHERE clinic_id=? AND code_entite=?",[name,clinicId,entityCode]);
      if (companyId) await connection.execute("UPDATE clinic_billing_companies SET name=?,contact=?,address=?,coverage_percent=?,categories=?,invoice_cap=?,currency=?,active=?,coverage_starts_on=COALESCE(?,coverage_starts_on,CURRENT_DATE) WHERE clinic_id=? AND id=?", [...values,coverageStart, clinicId, companyId]);
      else { const [insert] = await connection.execute<ResultSetHeader>("INSERT INTO clinic_billing_companies(name,contact,address,coverage_percent,categories,invoice_cap,currency,active,clinic_id,entity_code,coverage_starts_on) VALUES (?,?,?,?,?,?,?,?,?,?,COALESCE(?,CURRENT_DATE))", [...values, clinicId,entityCode,coverageStart]); await companyAudit(connection, clinicId, actor, "company_created", { id: insert.insertId,entityCode, ...b }); return insert.insertId; }
      await companyAudit(connection, clinicId, actor, "company_updated", { id: companyId, ...b }); return companyId;
    });
    res.status(method === "post" ? 201 : 200).json({ id: result });
  }));
  app.put("/api/company-billing/members/:patientId", middleware.auth, middleware.admin, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), patientId = id(req.params.patientId), companyId = id(req.body?.companyId), member = text(req.body?.memberNumber ?? "", 100), starts = date(req.body?.startsOn), ends = req.body?.endsOn ? date(req.body.endsOn) : null;
    if (ends && ends < starts) throw new BillingError("invalid_date");
    await transaction(clinicId, async connection => {
      const [patients] = await connection.execute<RowDataPacket[]>("SELECT IdPat FROM patient WHERE clinic_id=? AND IdPat=?", [clinicId, patientId]);
      await ensureCompanyEntityProfiles(connection,clinicId);
      const [companies] = await connection.execute<RowDataPacket[]>("SELECT id,entity_code FROM clinic_billing_companies WHERE clinic_id=? AND id=? AND active=1 AND entity_code IS NOT NULL", [clinicId, companyId]);
      if (!patients.length || !companies.length) throw new BillingError("member_not_found", 404);
      await connection.execute("UPDATE patient SET code_entite=? WHERE clinic_id=? AND IdPat=?",[companies[0].entity_code,clinicId,patientId]);
      const [before] = await connection.execute<RowDataPacket[]>("SELECT * FROM clinic_company_members WHERE clinic_id=? AND patient_id=?", [clinicId, patientId]);
      await connection.execute("INSERT INTO clinic_company_members(clinic_id,company_id,patient_id,member_number,starts_on,ends_on) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE company_id=VALUES(company_id),member_number=VALUES(member_number),starts_on=VALUES(starts_on),ends_on=VALUES(ends_on)", [clinicId, companyId, patientId, member, starts, ends]);
      await companyAudit(connection, clinicId, actor, "member_updated", { before: before[0] ?? null, patientId, companyId, member, starts, ends });
    }); res.json({ saved: true });
  }));
  app.get("/api/company-billing/companies/:id/statement", middleware.auth, middleware.read, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId); await sync(clinicId, Number(res.locals.auth.sub));
    res.json(await statement(clinicId, id(req.params.id), month(req.query.month), currency(req.query.currency)));
  }));
  app.get("/api/company-billing/companies/:id/invoices/:invoiceId", middleware.auth, middleware.read, route(async(req,res)=>{
    const clinicId=Number(res.locals.auth.clinicId),companyId=id(req.params.id),invoiceId=id(req.params.invoiceId);
    const [owned]=await pool.execute<RowDataPacket[]>("SELECT invoice_id FROM clinic_company_invoices WHERE clinic_id=? AND company_id=? AND invoice_id=?",[clinicId,companyId,invoiceId]);
    if(!owned.length)throw new BillingError('invoice_not_found',404);
    await sync(clinicId,Number(res.locals.auth.sub));
    const invoice=await readInvoiceDetail(clinicId,invoiceId);
    if(!invoice)throw new BillingError('invoice_not_found',404);
    res.set('Cache-Control','private, no-store').json({invoice});
  }));
  app.post("/api/company-billing/companies/:id/prepare", middleware.auth, middleware.pay, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), companyId = id(req.params.id), period = month(req.body?.month), unit = currency(req.body?.currency);
    await sync(clinicId, actor);
    const count = await transaction(clinicId, async connection => {
      const [found] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_billing_companies WHERE clinic_id=? AND id=?", [clinicId, companyId]); if (!found.length) throw new BillingError("company_not_found", 404);
      const [result] = await connection.execute<ResultSetHeader>(`UPDATE clinic_company_invoices ci INNER JOIN clinic_invoices i ON i.clinic_id=ci.clinic_id AND i.id=ci.invoice_id SET ci.locked=1
        WHERE ci.clinic_id=? AND ci.company_id=? AND ci.statement_month=? AND i.currency=? AND ci.locked=0 AND i.status<>'cancelled'
        AND NOT EXISTS(SELECT 1 FROM clinic_invoice_items it WHERE it.clinic_id=i.clinic_id AND it.invoice_id=i.id AND it.pricing_pending=1)
        AND NOT (i.care_closed_on IS NULL AND EXISTS(SELECT 1 FROM clinic_invoice_items it WHERE it.clinic_id=i.clinic_id AND it.invoice_id=i.id AND it.source_type='hospital_day'))`, [clinicId, companyId, period, unit]);
      await companyAudit(connection, clinicId, actor, "statement_prepared", { companyId, period, currency: unit, count: result.affectedRows }); return result.affectedRows;
    }); res.json({ prepared: count });
  }));
  app.post("/api/company-billing/companies/:id/payments", middleware.auth, middleware.pay, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), companyId = id(req.params.id), b = req.body ?? {}, amount = money(b.amount), unit = currency(b.currency), paidOn = date(b.date), reference = text(b.reference ?? "", 120), invoiceIds = ids(b.invoiceIds);
    const method = text(b.method, 20); if (!["cash", "bank", "mobile_money", "insurance", "other"].includes(method)) throw new BillingError("invalid_input");
    await sync(clinicId, actor);
    const result = await replayable(clinicId, b.requestKey, { op: "receive", companyId, actor, amount, unit, paidOn, method, reference, invoiceIds }, async connection => {
      const [companies] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_billing_companies WHERE clinic_id=? AND id=?", [clinicId, companyId]); if (!companies.length) throw new BillingError("company_not_found", 404);
      const [payment] = await connection.execute<ResultSetHeader>("INSERT INTO clinic_company_payments(clinic_id,company_id,currency,amount,paid_on,method,reference,actor_id) VALUES (?,?,?,?,?,?,?,?)", [clinicId, companyId, unit, amount, paidOn, method, reference, actor]);
      const distribution = await allocate(connection, clinicId, companyId, payment.insertId, invoiceIds, actor);
      await companyAudit(connection, clinicId, actor, "payment_received", { paymentId: payment.insertId, amount, unit, reference, ...distribution }); return { id: payment.insertId, ...distribution };
    }); res.status(201).json(result);
  }));
  app.post("/api/company-billing/companies/:id/payments/:paymentId/allocate", middleware.auth, middleware.pay, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), companyId = id(req.params.id), paymentId = id(req.params.paymentId), invoiceIds = ids(req.body?.invoiceIds);
    if (!invoiceIds.length) throw new BillingError("invalid_invoices"); await sync(clinicId, actor);
    res.json(await replayable(clinicId, req.body?.requestKey, { op: "allocate", companyId, paymentId, actor, invoiceIds }, connection => allocate(connection, clinicId, companyId, paymentId, invoiceIds, actor)));
  }));
  app.post("/api/company-billing/companies/:id/payments/:paymentId/cancel", middleware.auth, middleware.remove, route(async (req, res) => {
    const clinicId = Number(res.locals.auth.clinicId), actor = Number(res.locals.auth.sub), companyId = id(req.params.id), paymentId = id(req.params.paymentId), reason = text(req.body?.reason, 255, true);
    res.json(await replayable(clinicId, req.body?.requestKey, { op: "cancel", companyId, paymentId, actor, reason }, async connection => {
      const [payments] = await connection.execute<RowDataPacket[]>("SELECT * FROM clinic_company_payments WHERE clinic_id=? AND company_id=? AND id=? FOR UPDATE", [clinicId, companyId, paymentId]);
      if (!payments.length) throw new BillingError("payment_not_found", 404); if (payments[0].status !== "active") throw new BillingError("payment_cancelled", 409);
      const [allocations] = await connection.execute<RowDataPacket[]>("SELECT * FROM clinic_company_allocations WHERE clinic_id=? AND payment_id=? AND reversal_payment_id IS NULL ORDER BY invoice_id FOR UPDATE", [clinicId, paymentId]);
      for (const allocation of allocations) {
        await connection.execute("SELECT id FROM clinic_invoices WHERE clinic_id=? AND id=? FOR UPDATE", [clinicId, allocation.invoice_id]);
        const [reversal] = await connection.execute<ResultSetHeader>("INSERT INTO clinic_invoice_payments(clinic_id,invoice_id,amount,payment_method,reference,received_by_user_id) VALUES (?,?,?,'other',?,?)", [clinicId, allocation.invoice_id, -Number(allocation.amount), `Annulation entreprise #${paymentId} : ${reason}`.slice(0, 120), actor]);
        await connection.execute("UPDATE clinic_company_allocations SET reversal_payment_id=? WHERE clinic_id=? AND id=?", [reversal.insertId, clinicId, allocation.id]);
        await updateCompanyInvoiceStatus(connection, clinicId, Number(allocation.invoice_id));
      }
      await connection.execute("UPDATE clinic_company_payments SET status='cancelled',cancellation_reason=?,cancelled_by=?,cancelled_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [reason, actor, clinicId, paymentId]);
      await companyAudit(connection, clinicId, actor, "payment_cancelled", { paymentId, reason, allocations: allocations.map(row => ({ invoiceId: row.invoice_id, amount: row.amount })) }); return { cancelled: true };
    }));
  }));
  app.get("/api/company-billing/companies/:id/print", middleware.auth, middleware.read, route(async (req, res) => {
    const reportFormat=req.query.format??'summary';
    if(reportFormat!=='summary'&&reportFormat!=='detailed')throw new BillingError('invalid_invoice_format');
    const clinicId = Number(res.locals.auth.clinicId); await sync(clinicId, Number(res.locals.auth.sub));
    const data = await statement(clinicId, id(req.params.id), month(req.query.month), currency(req.query.currency));
    const [clinics] = await pool.execute<RowDataPacket[]>("SELECT name,address,phone FROM clinics WHERE id=?", [clinicId]);
    const format = (value: number) => `${value.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${data.currency}`;
    let detailHtml='';
    if(reportFormat==='detailed'){
      const items=await readInvoiceItems(clinicId,data.lines.map(line=>line.invoiceId));
      const byInvoice=new Map<number,ReturnType<typeof invoiceItemDto>[]>();
      for(const item of items){const key=Number(item.invoiceId);const list=byInvoice.get(key)??[];list.push(invoiceItemDto(item));byInvoice.set(key,list);}
      detailHtml=`<section class="invoice-details"><h2>Détaillée — toutes les prestations</h2><p>Les prestations ci-dessous détaillent les factures du relevé. Les sous-totaux ne s’ajoutent pas au total du relevé.</p>${data.lines.map(line=>{
        const groups=detailedInvoiceGroups(presentInvoiceLines(byInvoice.get(line.invoiceId)??[],'detailed'));
        return `<article class="invoice-detail"><h3>Facture ${escape(line.invoiceNumber)} · ${escape(line.patientName)}</h3><p>Date : ${escape(line.date)} · Affiliation : ${escape(line.memberNumber)}</p><table><thead><tr><th>Date</th><th>Prestation</th><th>Quantité</th><th>Prix unitaire</th><th>Montant</th></tr></thead>${groups.map(group=>`<tbody><tr class="detail-category"><th colspan="4" scope="rowgroup">${escape(group.label)}</th><td>${group.pending?'À tarifer':format(group.total)}</td></tr>${group.items.map(item=>`<tr><td>${escape(item.sourceDate??line.date)}</td><td>${escape(item.description)}${item.prescriptionNumber?`<br>Ordonnance ${escape(item.prescriptionNumber)}`:''}</td><td>${item.quantity??'—'}</td><td>${item.pricingPending?'À tarifer':item.unitPrice===null?'—':format(item.unitPrice)}</td><td>${item.pricingPending?'À tarifer':format(item.lineTotal)}</td></tr>`).join('')}</tbody>`).join('')}</table><p class="totals">Total facture : ${format(line.total)} · Part entreprise : ${format(line.covered)} · Réglé entreprise : ${format(line.paid)} · Solde entreprise : ${format(line.balance)} · Solde patient : ${format(line.patientBalance)}</p></article>`;
      }).join('')}</section>`;
    }
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'" });
    res.type("html").send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relevé ${escape(data.company.name)} ${data.month}</title><style>@page{size:A4 landscape;margin:12mm}body{font:12px/1.5 Arial;color:#243b30;margin:30px}h1{font-size:22px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cedbd3;padding:8px;text-align:left}th{background:#edf4ef}td{overflow-wrap:anywhere}footer{margin-top:25px;color:#526c5d}.totals{font-weight:bold}.invoice-details{margin-top:32px}.invoice-detail{margin-top:28px}.invoice-detail h3{break-after:avoid}.detail-category th,.detail-category td{background:#e8f1eb;font-weight:bold}.invoice-detail table{font-size:11px}button{padding:10px 18px}@media print{button{display:none}body{margin:0}tr{break-inside:avoid}thead{display:table-header-group}}</style></head><body><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><h1>${escape(clinics[0]?.name)}</h1><p>${escape(clinics[0]?.address)} · ${escape(clinics[0]?.phone)}</p><h2>Relevé mensuel · ${escape(data.company.name)} · ${data.month}</h2><p>${escape(data.company.address)} · ${escape(data.company.contact)}</p><p>Situation actualisée le ${escape(new Date().toLocaleDateString("fr-FR"))} · Devise : ${data.currency}</p><table><thead><tr><th>Date</th><th>Facture</th><th>Patient</th><th>Affiliation</th><th>Part entreprise</th><th>Réglé entreprise</th><th>Solde entreprise</th></tr></thead><tbody>${data.lines.map(row => `<tr><td>${escape(row.date)}</td><td>${escape(row.invoiceNumber)}</td><td>${escape(row.patientName)}</td><td>${escape(row.memberNumber)}</td><td>${format(row.covered)}</td><td>${format(row.paid)}</td><td>${format(row.balance)}</td></tr>`).join("")}</tbody></table><p class="totals">Prise en charge : ${format(data.totals.covered)} · Réglé : ${format(data.totals.paid)} · Reste dû : ${format(data.totals.balance)}</p><p>Crédit disponible de l’entreprise, toutes périodes : ${format(data.totals.credit)}</p>${detailHtml}<footer>Relevé financier actualisé. ${reportFormat==='detailed'?'Les prestations facturées sont détaillées ; les diagnostics ne sont pas inclus.':'Les diagnostics et le détail des soins ne sont pas inclus.'} Les parts patient sont réglées séparément.</footer></body></html>`);
  }));
}
