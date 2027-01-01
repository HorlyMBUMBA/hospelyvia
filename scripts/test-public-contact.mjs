import assert from 'node:assert/strict';
import express from 'express';
import {registerPublicContact} from '../dist-server/server/public-contact.js';
const app=express();app.use(express.json());let captured,fail=false;
registerPublicContact(app,{sendMail:async value=>{if(fail)throw Error('SMTP down');captured=value;return{rejected:[]};}},'site@example.invalid');
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const url=`http://127.0.0.1:${server.address().port}/api/public/contact`;
const send=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
try{
 assert.equal((await send({name:'Test',email:'bad',message:'Message de vérification'})).status,400);
 assert.equal((await send({name:'Test',email:'test@example.invalid',message:'Message de vérification',website:'robot'})).status,400);
 const body={name:'<Test>',email:'test@example.invalid',message:'Message de vérification <script>alert(1)</script>'};
 assert.equal((await send(body)).status,202);assert.equal(captured.replyTo.address,body.email);assert.equal(captured.to,process.env.CONTACT_TO||'site@example.invalid');assert.ok(captured.html.includes('&lt;script&gt;'));assert.ok(!captured.html.includes('<script>'));
 fail=true;assert.equal((await send(body)).status,503);
 console.log('Contact public : validation, anti-robot, destinataire, échappement HTML et panne SMTP vérifiés sans envoi externe.');
}finally{await new Promise(r=>server.close(r));}
