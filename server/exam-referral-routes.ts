import type { Express, RequestHandler, Response } from "express";
import type { RowDataPacket } from "mysql2";
import { createHash } from "node:crypto";
import pool from "./database.js";
import type { AccessPermissions } from "../shared/permissions.js";

function canView(response: Response, row: RowDataPacket): boolean {
  const permissions = response.locals.permissions as AccessPermissions;
  return permissions.examResults.read || (permissions.consultation.read && Number(response.locals.doctorId) === Number(row.idmed));
}
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
export function registerExamReferralRoutes(app: Express, middleware: { auth: RequestHandler; recommend: RequestHandler; linkedDoctor: RequestHandler; invoiceWrite: RequestHandler }) {
  app.put("/api/exam-referrals/:id", middleware.auth, middleware.recommend, middleware.linkedDoctor, async (request,response,next) => {
    const id = Number(request.params.id); const body = request.body;
    const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
    const contact = typeof body?.contact === "string" ? body.contact.trim() : "";
    const action = body?.action;
    if (!Number.isSafeInteger(id) || id <= 0 || provider.length > 180 || contact.length > 160 || !["save","refer","externalize"].includes(action) || (action === "refer" && !provider)) { response.status(400).json({ error:{ code:"invalid_referral" } }); return; }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute<RowDataPacket[]>("SELECT e.* FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons WHERE e.examenID=? AND c.clinic_id=? AND c.idmed=? FOR UPDATE",[id,Number(response.locals.auth.clinicId),Number(response.locals.doctorId)]);
      if (!rows.length) { await connection.rollback(); response.status(404).json({error:{code:"exam_not_found"}}); return; }
      const exam = rows[0];
      if (action === "externalize" && exam.execution_location === "internal") {
        const [results] = await connection.execute<RowDataPacket[]>("SELECT examenID FROM resultat WHERE examenID=?",[id]);
        const [billed] = await connection.execute<RowDataPacket[]>("SELECT id FROM clinic_invoice_items WHERE clinic_id=? AND source_type='exam' AND source_id=?",[Number(response.locals.auth.clinicId),id]);
        if (exam.statut === "Réalisé" || results.length || billed.length) { await connection.rollback(); response.status(409).json({error:{code:"exam_already_performed_or_billed"}}); return; }
        await connection.execute("UPDATE examen SET execution_location='external',external_provider=?,external_contact=?,referral_status='to_refer' WHERE examenID=?",[provider||null,contact||null,id]);
        await connection.execute("INSERT INTO exam_referral_events (exam_id,clinic_id,event_type,provider,actor_user_id) VALUES (?,?,'saved',?,?)",[id,Number(response.locals.auth.clinicId),provider||null,Number(response.locals.auth.sub)]);
        await connection.commit();response.json({saved:true});return;
      }
      if (action === "externalize") { await connection.rollback();response.status(409).json({error:{code:"referral_locked"}});return; }
      if (exam.execution_location !== "external" || exam.referral_status === "result_received" || (exam.referral_status === "referred" && !provider)) { await connection.rollback(); response.status(409).json({error:{code:"referral_locked"}}); return; }
      await connection.execute("UPDATE examen SET external_provider=?,external_contact=?,referral_status=IF(?='refer','referred',referral_status),referred_at=IF(?='refer',COALESCE(referred_at,CURRENT_TIMESTAMP),referred_at) WHERE examenID=?",[provider||null,contact||null,action,action,id]);
      await connection.execute("INSERT INTO exam_referral_events (exam_id,clinic_id,event_type,provider,actor_user_id) VALUES (?,?,?,?,?)",[id,Number(response.locals.auth.clinicId),action==='refer'?'referred':'saved',provider||null,Number(response.locals.auth.sub)]);
      await connection.commit(); response.json({saved:true});
    } catch(error){await connection.rollback();next(error);}finally{connection.release();}
  });
  app.get("/api/exam-referrals/:id/slip", middleware.auth, async (request,response,next) => {
    const id=Number(request.params.id);if(!Number.isSafeInteger(id)||id<=0){response.status(400).json({error:{code:"invalid_input"}});return;}
    try {
      const [rows]=await pool.execute<RowDataPacket[]>(`SELECT e.*,c.idmed,c.author_name,c.IdPat,p.NomPat,DATE_FORMAT(p.DateNaisPat,'%d/%m/%Y') AS birth_date,
        cl.name AS clinic_name,cl.address AS clinic_address,cl.phone AS clinic_phone,cl.national_id,cl.rccm,
        COALESCE(NULLIF(e.designationExamen,''),el.LIBELLE,e.typeExamen) AS exam_name,el.categorieExam,
        DATE_FORMAT(e.dateExamen,'%d/%m/%Y') AS planned_date,TIME_FORMAT(e.HeurExamen,'%H:%i') AS planned_time
        FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons INNER JOIN clinics cl ON cl.id=c.clinic_id
        INNER JOIN patient p ON p.IdPat=c.IdPat AND p.clinic_id=c.clinic_id LEFT JOIN examenlabo el ON el.id=e.idExamenLabo
        WHERE e.examenID=? AND c.clinic_id=?`,[id,Number(response.locals.auth.clinicId)]);
      if(!rows.length){response.status(404).json({error:{code:"exam_not_found"}});return;}
      const row=rows[0];if(!canView(response,row)){response.status(403).json({error:{code:"permission_denied"}});return;}
      if(row.execution_location!=='external'||!row.external_provider){response.status(409).json({error:{code:"referral_destination_required"}});return;}
      response.set({"Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'","X-Content-Type-Options":"nosniff"});
      response.type('html').send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bon d’orientation OR-${id}</title><style>body{font:15px/1.7 system-ui;color:#213d32;max-width:800px;margin:35px auto;padding:25px}header{border-bottom:2px solid #638773;padding-bottom:20px}h1{font-size:27px}h2{font-size:18px;margin-top:30px}.box{border:1px solid #ccdacf;padding:20px;border-radius:8px}small{color:#6b7f72}.toolbar{margin-bottom:25px}button{padding:10px 20px;cursor:pointer}@media print{.toolbar{display:none}body{margin:0;max-width:none}}</style></head><body><div class="toolbar"><button onclick="window.print()">Imprimer le bon d’orientation</button></div><header><h2>${escape(row.clinic_name)}</h2><div>${escape(row.clinic_address)} · ${escape(row.clinic_phone)}</div><small>ID NAT : ${escape(row.national_id)} · RCCM : ${escape(row.rccm)}</small></header><h1>Bon d’orientation pour examen externe</h1><p>Référence OR-${id} · Consultation #${Number(row.IDCons)}</p><div class="box"><strong>Patient : ${escape(row.NomPat)}</strong> · Dossier #${Number(row.IdPat)}<br>Naissance : ${escape(row.birth_date)}<br>Médecin prescripteur : ${escape(row.author_name)}</div><h2>Établissement destinataire</h2><p>${escape(row.external_provider)}<br>${escape(row.external_contact)}</p><h2>Examen recommandé</h2><div class="box"><strong>${escape(row.exam_name)}</strong><br>Catégorie : ${escape(row.categorieExam)}<br>Date prévue : ${escape(row.planned_date)} à ${escape(row.planned_time)}</div><p>Merci de remettre le compte rendu au patient pour le suivi dans la clinique d’origine.</p><small>Examen réalisé et facturé par l’établissement destinataire. Ce bon ne constitue pas une facture.</small><p style="margin-top:55px">Signature / cachet du médecin : ____________________</p></body></html>`);
    }catch(error){next(error);}
  });
  app.get("/api/exam-referrals/:id/report",middleware.auth,async(request,response,next)=>{
    const id=Number(request.params.id);if(!Number.isSafeInteger(id)||id<=0){response.status(400).json({error:{code:"invalid_input"}});return;}
    try{const[rows]=await pool.execute<RowDataPacket[]>("SELECT e.external_report,e.external_report_name,e.external_report_mime,c.idmed FROM examen e INNER JOIN consultation c ON c.IDCons=e.IDCons WHERE e.examenID=? AND c.clinic_id=? AND e.execution_location='external'",[id,Number(response.locals.auth.clinicId)]);
      if(!rows.length){response.status(404).json({error:{code:"exam_not_found"}});return;}if(!canView(response,rows[0])){response.status(403).json({error:{code:"permission_denied"}});return;}
      if(!rows[0].external_report){response.status(404).json({error:{code:"report_not_found"}});return;}
      response.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});response.attachment(rows[0].external_report_name);response.type(rows[0].external_report_mime);response.send(rows[0].external_report);
    }catch(error){next(error);}
  });
  app.put("/api/invoices/exam-prices",middleware.auth,middleware.invoiceWrite,async(request,response,next)=>{
    const body=request.body;const category=typeof body?.category==='string'?body.category.trim():'';const catalogId=Number(body?.catalogId);const unitPrice=Number(body?.unitPrice);
    if(typeof body?.unitPrice!=="number"||!Number.isFinite(unitPrice)||unitPrice<0||unitPrice>1_000_000_000||(!category&&!Number.isSafeInteger(catalogId))||category.length>55){response.status(400).json({error:{code:"invalid_fee"}});return;}
    try{const[rows]=await pool.execute<RowDataPacket[]>(category?"SELECT categorieExam,LIBELLE FROM examenlabo WHERE categorieExam=? LIMIT 1":"SELECT categorieExam,LIBELLE FROM examenlabo WHERE id=? LIMIT 1",[category||catalogId]);
      if(!rows.length){response.status(400).json({error:{code:"invalid_exam_catalog_item"}});return;}
      const code=category?`EXAM-CAT-${createHash('sha256').update(category.toLocaleLowerCase('fr')).digest('hex').slice(0,20).toUpperCase()}`:`EXAM-${catalogId}`;
      const label=category?`Examens : ${category}`:String(rows[0].LIBELLE);
      await pool.execute("INSERT INTO clinic_fee_catalog (clinic_id,fee_code,label,category,unit_price,active,exam_category) VALUES (?,?,?,'exam',?,1,?) ON DUPLICATE KEY UPDATE label=VALUES(label),unit_price=VALUES(unit_price),active=1,exam_category=VALUES(exam_category)",[Number(response.locals.auth.clinicId),code,label,unitPrice,category||null]);response.json({saved:true});
    }catch(error){next(error);}
  });
}
