import type {Express} from 'express';
import type {Transporter} from 'nodemailer';
import {rateLimit} from 'express-rate-limit';
export function registerPublicContact(app:Express,mail:Transporter|null,from:string|undefined){
 const limiter=rateLimit({windowMs:3600000,limit:5,standardHeaders:'draft-8',legacyHeaders:false});
 app.post('/api/public/contact',limiter,async(req,res,next)=>{
  const b=req.body??{};
  if(b.website){res.status(400).json({error:{code:'invalid_input'}});return;}
  const name=typeof b.name==='string'?b.name.trim():'';
  const email=typeof b.email==='string'?b.email.trim():'';
  const message=typeof b.message==='string'?b.message.trim():'';
  if(!name||name.length>140||email.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)||message.length<10||message.length>5000){res.status(400).json({error:{code:'invalid_input'}});return;}
  const to=process.env.CONTACT_TO?.trim()||from;
  if(!mail||!from||!to){res.status(503).json({error:{code:'contact_unavailable'}});return;}
  const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  try{
   const result=await mail.sendMail({from,to,replyTo:{name,address:email},subject:'Hospelyvia — Nouveau message du site public',text:`De : ${name}\nE-mail : ${email}\n\n${message}`,html:`<div style="font-family:Arial,sans-serif;color:#264b36;max-width:620px;margin:auto;padding:28px;border:1px solid #dce8df;border-radius:16px"><h1 style="font-size:24px">Hospelyvia</h1><h2 style="font-size:19px">Nouveau message du site public</h2><p><strong>${escape(name)}</strong> · ${escape(email)}</p><div style="padding:20px;background:#f1f7f3;white-space:pre-wrap;border-radius:10px">${escape(message)}</div><p style="font-size:12px;color:#6b7e70">Vous pouvez répondre directement à cet e-mail.</p></div>`});
   if(result.rejected?.length){res.status(503).json({error:{code:'contact_unavailable'}});return;}
   res.status(202).json({sent:true});
  }catch(error){if(error instanceof Error){res.status(503).json({error:{code:'contact_unavailable'}});return;}next(error);}
 });
}
