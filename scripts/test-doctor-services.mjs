import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import net from 'node:net';
const testDatabase='hospelyvia_services_test_'+randomBytes(6).toString('hex');assert.match(testDatabase,/^hospelyvia_services_test_[a-f0-9]{12}$/);
const db=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
let child;let logs='';
try{
 await db.query('CREATE DATABASE ??',[testDatabase]);
 const source=process.env.MYSQL_DATABASE??'eclinic_db';const[tables]=await db.query("SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE'",[source]);
 for(const row of tables)await db.query('CREATE TABLE ??.?? LIKE ??.??',[testDatabase,row.TABLE_NAME,source,row.TABLE_NAME]);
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
 child=spawn(process.execPath,['dist-server/server/index.js'],{cwd:process.cwd(),env:{...process.env,MYSQL_DATABASE:testDatabase,PORT:String(port),NODE_ENV:'test',JWT_SECRET:randomBytes(48).toString('hex')},windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+'/api/health')).ok;}catch{}if(ready)break;if(child.exitCode!==null)throw new Error(logs);await new Promise(resolve=>setTimeout(resolve,100));}assert.ok(ready,logs);
 async function login(email){const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});assert.equal(response.status,200,logs);return{cookie:response.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};}
 const owner=await login('owner@test.invalid'),other=await login('other@test.invalid'),otherDoctor=await login('doctor@test.invalid');
 const request=(path,method='GET',body,headers=owner)=>fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});


 async function check(path,method='GET',body,expected=200,headers=owner){const response=await request(path,method,body,headers);assert.equal(response.status,expected,(await response.clone().text())+'\n'+logs);return response;}
 await db.query("INSERT INTO ??.specialite(idSpec,libelle_spec,clinic_id,kind) VALUES (1,'Primary service',NULL,'specialty'),(2,'Pediatrics',NULL,'specialty'),(3,'Local service',1,'service'),(4,'Other clinic service',2,'service'),(5,'Additional unused service',1,'service')",[testDatabase]);
 await db.query("INSERT INTO ??.medecin(idmed,idspec,noms_med) VALUES (3,2,'Pediatrics doctor'),(4,3,'Local doctor'),(5,2,'Other clinic doctor')",[testDatabase]);
 await db.query("INSERT INTO ??.patient(IdPat,clinic_id,NomPat,SexePat,code_entite) VALUES (2,1,'Pediatrics patient','Non renseigné',1),(3,1,'Local patient','Non renseigné',1),(4,2,'Other clinic patient','Non renseigné',2)",[testDatabase]);
 for(const[id,clinicId,patientId,doctor]of [[1,1,1,1],[2,1,2,3],[3,1,3,4],[4,2,4,5]])await db.query("INSERT INTO ??.rendezvous(IDRDV,clinic_id,IdPat,idmed,DateRDV,HeureRDV,motifRDV,StatutRDV) VALUES (?,?,?,?,?,'09:00','Test','scheduled')",[testDatabase,id,clinicId,patientId,doctor,today]);
 await check('/api/clinic/users/3/roles','PUT',{roleIds:['doctor']});
 await db.query('INSERT INTO ??.clinic_user_primary_service(user_id,service_id) VALUES(3,1) ON DUPLICATE KEY UPDATE service_id=1',[testDatabase]);
 const api='/api/clinic/users/3/services';let catalog=await(await check(api)).json();assert.equal(catalog.primaryServiceId,1);assert.deepEqual(catalog.serviceIds,[]);assert.ok(!catalog.services.some(service=>service.id===4),'Other clinic private services are hidden');
 await check(api,'PUT',{serviceIds:[2]},403,otherDoctor);await check(api,'PUT',{serviceIds:[2]},404,other);await check(api,'GET',undefined,404,other);
 for(const serviceIds of [[4],[999],['2'],null])await check(api,'PUT',{serviceIds},400);
 async function queue(serviceId){const response=await check('/api/consultations/queue?date='+today+'&period=all&status=waiting'+(serviceId?'&serviceId='+serviceId:''),'GET',undefined,200,otherDoctor);return (await response.json()).appointments;}
 assert.deepEqual((await queue()).map(row=>row.appointment.id),[1]);
 await check('/api/patients/2/dossier','GET',undefined,403,otherDoctor);
 await check(api,'PUT',{serviceIds:[2,2]});assert.deepEqual((await(await check(api)).json()).serviceIds,[2]);
 assert.deepEqual((await queue()).map(row=>row.appointment.id),[1,2]);assert.deepEqual((await queue(2)).map(row=>row.appointment.id),[2]);assert.equal((await queue(3)).length,0,'A filter cannot grant a service');
 await check('/api/consultations/queue?date='+today+'&serviceId=bad','GET',undefined,400,otherDoctor);
 let scope=await(await check('/api/consultations/services','GET',undefined,200,otherDoctor)).json();assert.deepEqual(scope.services.map(service=>service.id),[1,2]);
 let patients=(await(await check('/api/patients','GET',undefined,200,otherDoctor)).json()).patients;assert.deepEqual(patients.map(row=>row.id).sort(),[1,2]);
 await check('/api/patients/2/dossier','GET',undefined,200,otherDoctor);await check('/api/patients/3/dossier','GET',undefined,403,otherDoctor);await check('/api/patients/4/dossier','GET',undefined,403,otherDoctor);
 let tasks=await(await check('/api/notifications/tasks','GET',undefined,200,otherDoctor)).json();assert.ok(JSON.stringify(tasks).includes('Pediatrics patient'));assert.ok(!JSON.stringify(tasks).includes('Other clinic patient'));
 await check(api,'PUT',{serviceIds:[]});assert.deepEqual((await queue()).map(row=>row.appointment.id),[1]);await check('/api/patients/2/dossier','GET',undefined,403,otherDoctor);
 await check(api,'PUT',{serviceIds:[2,3]});assert.deepEqual((await queue()).map(row=>row.appointment.id),[1,2,3]);
 await check('/api/vitals/intake-requests','POST',{patientId:2,appointmentId:2},201,otherDoctor);
 await check(api,'PUT',{serviceIds:[2]});await check('/api/vitals/intake-requests','POST',{patientId:3,appointmentId:3},409,otherDoctor);
 await check('/api/patients/2/vitals','POST',{appointmentId:2,date:today,time:'09:00',temperature:37},201);
 const notes={date:today,time:'10:00',patientId:3,appointmentId:3,plainte:'Test',examenClinique:'Test',diagnostic:'Test',traitSoins:'Test',hma:'',ca:''};
 await check('/api/consultations','POST',notes,404,otherDoctor);
 const saved=await(await check('/api/consultations','POST',{...notes,patientId:2,appointmentId:2},201,otherDoctor)).json();const consultId=saved.consultation.id;
 const[consult]=await db.query('SELECT idmed,IdPat FROM ??.consultation WHERE IDCons=?',[testDatabase,consultId]);assert.equal(Number(consult[0].idmed),2,'The current doctor authors the new consultation');assert.equal(Number(consult[0].IdPat),2);
 await check('/api/consultations/1/record-care','GET',undefined,200,otherDoctor);await check('/api/consultations/'+consultId+'/record-care','GET',undefined,200,otherDoctor);
 await check(api,'PUT',{serviceIds:[]});await check('/api/patients/2/dossier','GET',undefined,200,otherDoctor);assert.ok((await(await check('/api/patients','GET',undefined,200,otherDoctor)).json()).patients.some(row=>row.id===2),'Own authored care remains accessible after removal of an extra service');
 const completed=await(await check('/api/consultations/queue?date='+today+'&period=all&status=completed','GET',undefined,200,otherDoctor)).json();assert.ok(completed.appointments.some(row=>row.appointment.id===2),'Own completed consultations remain available after extra service removal');
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (4,1,'Unlinked staff','unlinked@test.invalid',?,'clinic_user','active',?)",[testDatabase,hash,JSON.stringify(full)]);
 await check('/api/clinic/users/4/services','PUT',{serviceIds:[2]});await check('/api/clinic/users/4/services','PUT',{serviceIds:[]});
 const agent={name:'Agent service',email:'unlinked@test.invalid',permissions:full,doctorId:null,serviceId:3};
 await check('/api/clinic/users/4','PUT',agent);
 let users=(await(await check('/api/clinic/users')).json()).users;
 assert.equal(users.find(u=>u.id===4).serviceId,3);assert.equal(users.find(u=>u.id===4).doctorId,null);
 await check('/api/clinic/users/4','PUT',{...agent,serviceId:4},400);
 users=(await(await check('/api/clinic/users')).json()).users;assert.equal(users.find(u=>u.id===4).serviceId,3);
 await check('/api/clinic/users/4','PUT',{...agent,serviceId:null});
 await check(api,'PUT',{serviceIds:[5]});await check('/api/clinic/settings/specialties/5','DELETE',undefined,409);const serviceSettings=await(await check('/api/clinic/settings/specialties')).json();assert.equal(serviceSettings.items.find(row=>row.id===5).usageCount,1);
 const before=(await db.query('SELECT COUNT(*) AS count FROM ??.clinic_doctor_service_events WHERE user_id=3',[testDatabase]))[0][0].count;await check(api,'PUT',{serviceIds:[5]});const after=(await db.query('SELECT COUNT(*) AS count FROM ??.clinic_doctor_service_events WHERE user_id=3',[testDatabase]))[0][0].count;assert.equal(before,after);
 console.log('OK: multiple authorized services, primary compatibility, scoped queue/filter/directory/dossier/notifications, immediate revocation, service consultations, doctor authorship, clinical ownership, clinic isolation, protected service deletion and audit.');
}finally{if(child&&child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}await db.query('DROP DATABASE IF EXISTS ??',[testDatabase]);await db.end();}
