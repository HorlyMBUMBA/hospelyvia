import type { Express, RequestHandler } from 'express';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import pool from './database.js';
import {rateLimit} from 'express-rate-limit';

export async function initializeSupport() {
 await pool.query(`CREATE TABLE IF NOT EXISTS support_tickets (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, clinic_id BIGINT UNSIGNED NOT NULL,
 user_id BIGINT UNSIGNED NOT NULL, subject VARCHAR(160) NOT NULL,
 priority ENUM('normal','urgent') NOT NULL, status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX support_owner(clinic_id,user_id), INDEX support_status(status,updated_at)) ENGINE=InnoDB`);
 const [columns]=await pool.query<RowDataPacket[]>('SHOW COLUMNS FROM support_tickets');
 if(!columns.some(c=>c.Field==='contact_email'))await pool.query('ALTER TABLE support_tickets ADD COLUMN contact_email VARCHAR(254) NULL');
 if(!columns.some(c=>c.Field==='contact_phone'))await pool.query('ALTER TABLE support_tickets ADD COLUMN contact_phone VARCHAR(40) NULL');
 await pool.query(`CREATE TABLE IF NOT EXISTS support_messages (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ticket_id BIGINT UNSIGNED NOT NULL,
 author VARCHAR(254) NOT NULL, is_support BOOLEAN NOT NULL, body TEXT NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE) ENGINE=InnoDB`);
}
export function registerSupport(app:Express, auth:RequestHandler, admin:RequestHandler) {
 const limiter=rateLimit({windowMs:60_000,limit:30,standardHeaders:'draft-8',legacyHeaders:false});
 for(const isAdmin of [false,true]) {
 const base=isAdmin?'/api/super-admin/support':'/api/support';
 app.use(base,limiter);
 const scope=isAdmin?'1=1':'t.clinic_id=? AND t.user_id=?';
 const params=(r: Parameters<RequestHandler>[1])=>isAdmin?[]:[r.locals.auth.clinicId,r.locals.auth.sub];
 const wrap=(fn:RequestHandler):RequestHandler=>(q,r,n)=>{Promise.resolve(fn(q,r,n)).catch(n);};
 app.get(base,isAdmin?admin:auth,wrap(async(_q,r)=>{
 const [tickets]=await pool.execute<RowDataPacket[]>(`SELECT t.*, c.name AS clinicName,u.name AS userName FROM support_tickets t LEFT JOIN clinics c ON c.id=t.clinic_id LEFT JOIN users u ON u.id=t.user_id WHERE ${scope} ORDER BY t.updated_at DESC,t.id DESC LIMIT 200`,params(r));
 r.set('Cache-Control','no-store').json({tickets});
 }));
 app.get(base+'/:id',isAdmin?admin:auth,wrap(async(q,r)=>{
 const [rows]=await pool.execute<RowDataPacket[]>(`SELECT t.* FROM support_tickets t WHERE t.id=? AND ${scope}`,[String(q.params.id),...params(r)]);
 if(!rows.length){r.sendStatus(404);return;}
 const [messages]=await pool.execute<RowDataPacket[]>('SELECT id,author,is_support,body,created_at FROM support_messages WHERE ticket_id=? ORDER BY id',[rows[0].id]);
 r.set('Cache-Control','no-store').json({ticket:rows[0],messages});
 }));
 app.post(base+(isAdmin?'/:id/messages':''),isAdmin?admin:auth,wrap(async(q,r)=>{
 const b=q.body??{}; const body=typeof b.body==='string'?b.body.trim():'';
 const subject=typeof b.subject==='string'?b.subject.trim():'';
 const email=typeof b.contactEmail==='string'?b.contactEmail.trim():'';
 const phone=typeof b.contactPhone==='string'?b.contactPhone.trim():'';
 if(!isAdmin&&((b.contactEmail!=null&&typeof b.contactEmail!=='string')||(b.contactPhone!=null&&typeof b.contactPhone!=='string')||email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||phone.length>40||(phone&&(!/^[+\d\s().-]+$/.test(phone)||phone.replace(/\D/g,'').length<6)))){r.status(400).json({error:{code:'invalid_contact'}});return;}
 if(!body||body.length>5000||(!isAdmin&&(!subject||subject.length>160||!['normal','urgent'].includes(b.priority)))){r.status(400).json({error:{code:'invalid_input'}});return;}
 const c=await pool.getConnection();try{await c.beginTransaction();let ticketId:number;
 if(isAdmin){const [rows]=await c.execute<RowDataPacket[]>('SELECT id FROM support_tickets WHERE id=? FOR UPDATE',[String(q.params.id)]);if(!rows.length){await c.rollback();r.sendStatus(404);return;}ticketId=rows[0].id;}
 else{const [result]=await c.execute<ResultSetHeader>('INSERT INTO support_tickets(clinic_id,user_id,subject,priority,contact_email,contact_phone) VALUES (?,?,?,?,?,?)',[r.locals.auth.clinicId,r.locals.auth.sub,subject,b.priority,email||null,phone||null]);ticketId=result.insertId;}
 await c.execute('INSERT INTO support_messages(ticket_id,author,is_support,body) VALUES (?,?,?,?)',[ticketId,isAdmin?r.locals.superAdminEmail:String(r.locals.auth.sub),isAdmin,body]);
 await c.execute("UPDATE support_tickets SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[isAdmin?'in_progress':'open',ticketId]);
 await c.commit();r.status(201).json({id:ticketId});}catch(e){await c.rollback();throw e;}finally{c.release();}
 }));
 if(!isAdmin)app.post(base+'/:id/messages',auth,wrap(async(q,r)=>{
 const body=typeof q.body?.body==='string'?q.body.body.trim():'';if(!body||body.length>5000){r.sendStatus(400);return;}
 const c=await pool.getConnection();try{await c.beginTransaction();const [rows]=await c.execute<RowDataPacket[]>(`SELECT t.id FROM support_tickets t WHERE t.id=? AND ${scope} FOR UPDATE`,[String(q.params.id),...params(r)]);if(!rows.length){await c.rollback();r.sendStatus(404);return;}
 await c.execute('INSERT INTO support_messages(ticket_id,author,is_support,body) VALUES (?,?,0,?)',[rows[0].id,String(r.locals.auth.sub),body]);await c.execute("UPDATE support_tickets SET status='open',updated_at=CURRENT_TIMESTAMP WHERE id=?",[rows[0].id]);await c.commit();r.status(201).json({id:rows[0].id});}catch(e){await c.rollback();throw e;}finally{c.release();}
 }));
 if(isAdmin)app.patch(base+'/:id',admin,wrap(async(q,r)=>{if(!['open','in_progress','resolved'].includes(q.body?.status)){r.sendStatus(400);return;}const [result]=await pool.execute<ResultSetHeader>('UPDATE support_tickets SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[q.body.status,String(q.params.id)]);r.sendStatus(result.affectedRows?204:404);}));
 }
}
