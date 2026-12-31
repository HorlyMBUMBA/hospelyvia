import {randomBytes,createHash} from 'node:crypto';
import bcrypt from 'bcryptjs';
import type {Express,RequestHandler} from 'express';
import type {Pool,RowDataPacket,ResultSetHeader,PoolConnection} from 'mysql2/promise';
import type {Transporter} from 'nodemailer';
import {subscriptionPlans} from '../shared/subscriptions.js';

export async function initializeRegistrations(db:Pool){
 await db.query(`CREATE TABLE IF NOT EXISTS clinic_registrations (
 clinic_id BIGINT UNSIGNED PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL UNIQUE,
 requested_plan ENUM('trial','standard','professional') NOT NULL,
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
 expires_at DATETIME NULL,verified_at DATETIME NULL,last_sent_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
}
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function registrationMail(name:string,clinic:string,url:string){
 const safeUrl=escape(url);
 return {subject:'Confirmez votre espace Hospelyvia — Évaluation gratuite',
 text:`Bonjour ${name},\n\nVotre espace ${clinic} a été créé. Confirmez votre adresse pour activer votre évaluation gratuite de 30 jours :\n${url}\n\nCe lien est valable 24 heures et ne peut activer que votre inscription. Aucun paiement n’est demandé. Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.\n\nHospelyvia — Développé par Homni Services`,
 html:`<!doctype html><html lang="fr"><body style="margin:0;background:#f1f6f3;font-family:Arial,sans-serif;color:#294535"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:32px 12px"><table role="presentation" width="100%" style="max-width:600px;margin:auto;background:white;border-radius:18px;border:1px solid #dce9e0" cellspacing="0" cellpadding="0"><tr><td style="padding:32px;background:#205c3b;color:white;border-radius:18px 18px 0 0"><strong style="font-size:28px">Hospelyvia</strong><p style="margin-bottom:0">Votre parcours de soins connecté</p></td></tr><tr><td style="padding:32px;line-height:1.7"><p style="color:#31784b;font-weight:bold">VOTRE ESPACE EST CRÉÉ</p><h1 style="font-size:25px;line-height:1.3">Bienvenue, ${escape(name)}</h1><p>L’espace de <strong>${escape(clinic)}</strong> est prêt à être confirmé.</p><p>Activez votre <strong>évaluation gratuite de 30 jours</strong> en confirmant votre adresse e-mail. L’essai commence à la confirmation. Aucun paiement n’est demandé.</p><p style="margin:30px 0"><a href="${safeUrl}" style="display:inline-block;padding:16px 24px;background:#246d43;color:white;text-decoration:none;border-radius:9px;font-weight:bold">Confirmer mon adresse et activer mon espace</a></p><p>Le lien est valable <strong>24 heures</strong>. Une page vous demandera de confirmer votre choix avant l’activation.</p><p style="font-size:13px;color:#607268">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :</p><p style="font-size:12px;word-break:break-all"><a href="${safeUrl}">${safeUrl}</a></p><p style="font-size:13px;color:#607268">Vous n’avez pas demandé cet espace ? Ignorez simplement ce message. Ne communiquez jamais votre mot de passe par e-mail.</p></td></tr><tr><td style="padding:22px 32px;border-top:1px solid #e5eee8;font-size:12px;color:#657c6b">Hospelyvia · Développé par <strong>Homni Services</strong></td></tr></table></td></tr></table></body></html>`};
}
type Dependencies={db:Pool;limit:RequestHandler;mail:Transporter|null;from:string|undefined;baseUrl:string;ensureTrial:(c:PoolConnection,id:number,actor:string)=>Promise<void>};
export function registerRegistrationRoutes(app:Express,deps:Dependencies){
 const {db,limit,mail,from}=deps;
 const base=new URL(deps.baseUrl);if(!['http:','https:'].includes(base.protocol)||base.username||base.password||(process.env.NODE_ENV==='production'&&base.protocol!=='https:'))throw Error('APP_BASE_URL invalide : utilisez l’adresse HTTPS publique du site en production');
 async function deliver(name:string,clinic:string,email:string,token:string){
  if(!mail||!from)return 'not_configured';
  const url=new URL('/confirmation-compte',base);url.hash=new URLSearchParams({token}).toString();
  try{const result=await mail.sendMail({from,to:email,...registrationMail(name,clinic,url.toString())});return result.rejected?.length?'failed':'sent';}catch{return 'failed';}
 }
 app.post('/api/auth/register',limit,async(req,res,next)=>{
  const b=req.body;const plan=b?.plan??'trial';const email=typeof b?.email==='string'?b.email.trim().toLowerCase():'';
  const clinic=typeof b?.clinicName==='string'?b.clinicName.trim():'';const name=typeof b?.adminName==='string'?b.adminName.trim():'';const password=typeof b?.password==='string'?b.password:'';
  if(!clinic||clinic.length>160||!name||name.length>140||!email||email.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)||Buffer.byteLength(password)<8||Buffer.byteLength(password)>72||!subscriptionPlans.some(p=>p.id===plan)||(b.setupContactConsent!==undefined&&typeof b.setupContactConsent!=='boolean')){res.status(400).json({error:{code:'invalid_input'}});return;}
  const connection=await db.getConnection();let committed=false;
  try{
   const passwordHash=await bcrypt.hash(password,12);const token=plan==='trial'?randomBytes(32).toString('hex'):null;
   await connection.beginTransaction();
   const [c]=await connection.execute<ResultSetHeader>("INSERT INTO clinics(name,setup_contact_consent,status) VALUES(?,?,'pending')",[clinic,b.setupContactConsent===true]);
   const [u]=await connection.execute<ResultSetHeader>('INSERT INTO users(clinic_id,name,email,password_hash) VALUES(?,?,?,?)',[c.insertId,name,email,passwordHash]);
   await connection.execute("INSERT IGNORE INTO entite(clinic_id,nom_entite) VALUES(?,'Privé')",[c.insertId]);
   await connection.execute('INSERT INTO clinic_registrations(clinic_id,user_id,requested_plan,token_hash,expires_at,last_sent_at) VALUES(?,?,?,?,IF(? IS NULL,NULL,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 24 HOUR)),IF(? IS NULL,NULL,UTC_TIMESTAMP()))',[c.insertId,u.insertId,plan,token?hash(token):null,token,token]);
   await connection.commit();committed=true;
   const delivery=token?await deliver(name,clinic,email,token):'not_required';
   res.status(201).json({status:plan==='trial'?'email_confirmation_required':'pending',plan,clinicName:clinic,adminName:name,email,delivery});
  }catch(error){if(!committed)await connection.rollback();if((error as {code?:string}).code==='ER_DUP_ENTRY'){res.status(409).json({error:{code:'email_exists'}});return;}next(error);}finally{connection.release();}
 });
 app.post('/api/auth/registration/confirm',limit,async(req,res,next)=>{
  const token=req.body?.token;if(typeof token!=='string'||!/^([a-f0-9]{64})$/.test(token)){res.status(400).json({error:{code:'confirmation_invalid'}});return;}
  const c=await db.getConnection();try{
   const [found]=await c.execute<RowDataPacket[]>('SELECT clinic_id FROM clinic_registrations WHERE token_hash=?',[hash(token)]);
   if(!found.length){res.status(400).json({error:{code:'confirmation_invalid'}});return;}
   await c.beginTransaction();
   const [clinics]=await c.execute<RowDataPacket[]>('SELECT status FROM clinics WHERE id=? FOR UPDATE',[found[0].clinic_id]);
   const [rows]=await c.execute<RowDataPacket[]>('SELECT *,expires_at>UTC_TIMESTAMP() AS valid FROM clinic_registrations WHERE clinic_id=? AND token_hash=? FOR UPDATE',[found[0].clinic_id,hash(token)]);const row=rows[0];
   if(!row||row.requested_plan!=='trial'){await c.rollback();res.status(400).json({error:{code:'confirmation_invalid'}});return;}
   if(row.verified_at){await c.commit();res.json({status:'already_confirmed'});return;}
   if(!row.valid){await c.rollback();res.status(410).json({error:{code:'confirmation_expired'}});return;}
   if(clinics[0]?.status==='suspended'){await c.rollback();res.status(403).json({error:{code:'account_suspended'}});return;}
   await c.execute('UPDATE clinic_registrations SET verified_at=UTC_TIMESTAMP() WHERE clinic_id=?',[row.clinic_id]);
   await c.execute("UPDATE clinics SET status='active',reviewed_at=CURRENT_TIMESTAMP,reviewed_by='email_confirmation' WHERE id=?",[row.clinic_id]);
   await deps.ensureTrial(c,Number(row.clinic_id),'email_confirmation');await c.commit();res.json({status:'confirmed'});
  }catch(error){await c.rollback();next(error);}finally{c.release();}
 });
 app.post('/api/auth/registration/resend',limit,async(req,res,next)=>{
  const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
  if(!email||email.length>254){res.status(400).json({error:{code:'invalid_input'}});return;}
  if(!mail||!from){res.status(503).json({error:{code:'confirmation_mail_unavailable'}});return;}
  const c=await db.getConnection();try{
   await c.beginTransaction();
   const [lookup]=await c.execute<RowDataPacket[]>('SELECT r.clinic_id FROM clinic_registrations r JOIN users u ON u.id=r.user_id WHERE u.email=?',[email]);
   if(lookup[0])await c.execute('SELECT id FROM clinics WHERE id=? FOR UPDATE',[lookup[0].clinic_id]);
   const [rows]=await c.execute<RowDataPacket[]>(`SELECT r.*,u.email,u.name,c.name AS clinic_name FROM clinic_registrations r JOIN users u ON u.id=r.user_id JOIN clinics c ON c.id=r.clinic_id WHERE u.email=? AND r.requested_plan='trial' AND r.verified_at IS NULL AND c.status='pending' FOR UPDATE`,[email]);
   const row=rows[0];let token:string|undefined;
   if(row){const [due]=await c.execute<RowDataPacket[]>('SELECT last_sent_at IS NULL OR last_sent_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 60 SECOND) AS due FROM clinic_registrations WHERE clinic_id=?',[row.clinic_id]);if(due[0].due){token=randomBytes(32).toString('hex');await c.execute('UPDATE clinic_registrations SET token_hash=?,expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 24 HOUR),last_sent_at=UTC_TIMESTAMP() WHERE clinic_id=?',[hash(token),row.clinic_id]);}}
   await c.commit();if(token)await deliver(String(row.name),String(row.clinic_name),email,token);
   res.status(202).json({status:'accepted'});
  }catch(error){await c.rollback();next(error);}finally{c.release();}
 });
}
