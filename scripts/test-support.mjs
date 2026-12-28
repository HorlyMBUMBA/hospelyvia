import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import express from 'express';
const db='support_test_'+Date.now();
const conn=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
await conn.query('CREATE DATABASE '+db);process.env.MYSQL_DATABASE=db;
const {default:pool}=await import('../dist-server/server/database.js');
const {initializeSupport,registerSupport}=await import('../dist-server/server/support.js');
let server;
try{
await pool.query('CREATE TABLE clinics(id INT PRIMARY KEY,name VARCHAR(100))');await pool.query('CREATE TABLE users(id INT PRIMARY KEY,name VARCHAR(100))');await pool.query("INSERT INTO clinics VALUES(1,'Clinique test')");await pool.query("INSERT INTO users VALUES(1,'Utilisateur')");
await initializeSupport();await initializeSupport();
const app=express();app.use(express.json());
registerSupport(app,(q,r,n)=>{if(!q.headers['x-user']){r.sendStatus(401);return;}r.locals.auth={sub:q.headers['x-user'],clinicId:q.headers['x-clinic']??'1'};n();},(q,r,n)=>{if(q.headers['x-admin']!=='yes'){r.sendStatus(401);return;}r.locals.superAdminEmail='support@example.test';n();});
server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
async function req(path,method='GET',body,headers={'x-user':'1'}){return fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});}
assert.equal((await req('/api/support','GET',undefined,{})).status,401);
assert.equal((await req('/api/support','POST',{subject:'',body:'x',priority:'normal'})).status,400);
const payload={subject:'Problème pharmacie',body:'Description du test',priority:'urgent'};
for(const contact of [{contactEmail:'invalide'},{contactPhone:'abc'},{contactPhone:'12'},{contactEmail:42},{contactPhone:'1'.repeat(41)}])assert.equal((await req('/api/support','POST',{...payload,...contact})).status,400);
const created=await req('/api/support','POST',{...payload,contactEmail:' contact@example.test ',contactPhone:' +243 812 345 678 '});assert.equal(created.status,201);const {id}=await created.json();
const saved=await (await req('/api/support/'+id)).json();assert.equal(saved.ticket.contact_email,'contact@example.test');assert.equal(saved.ticket.contact_phone,'+243 812 345 678');
assert.equal((await (await req('/api/support')).json()).tickets.length,1);
assert.equal((await req('/api/support/'+id,'GET',undefined,{'x-user':'2'})).status,404);
assert.equal((await req('/api/support/'+id+'/messages','POST',{body:'Intrusion'},{'x-user':'1','x-clinic':'2'})).status,404);
assert.equal((await req('/api/super-admin/support')).status,401);
const admin={'x-admin':'yes'};
assert.equal((await (await req('/api/super-admin/support/'+id,'GET',undefined,admin)).json()).ticket.contact_phone,'+243 812 345 678');
assert.equal((await req('/api/super-admin/support/'+id+'/messages','POST',{body:'Réponse équipe'},admin)).status,201);
assert.equal((await req('/api/super-admin/support/'+id,'PATCH',{status:'resolved'},admin)).status,204);
assert.equal((await (await req('/api/support/'+id)).json()).ticket.status,'resolved');
assert.equal((await req('/api/support/'+id+'/messages','POST',{body:'Besoin de précisions'})).status,201);
const detail=await (await req('/api/support/'+id)).json();assert.equal(detail.ticket.status,'open');assert.equal(detail.messages.length,3);assert.equal(Number(detail.messages[1].is_support),1);
assert.equal((await req('/api/super-admin/support/'+id,'PATCH',{status:'bogus'},admin)).status,400);
const optional=await req('/api/support','POST',payload);assert.equal(optional.status,201);const optionalDetail=await (await req('/api/support/'+(await optional.json()).id)).json();assert.equal(optionalDetail.ticket.contact_email,null);assert.equal(optionalDetail.ticket.contact_phone,null);
console.log('Support : création, échanges, statuts et isolation des accès vérifiés.');
}finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();await conn.query('DROP DATABASE '+db);await conn.end();}
