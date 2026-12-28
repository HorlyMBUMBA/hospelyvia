import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import net from 'node:net';
const testDatabase='hospelyvia_roles_test_'+randomBytes(6).toString('hex');assert.match(testDatabase,/^hospelyvia_roles_test_[a-f0-9]{12}$/);
const db=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
let child;let logs='';let smtp;const sockets=new Set();const inbox=[];
try{
 await db.query('CREATE DATABASE ??',[testDatabase]);
 const source=process.env.MYSQL_DATABASE??'eclinic_db';const[tables]=await db.query("SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE'",[source]);
 for(const row of tables)await db.query('CREATE TABLE ??.?? LIKE ??.??',[testDatabase,row.TABLE_NAME,source,row.TABLE_NAME]);
 await db.query("ALTER TABLE ??.clinic_user_roles ADD CONSTRAINT test_role_user_fk FOREIGN KEY(clinic_id,user_id) REFERENCES ??.users(clinic_id,id) ON DELETE CASCADE",[testDatabase,testDatabase]);
 const modules=[...(await readFile('shared/permissions.ts','utf8')).matchAll(/id: "([a-zA-Z]+)"/g)].map(match=>match[1]);
 const full=Object.fromEntries(modules.map(id=>[id,{read:true,create:true,update:true,delete:true}]));const doctorOnly=Object.fromEntries(modules.map(id=>[id,{read:['consultation','examRecommendation'].includes(id),create:id==='examRecommendation',update:false,delete:false}]));
 const password=randomBytes(24).toString('hex');const hash=await bcrypt.hash(password,4);const today=new Date().toISOString().slice(0,10);
 await db.query("INSERT INTO ??.clinics(id,name,status) VALUES (1,'Origin test clinic','active'),(2,'Other test clinic','active')",[testDatabase]);
 for(const id of[1,2]){await db.query("INSERT INTO ??.clinic_subscriptions(clinic_id,plan,starts_on,ends_on,modules) VALUES (?,'trial',?,DATE_ADD(?,INTERVAL 29 DAY),?)",[testDatabase,id,today,today,JSON.stringify(modules)]);await db.query("INSERT INTO ??.entite(code_entite,clinic_id,nom_entite) VALUES (?,?,'Privé')",[testDatabase,id,id]);}
 for(const id of['trial','standard','professional'])await db.query("INSERT INTO ??.subscription_plans(id,modules,price_usd) VALUES (?,?,0)",[testDatabase,id,JSON.stringify(modules)]);
 await db.query("INSERT INTO ??.medecin(idmed,idspec,noms_med) VALUES (1,1,'Doctor owner'),(2,1,'Doctor other')",[testDatabase]);
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,doctor_id,permissions) VALUES (1,1,'Owner','owner@test.invalid',?,'clinic_admin','active',1,?), (2,2,'Other clinic','other@test.invalid',?,'clinic_admin','active',2,?), (3,1,'Other doctor','doctor@test.invalid',?,'clinic_user','active',2,?)",[testDatabase,hash,JSON.stringify(full),hash,JSON.stringify(full),hash,JSON.stringify(doctorOnly)]);
 await db.query("INSERT INTO ??.patient(IdPat,clinic_id,NomPat,SexePat,code_entite) VALUES (1,1,'Test patient','Non renseigné',1)",[testDatabase]);
 await db.query("INSERT INTO ??.consultation(IDCons,clinic_id,idmed,IdPat,dateCons,HeureCons,plainte,examenClinique,Diagnostic,trait_soins,hma,CA,author_name) VALUES (1,1,1,1,?,'09:00','Test','Test','Test','Test','','','Doctor owner')",[testDatabase,today]);
 await db.query("INSERT INTO ??.examenlabo(id,categorieExam,LIBELLE) VALUES (1,'Biologie','Test analyse A'),(2,'Biologie','Test analyse B'),(3,'Imagerie','Test image C')",[testDatabase]);
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 smtp=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.setEncoding('utf8');socket.write('220 localhost test SMTP\r\n');let buffer='',dataMode=false;socket.on('data',chunk=>{buffer+=chunk;while(true){if(dataMode){const end=buffer.indexOf('\r\n.\r\n');if(end<0)return;inbox.push(buffer.slice(0,end));buffer=buffer.slice(end+5);dataMode=false;socket.write('250 accepted locally\r\n');continue;}const end=buffer.indexOf('\r\n');if(end<0)return;const command=buffer.slice(0,end).toUpperCase();buffer=buffer.slice(end+2);if(command.startsWith('EHLO')||command.startsWith('HELO'))socket.write('250-localhost\r\n250 HELP\r\n');else if(command==='DATA'){dataMode=true;socket.write('354 end with dot\r\n');}else if(command==='QUIT'){socket.end('221 bye\r\n');return;}else socket.write('250 OK\r\n');}});});smtp.listen(0,'127.0.0.1');await once(smtp,'listening');const smtpPort=smtp.address().port;
 child=spawn(process.execPath,['--import','tsx','server/index.ts'],{cwd:process.cwd(),env:{...process.env,MYSQL_DATABASE:testDatabase,SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtpPort),SMTP_SECURE:'false',SMTP_USER:'',SMTP_PASSWORD:'',MAIL_FROM:'roles@test.invalid',PORT:String(port),NODE_ENV:'test',JWT_SECRET:randomBytes(48).toString('hex')},windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+'/api/health')).ok;}catch{}if(ready)break;if(child.exitCode!==null)throw new Error(logs);await new Promise(resolve=>setTimeout(resolve,100));}assert.ok(ready,logs);
 async function login(email){const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});assert.equal(response.status,200,logs);return{cookie:response.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};}
 const owner=await login('owner@test.invalid'),other=await login('other@test.invalid'),otherDoctor=await login('doctor@test.invalid');
 const request=(path,method='GET',body,headers=owner)=>fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});


 const endpoint='/api/clinic/users/3/roles';
 async function check(path,method='GET',body,expected=200,headers=owner){const response=await request(path,method,body,headers);assert.equal(response.status,expected,(await response.clone().text())+'\n'+logs);return response;}
 async function session(headers=otherDoctor){return (await (await check('/api/auth/me','GET',undefined,200,headers)).json()).user;}
 async function roles(ids,headers=owner){return await check(endpoint,'PUT',{roleIds:ids},200,headers);}
 const original=await session();assert.deepEqual(original.roleIds,[]);assert.equal(original.role,'clinic_user');assert.equal(original.permissions.consultation.read,true);assert.equal(original.permissions.pharmacyDelivery.read,false);
 await check(endpoint,'PUT',{roleIds:['pharmacy']},401,{'content-type':'application/json'});
 await check(endpoint,'PUT',{roleIds:['pharmacy']},403,otherDoctor);
 await check(endpoint,'PUT',{roleIds:['pharmacy']},404,other);
 await check('/api/clinic/users/1/roles','PUT',{roleIds:['pharmacy']},404);
 for(const roleIds of [['clinic_admin'],['super_admin'],['unknown'],'pharmacy',null])await check(endpoint,'PUT',{roleIds},400);
 await roles(['reception','pharmacy']);let current=await session();assert.equal(current.permissions.patients.create,true);assert.equal(current.permissions.pharmacyDelivery.update,true);assert.equal(current.permissions.consultation.read,true,'Individual grants preserved');assert.deepEqual(current.roleIds,['pharmacy','reception']);
 await assert.rejects(db.query("INSERT INTO ??.clinic_user_roles(clinic_id,user_id,role_code) VALUES (2,3,'billing')",[testDatabase]),error=>error.code==='ER_NO_REFERENCED_ROW_2','Composite foreign key also enforces clinic ownership');
 const list=await (await check('/api/clinic/users')).json();const staff=list.users.find(row=>row.id===3);assert.deepEqual(staff.permissions,doctorOnly);assert.equal(staff.effectivePermissions.pharmacyDelivery.read,true);assert.equal(staff.doctorId,2);
 await check('/api/clinic/settings/entities','GET',undefined,403,otherDoctor);
 await check('/api/consultations/1/record-care','GET',undefined,404,otherDoctor);
 await check('/api/clinic/users/3','PUT',{name:staff.name,email:staff.email,permissions:staff.permissions,doctorId:staff.doctorId});
 assert.deepEqual((await session()).roleIds,['pharmacy','reception'],'Older clients that omit roleIds retain existing assignments');
 await check('/api/clinic/users/3','PUT',{name:staff.name,email:'owner@test.invalid',permissions:staff.permissions,doctorId:staff.doctorId,roleIds:['billing']},409);assert.deepEqual((await session()).roleIds,['pharmacy','reception'],'A failed account update rolls back role changes');
 await roles(['pharmacy']);current=await session();assert.equal(current.permissions.patients.create,false,'Role removal is effective without logging in again');assert.equal(current.permissions.pharmacyDelivery.read,true);assert.equal(current.permissions.consultation.read,true);
 await check(endpoint,'PUT',{roleIds:['pharmacy'],role:'super_admin',doctorId:1,permissions:full});
 const [stored]=await db.query('SELECT role,permissions,doctor_id FROM ??.users WHERE id=3',[testDatabase]);assert.equal(stored[0].role,'clinic_user');assert.equal(Number(stored[0].doctor_id),2);assert.deepEqual(typeof stored[0].permissions==="string"?JSON.parse(stored[0].permissions):stored[0].permissions,doctorOnly,'Role-only changes do not rewrite direct permissions');
 await db.query('UPDATE ??.clinic_subscriptions SET modules=? WHERE clinic_id=1',[testDatabase,JSON.stringify(modules.filter(id=>id!=='pharmacyDelivery'))]);current=await session();assert.equal(current.permissions.pharmacyDelivery.read,false,'Roles cannot bypass subscription modules');assert.deepEqual(current.roleIds,['pharmacy']);
 await db.query('UPDATE ??.clinic_subscriptions SET modules=? WHERE clinic_id=1',[testDatabase,JSON.stringify(modules)]);
 await roles([]);assert.deepEqual((await session()).permissions,original.permissions,'Clearing roles preserves the original permissions exactly');
 await roles(['pharmacy','pharmacy']);assert.deepEqual((await session()).roleIds,['pharmacy'],'Duplicate assignments normalized');
 await roles(['nurse','doctor']);current=await session();assert.equal(current.permissions.vitalsIntake.create,true);assert.equal(current.permissions.consultation.create,true);await check('/api/consultations/1/record-care','GET',undefined,404,otherDoctor);
 await check('/api/clinic/users/3/status','PATCH',{status:'disabled'});await check('/api/auth/me','GET',undefined,403,otherDoctor);await check('/api/clinic/users/3/status','PATCH',{status:'active'});
 const empty=Object.fromEntries(modules.map(id=>[id,{read:false,create:false,update:false,delete:false}]));
 const created=await (await check('/api/clinic/users','POST',{name:'New staff',email:'newstaff@test.invalid',permissions:empty,doctorId:null,roleIds:['reception','pharmacy']},201)).json();const newId=created.user.id;assert.equal(inbox.length,1,'Invitation delivered only to the local SMTP test sink');
 await check('/api/clinic/users/'+newId+'/roles','PUT',{roleIds:['laboratory','billing']});assert.equal(inbox.length,1,'Role-only update does not resend invitations');
 const message=inbox[0].replace(/=\r\n/g,'').replace(/=3D/g,'=');const token=message.match(/invitation=([A-Za-z0-9_-]{43})/)?.[1];assert.ok(token,'Activation link captured by local test SMTP');
 const accepted=await check('/api/auth/accept-invitation','POST',{token,password});const activated=await accepted.json();assert.deepEqual(activated.user.roleIds,['billing','laboratory']);assert.equal(activated.user.permissions.invoicePayment.update,true);assert.equal(activated.user.permissions.examResults.update,true);assert.equal(activated.user.permissions.pharmacyDelivery.read,false);
 const newLogin=await login('newstaff@test.invalid');assert.equal((await session(newLogin)).permissions.invoicePayment.create,true);
 const eventsBefore=(await db.query('SELECT COUNT(*) AS count FROM ??.clinic_user_role_events WHERE user_id=?',[testDatabase,newId]))[0][0].count;
 await check('/api/clinic/users/'+newId+'/roles','PUT',{roleIds:['billing','laboratory']});const eventsAfter=(await db.query('SELECT COUNT(*) AS count FROM ??.clinic_user_role_events WHERE user_id=?',[testDatabase,newId]))[0][0].count;assert.equal(eventsBefore,eventsAfter,'Unchanged roles do not duplicate audit events');
 await check('/api/clinic/users/'+newId,'DELETE',undefined,204);const [deletedRoles]=await db.query('SELECT * FROM ??.clinic_user_roles WHERE user_id=?',[testDatabase,newId]);
 assert.equal(deletedRoles.length,0,'Deleting a user cascades their role assignments');
 const [retainedAudit]=await db.query('SELECT id FROM ??.clinic_user_role_events WHERE user_id=?',[testDatabase,newId]);assert.ok(retainedAudit.length>0,'Role audit survives target user deletion');
 console.log('OK: legacy permissions unchanged, multiple role union, immediate revocation, old-client compatibility, no admin promotion, clinic/doctor isolation, subscription mask, disabled accounts, local invitations/activation, transactional audit.');
}finally{if(child&&child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}if(smtp){for(const socket of sockets)socket.destroy();await new Promise(resolve=>smtp.close(resolve));}await db.query('DROP DATABASE IF EXISTS ??',[testDatabase]);await db.end();}
