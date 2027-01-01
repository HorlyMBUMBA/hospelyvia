import type {Express,RequestHandler} from 'express';
import type {Pool,RowDataPacket,ResultSetHeader} from 'mysql2/promise';
import type {Transporter} from 'nodemailer';
import {rateLimit} from 'express-rate-limit';
import {createHash,randomUUID} from 'node:crypto';
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const keyValid=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{16,64}$/.test(v);
export async function initializePublicContact(db:Pool){
 await db.query(`CREATE TABLE IF NOT EXISTS public_contact_messages (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,request_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 content_hash CHAR(64) NOT NULL,name VARCHAR(140) NOT NULL,email VARCHAR(254) NOT NULL,body TEXT NOT NULL,
 status ENUM('new','read','replied','closed') NOT NULL DEFAULT 'new',notification_status VARCHAR(20) NOT NULL DEFAULT 'pending',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX contact_status(status,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await db.query(`CREATE TABLE IF NOT EXISTS public_contact_replies (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,contact_id BIGINT UNSIGNED NOT NULL,request_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 author VARCHAR(254) NOT NULL,body TEXT NOT NULL,delivery ENUM('sending','sent','failed','unknown') NOT NULL DEFAULT 'sending',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,sent_at DATETIME NULL,
 UNIQUE KEY contact_reply_request(contact_id,request_key),FOREIGN KEY(contact_id) REFERENCES public_contact_messages(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export function registerPublicContact(app:Express,mail:Transporter|null,from:string|undefined,db:Pool){
 const limiter=rateLimit({windowMs:3600000,limit:5,standardHeaders:'draft-8',legacyHeaders:false});
 app.post('/api/public/contact',limiter,async(req,res,next)=>{
  const b=req.body??{};const name=typeof b.name==='string'?b.name.trim():'';const email=typeof b.email==='string'?b.email.trim():'';const message=typeof b.message==='string'?b.message.trim():'';
  if(b.website||!name||name.length>140||email.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)||message.length<10||message.length>5000||(b.requestKey!==undefined&&!keyValid(b.requestKey))){res.status(400).json({error:{code:'invalid_input'}});return;}
  const requestKey=b.requestKey??randomUUID();const hash=createHash('sha256').update(JSON.stringify([name,email,message])).digest('hex');let id:number;
  try{
   try{const [saved]=await db.execute<ResultSetHeader>('INSERT INTO public_contact_messages(request_key,content_hash,name,email,body) VALUES(?,?,?,?,?)',[requestKey,hash,name,email,message]);id=saved.insertId;}
   catch(error){if((error as {code?:string}).code!=='ER_DUP_ENTRY')throw error;const [existing]=await db.execute<RowDataPacket[]>('SELECT id,content_hash FROM public_contact_messages WHERE request_key=?',[requestKey]);if(existing[0]?.content_hash!==hash){res.status(409).json({error:{code:'contact_request_changed'}});return;}res.status(202).json({saved:true});return;}
   const to=process.env.CONTACT_TO?.trim()||from;let delivery='unavailable';
   if(mail&&from&&to){try{await db.execute("UPDATE public_contact_messages SET notification_status='sending' WHERE id=?",[id]);const result=await mail.sendMail({from,to,replyTo:{name,address:email},subject:`Hospelyvia — Nouveau message du site public #${id}`,text:`De : ${name}\nE-mail : ${email}\n\n${message}\n\nMessage #${id} disponible dans l’administration Hospelyvia.`,html:`<div style="font-family:Arial,sans-serif;color:#264b36;max-width:620px;margin:auto;padding:28px;border:1px solid #dce8df;border-radius:16px"><h1>Hospelyvia</h1><h2>Nouveau message #${id}</h2><p><strong>${escape(name)}</strong> · ${escape(email)}</p><div style="white-space:pre-wrap;background:#f1f7f3;padding:20px">${escape(message)}</div><p>Ce message est aussi conservé dans l’administration Hospelyvia.</p></div>`});delivery=result.rejected?.length?'failed':'sent';}catch{delivery='unknown';}}
   await db.execute('UPDATE public_contact_messages SET notification_status=? WHERE id=?',[delivery,id]);res.status(202).json({saved:true});
  }catch(error){next(error);}
 });
}
export function registerContactAdministration(app:Express,auth:RequestHandler,db:Pool,mail:Transporter|null,from:string|undefined){
 const base='/api/super-admin/contact-messages';app.use(base,auth,rateLimit({windowMs:60000,limit:60,standardHeaders:'draft-8',legacyHeaders:false}));
 app.get(base,async(req,res,next)=>{try{const search=typeof req.query.search==='string'?req.query.search.trim().slice(0,140):'';const status=typeof req.query.status==='string'?req.query.status:'';if(status&&!['new','read','replied','closed'].includes(status)){res.sendStatus(400);return;}const [messages]=await db.execute<RowDataPacket[]>(`SELECT id,name,email,body,status,notification_status,created_at,updated_at FROM public_contact_messages WHERE (?='' OR status=?) AND (?='' OR LOCATE(?,name)>0 OR LOCATE(?,email)>0 OR LOCATE(?,body)>0) ORDER BY created_at DESC,id DESC LIMIT 100`,[status,status,search,search,search,search]);res.set('Cache-Control','no-store').json({messages});}catch(e){next(e);}});
 app.get(base+'/:id',async(req,res,next)=>{try{const [rows]=await db.execute<RowDataPacket[]>('SELECT id,name,email,body,status,notification_status,created_at FROM public_contact_messages WHERE id=?',[String(req.params.id)]);if(!rows.length){res.sendStatus(404);return;}await db.execute("UPDATE public_contact_messages SET status='read' WHERE id=? AND status='new'",[rows[0].id]);if(rows[0].status==='new')rows[0].status='read';const [replies]=await db.execute<RowDataPacket[]>('SELECT id,author,body,delivery,created_at,sent_at FROM public_contact_replies WHERE contact_id=? ORDER BY id',[rows[0].id]);res.set('Cache-Control','no-store').json({message:rows[0],replies});}catch(e){next(e);}});
 app.patch(base+'/:id',async(req,res,next)=>{if(!['read','closed'].includes(req.body?.status)){res.sendStatus(400);return;}try{const [r]=await db.execute<ResultSetHeader>('UPDATE public_contact_messages SET status=? WHERE id=?',[req.body.status,String(req.params.id)]);res.sendStatus(r.affectedRows?204:404);}catch(e){next(e);}});
 app.post(base+'/:id/replies',async(req,res,next)=>{
  const text=typeof req.body?.body==='string'?req.body.body.trim():'';const key=req.body?.requestKey;
  if(!text||text.length>5000||!keyValid(key)){res.sendStatus(400);return;}
  if(!mail||!from){res.status(503).json({error:{code:'contact_mail_unavailable'}});return;}
  let id:number;
  try{
   const [contacts]=await db.execute<RowDataPacket[]>('SELECT id,name,email FROM public_contact_messages WHERE id=?',[String(req.params.id)]);const contact=contacts[0];if(!contact){res.sendStatus(404);return;}
   try{const [r]=await db.execute<ResultSetHeader>('INSERT INTO public_contact_replies(contact_id,request_key,author,body) VALUES(?,?,?,?)',[contact.id,key,String(res.locals.superAdminEmail),text]);id=r.insertId;}
   catch(error){if((error as {code?:string}).code!=='ER_DUP_ENTRY')throw error;const [previous]=await db.execute<RowDataPacket[]>('SELECT body,delivery FROM public_contact_replies WHERE contact_id=? AND request_key=?',[contact.id,key]);if(previous[0]?.body!==text){res.sendStatus(409);return;}res.json({delivery:previous[0].delivery,replayed:true});return;}
   let delivery='unknown';try{const result=await mail.sendMail({from,to:contact.email,replyTo:from,subject:`Hospelyvia — Réponse à votre message #${contact.id}`,text:`Bonjour ${contact.name},\n\n${text}\n\nÉquipe Hospelyvia — Homni Services`,html:`<div style="font-family:Arial,sans-serif;color:#264b36;max-width:620px;margin:auto;padding:28px;border:1px solid #dce8df;border-radius:16px"><h1>Hospelyvia</h1><p>Bonjour ${escape(String(contact.name))},</p><div style="white-space:pre-wrap;line-height:1.7">${escape(text)}</div><hr><p>Équipe Hospelyvia · Homni Services</p></div>`});delivery=result.rejected?.length?'failed':'sent';}catch{/* A lost SMTP response does not authorize replay. */}
   await db.execute("UPDATE public_contact_replies SET delivery=?,sent_at=IF(?='sent',UTC_TIMESTAMP(),NULL) WHERE id=?",[delivery,delivery,id]);if(delivery==='sent')await db.execute("UPDATE public_contact_messages SET status='replied' WHERE id=?",[contact.id]);res.status(201).json({delivery});
  }catch(e){next(e);}
 });
}
