import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const name='hospelyvia_registration_test_'+randomBytes(6).toString('hex');
const db=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
const inbox=[],sockets=new Set();let api,smtp;
const password=randomBytes(18).toString('hex');let requestId=0;
try{
 assert.match(name,/^hospelyvia_registration_test_[a-f0-9]{12}$/);await db.query('CREATE DATABASE ??',[name]);
 const [tables]=await db.execute("SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE'",[process.env.MYSQL_DATABASE??'eclinic_db']);
 for(const row of tables)await db.query('CREATE TABLE ??.?? LIKE ??.??',[name,row.TABLE_NAME,process.env.MYSQL_DATABASE??'eclinic_db',row.TABLE_NAME]);
 const modules=[...(await readFile('shared/permissions.ts','utf8')).matchAll(/id: "([a-zA-Z]+)"/g)].map(m=>m[1]);
 for(const id of ['trial','standard','professional'])await db.query('INSERT INTO ??.subscription_plans(id,modules,price_usd) VALUES(?,?,0)',[name,id,JSON.stringify(modules)]);
 await db.query("INSERT INTO ??.users(name,email,password_hash,role,clinic_id) VALUES('Test admin','registration-admin@test.invalid',?,'super_admin',NULL)",[name,await bcrypt.hash(password,4)]);
 smtp=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.setEncoding('utf8');socket.write('220 localhost test SMTP\r\n');let buffer='',data=false;socket.on('data',chunk=>{buffer+=chunk;while(true){if(data){const end=buffer.indexOf('\r\n.\r\n');if(end<0)return;inbox.push(buffer.slice(0,end).replace(/=\r\n/g,'').replace(/=([0-9A-F]{2})/g,(_,h)=>String.fromCharCode(parseInt(h,16))));buffer=buffer.slice(end+5);data=false;socket.write('250 OK\r\n');continue;}const end=buffer.indexOf('\r\n');if(end<0)return;const command=buffer.slice(0,end).toUpperCase();buffer=buffer.slice(end+2);if(command.startsWith('EHLO')||command.startsWith('HELO'))socket.write('250-localhost\r\n250 HELP\r\n');else if(command==='DATA'){data=true;socket.write('354 end with dot\r\n');}else if(command==='QUIT'){socket.end('221 bye\r\n');return;}else socket.write('250 OK\r\n');}});});smtp.listen(0,'127.0.0.1');await once(smtp,'listening');
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 api=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,NODE_ENV:'test',PORT:String(port),TRUST_PROXY:'1',MYSQL_DATABASE:name,SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_SECURE:'false',SMTP_USER:'',SMTP_PASSWORD:'',MAIL_FROM:'Hospelyvia <no-reply@test.invalid>',APP_BASE_URL:'http://127.0.0.1:5178',JWT_SECRET:'registration-test-secret-with-more-than-thirty-two-characters'},stdio:['ignore','pipe','pipe']});
 let output='';api.stdout.on('data',b=>output+=b);api.stderr.on('data',b=>output+=b);
 const base=`http://127.0.0.1:${port}`;for(let i=0;i<100;i++){if(api.exitCode!==null)throw Error('API test arrêtée');try{if((await fetch(base+'/api/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));if(i===99)throw Error('API non démarrée');}
 const request=(path,body,cookie,method='POST')=>fetch(base+path,{method,headers:{'Content-Type':'application/json','X-Forwarded-For':`192.0.2.${++requestId}`,...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const register=(email,plan='trial')=>request('/api/auth/register',{clinicName:'Clinique <test>',adminName:'Compte <test>',email,password,plan});
 const login=email=>request('/api/auth/login',{email,password});
 const token=()=>{const match=/#token=([a-f0-9]{64})/.exec(inbox.at(-1));assert.ok(match,'Lien de confirmation présent dans le mail');return match[1];};
 const first=await register('trial@test.invalid');assert.equal(first.status,201);const receipt=await first.json();assert.equal(receipt.status,'email_confirmation_required');assert.equal(receipt.delivery,'sent');assert.ok(!('password' in receipt));assert.equal(inbox.length,1);assert.ok(inbox[0].includes('&lt;test&gt;'));const original=token();
 const [[registration]]=await db.query('SELECT * FROM ??.clinic_registrations LIMIT 1',[name]);assert.notEqual(registration.token_hash,original);assert.equal(registration.token_hash.length,64);
 assert.equal((await login('trial@test.invalid')).status,403);
 const admin=await login('registration-admin@test.invalid');assert.equal(admin.status,200);const cookie=admin.headers.get('set-cookie').split(';')[0];
 assert.equal((await request(`/api/super-admin/clinics/${registration.clinic_id}/status`,{status:'active'},cookie,'PATCH')).status,409,'Admin cannot bypass trial email verification');
 assert.equal((await request('/api/auth/registration/confirm',{token:'bad'})).status,400);
 await db.query('UPDATE ??.clinic_registrations SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY)',[name]);assert.equal((await request('/api/auth/registration/confirm',{token:original})).status,410);
 await db.query('UPDATE ??.clinic_registrations SET last_sent_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 MINUTE)',[name]);assert.equal((await request('/api/auth/registration/resend',{email:'trial@test.invalid'})).status,202);assert.equal(inbox.length,2);const renewed=token();assert.notEqual(original,renewed);assert.equal((await request('/api/auth/registration/confirm',{token:original})).status,400);
 const confirmed=await Promise.all([request('/api/auth/registration/confirm',{token:renewed}),request('/api/auth/registration/confirm',{token:renewed})]);assert.ok(confirmed.every(r=>r.status===200));
 const [[trial]]=await db.query('SELECT plan,DATEDIFF(ends_on,starts_on) AS days FROM ??.clinic_subscriptions WHERE clinic_id=?',[name,registration.clinic_id]);assert.equal(trial.plan,'trial');assert.equal(trial.days,29);const [[events]]=await db.query('SELECT COUNT(*) AS count FROM ??.clinic_subscription_events WHERE clinic_id=?',[name,registration.clinic_id]);assert.equal(events.count,1);assert.equal((await login('trial@test.invalid')).status,200);
 assert.equal((await register('trial@test.invalid')).status,409);
 const sent=inbox.length;assert.equal((await request('/api/auth/registration/resend',{email:'unknown@test.invalid'})).status,202);assert.equal(inbox.length,sent);
 for(const plan of ['standard','professional']){
  const email=plan+'@test.invalid';const r=await register(email,plan);assert.equal(r.status,201);assert.equal((await r.json()).status,'pending');assert.equal(inbox.length,sent,'Paid plans do not send self-activation links');assert.equal((await login(email)).status,403);
  const [[row]]=await db.query('SELECT r.clinic_id,r.token_hash FROM ??.clinic_registrations r JOIN ??.users u ON u.id=r.user_id WHERE u.email=?',[name,name,email]);assert.equal(row.token_hash,null);
  const statusPath=`/api/super-admin/clinics/${row.clinic_id}/status`;assert.equal((await request(statusPath,{status:'active'},cookie,'PATCH')).status,409);
  const starts=new Date().toISOString().slice(0,10);const sub=await request(`/api/super-admin/clinics/${row.clinic_id}/subscription`,{plan,startsOn:starts,endsOn:starts,status:'active',modules},cookie,'PUT');assert.equal(sub.status,200,await sub.clone().text());assert.equal((await login(email)).status,403,'Subscription alone is not an approval');
  assert.equal((await request(statusPath,{status:'active'},cookie,'PATCH')).status,200);assert.equal((await login(email)).status,200);
 }
 const [listing]=await db.query('SELECT requested_plan FROM ??.clinic_registrations',[name]);assert.equal(listing.length,3);
 if(process.env.REGISTRATION_UI==='1'){
  const {createServer}=await import('vite');const {registrationMail}=await import('../dist-server/server/registrations.js');
  const ui=await createServer({server:{host:'127.0.0.1',port:5178,strictPort:true,proxy:{'/api':base}},plugins:[{name:'local-registration-mail',configureServer(server){server.middlewares.use('/__mail-preview',(_req,res)=>{const link='http://127.0.0.1:5178/confirmation-compte#token='+token();res.setHeader('Content-Type','text/html; charset=utf-8');res.end(registrationMail('Compte de démonstration','Clinique de démonstration',link).html);});}}]});
  await ui.listen();console.log('Vérification locale des inscriptions : http://127.0.0.1:5178/ — e-mails capturés localement uniquement.');
  await new Promise(resolve=>process.once('SIGINT',resolve));await ui.close();
 }
 for(const socket of sockets)socket.destroy();await new Promise(r=>smtp.close(r));smtp=null;
 const mailDown=await register('maildown@test.invalid');assert.equal(mailDown.status,201);assert.equal((await mailDown.json()).delivery,'failed','SMTP failure does not pretend that email was sent');
 console.log('Inscriptions : SMTP local, confirmation, expiration, renvoi, anti-rejeu concurrent, essai de 30 jours, refus avant validation et approbation Standard/Professionnel vérifiés.');
}finally{
 if(api&&api.exitCode===null){api.kill();await once(api,'exit').catch(()=>{});}
 for(const socket of sockets)socket.destroy();if(smtp)await new Promise(r=>smtp.close(r));
 await db.query('DROP DATABASE IF EXISTS ??',[name]);await db.end();
}
