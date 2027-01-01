import assert from 'node:assert/strict';import express from 'express';import mysql from 'mysql2/promise';import {randomBytes,randomUUID} from 'node:crypto';
import {initializePublicContact,registerPublicContact,registerContactAdministration} from '../dist-server/server/public-contact.js';
const name='hospelyvia_contact_test_'+randomBytes(6).toString('hex');const db= mysql.createPool({host:'127.0.0.1',user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??'',connectionLimit:3});let server;const inbox=[];let fail=false;let n=0;
try{
 assert.match(name,/^hospelyvia_contact_test_[a-f0-9]{12}$/);await db.query('CREATE DATABASE ??',[name]);await db.end();
 const test=mysql.createPool({host:'127.0.0.1',user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??'',database:name,connectionLimit:3});
 try{
 await initializePublicContact(test);await initializePublicContact(test);
 const app=express();app.set('trust proxy',1);app.use(express.json());const transport={sendMail:async m=>{inbox.push(m);if(fail)throw Error('SMTP interrupted');return{rejected:[]};}};
 const auth=(_q,r,next)=>{if(_q.headers['x-test-admin']!=='yes'){r.sendStatus(403);return;}r.locals.superAdminEmail='admin@test.invalid';next();};
 registerPublicContact(app,test);registerContactAdministration(app,auth,test,transport,'Hospelyvia <site@test.invalid>');server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
 const req=(path,method='GET',data,admin=false)=>fetch(base+path,{method,headers:{'Content-Type':'application/json','X-Forwarded-For':`192.0.2.${++n}`,...(admin?{'X-Test-Admin':'yes'}:{})},body:data?JSON.stringify(data):undefined});
 const api='/api/public/contact',admin='/api/super-admin/contact-messages';const body={name:'<Test>',email:'visitor@test.invalid',message:'Un message <script>test</script>',requestKey:randomUUID()};
 assert.equal((await req(admin)).status,403);assert.equal((await req(api,'POST',{...body,email:'bad'})).status,400);
 assert.equal((await req(api,'POST',body)).status,202);assert.equal(inbox.length,0,'Public contact never sends an email');
 assert.equal((await req(api,'POST',body)).status,202);assert.equal(inbox.length,0);assert.equal((await req(api,'POST',{...body,message:'Changed message'})).status,409);
 let rows=(await(await req(admin,'GET',undefined,true)).json()).messages;assert.equal(rows.length,1);const id=rows[0].id;assert.equal(rows[0].status,'new');assert.equal('notification_status' in rows[0],false);
 assert.equal((await req(admin+'/'+id)).status,403);let detail=await(await req(admin+'/'+id,'GET',undefined,true)).json();assert.equal(detail.message.status,'read');assert.equal(detail.replies.length,0);
 const reply={body:'Bonjour, réponse de vérification <test>.',requestKey:randomUUID()};assert.equal((await req(admin+'/'+id+'/replies','POST',reply,true)).status,201);assert.equal(inbox.at(-1).to,body.email);assert.equal(inbox.at(-1).from,'Hospelyvia <site@test.invalid>');assert.ok(inbox.at(-1).html.includes('&lt;test&gt;'));const sent=inbox.length;assert.equal((await req(admin+'/'+id+'/replies','POST',reply,true)).status,200);assert.equal(inbox.length,sent);assert.equal((await req(admin+'/'+id+'/replies','POST',{...reply,body:'Changed'},true)).status,409);
 detail=await(await req(admin+'/'+id,'GET',undefined,true)).json();assert.equal(detail.message.status,'replied');assert.equal(detail.replies.length,1);assert.equal(detail.replies[0].delivery,'sent');
 fail=true;const beforeContact=inbox.length;assert.equal((await req(api,'POST',{...body,requestKey:randomUUID()})).status,202);assert.equal(inbox.length,beforeContact,'Contact works without SMTP and sends no notification');rows=(await(await req(admin+'?status=new','GET',undefined,true)).json()).messages;assert.equal(rows.length,1);assert.equal('notification_status' in rows[0],false);
 const uncertain={body:'Réponse dont le résultat SMTP est incertain.',requestKey:randomUUID()};await req(admin+'/'+id+'/replies','POST',uncertain,true);const attempts=inbox.length;await req(admin+'/'+id+'/replies','POST',uncertain,true);assert.equal(inbox.length,attempts);detail=await(await req(admin+'/'+id,'GET',undefined,true)).json();assert.equal(detail.replies.at(-1).delivery,'unknown');
 assert.equal((await req(admin+'/'+id,'PATCH',{status:'closed'},true)).status,204);rows=(await(await req(admin+'?status=closed','GET',undefined,true)).json()).messages;assert.equal(rows.length,1);
 console.log('Contact : conservation en base, lecture et filtres super admin, isolation, archivage, réponses SMTP, anti-doublon et panne SMTP vérifiés sans envoi externe.');
 }finally{if(server)await new Promise(r=>server.close(r));await test.end();}
}finally{const clean=await mysql.createConnection({host:'127.0.0.1',user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});await clean.query('DROP DATABASE IF EXISTS ??',[name]);await clean.end();}
