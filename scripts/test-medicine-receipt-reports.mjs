import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import express from 'express';
const db='receipt_report_test_'+Date.now();
const conn=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
await conn.query('CREATE DATABASE '+db);process.env.MYSQL_DATABASE=db;
const {default:pool}=await import('../dist-server/server/database.js');
const {registerMedicineReceiptReports}=await import('../dist-server/server/medicine-receipt-reports.js');
let server;
try{
 for(const sql of [
 'CREATE TABLE clinics(id INT PRIMARY KEY,name VARCHAR(100),address VARCHAR(100),phone VARCHAR(40))',
 'CREATE TABLE users(id INT PRIMARY KEY,name VARCHAR(100))',
 'CREATE TABLE medicine_locations(id INT PRIMARY KEY,name VARCHAR(100))',
 'CREATE TABLE tproduit(code_prod INT PRIMARY KEY,lib_prod VARCHAR(100),emb_prod VARCHAR(50),pua DECIMAL(24,8))',
 'CREATE TABLE medicine_receipts(id INT PRIMARY KEY,clinic_id INT,reference VARCHAR(80),received_on DATE,supplier_id INT,supplier_name VARCHAR(100),location_id INT,actor_id INT)',
 'CREATE TABLE medicine_receipt_lines(id INT PRIMARY KEY,receipt_id INT,product_id INT,quantity DECIMAL(24,8),purchase_price DECIMAL(24,8),expires_on DATE)',
 "INSERT INTO clinics VALUES(1,'Clinique A','Adresse A','1234567'),(2,'Clinique B','Adresse B','7654321')",
 "INSERT INTO users VALUES(1,'Réceptionnaire')",
 "INSERT INTO medicine_locations VALUES(1,'Dépôt 1'),(2,'Pharmacie 1')",
 "INSERT INTO tproduit VALUES(1,'Produit test','Boîte',999)"
 ])await pool.query(sql);
 for(let id=1;id<=121;id++){
 await pool.execute('INSERT INTO medicine_receipts VALUES(?,1,?,?,?, ?,?,1)',[id,id===1?'APP%001':`APP-${id}`,id===121?'2026-12-20':'2026-12-01',id===121?2:1,id===121?'Fournisseur B':'Fournisseur A',id===121?2:1]);
 await pool.execute("INSERT INTO medicine_receipt_lines VALUES(?,?,1,2,?,'2027-01-01')",[id,id,id===2?null:id===3?0:3]);
 }
 await pool.query("INSERT INTO medicine_receipts VALUES(999,2,'SECRET','2026-12-20',3,'Autre clinique',2,1)");
 await pool.query('INSERT INTO medicine_receipt_lines VALUES(999,999,1,100,100,NULL)');
 const app=express();registerMedicineReceiptReports(app,(q,r,n)=>{if(!q.headers['x-clinic']){r.sendStatus(401);return;}r.locals.auth={clinicId:q.headers['x-clinic']};n();},(q,r,n)=>{if(q.headers['x-read']!=='yes'){r.sendStatus(403);return;}n();});
 server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/clinic/medicines/receipt-reports';
 const req=(query='',headers={'x-clinic':'1','x-read':'yes'})=>fetch(base+query,{headers});
 assert.equal((await req('',{})).status,401);assert.equal((await req('',{'x-clinic':'1'})).status,403);
 const all=await (await req()).json();assert.equal(Number(all.totals.receipts),121);assert.equal(all.rows.length,50);assert.equal(Number(all.totals.amount),714);assert.equal(Number(all.totals.unpriced),1);assert.equal(all.clinic.name,'Clinique A');
 const last=await (await req('?page=3')).json();assert.equal(last.rows.length,21);assert.equal(Number(last.totals.amount),714);
 const exported=await (await req('?export=1')).json();assert.equal(exported.rows.length,121);assert.ok(!exported.rows.some(r=>r.reference==='SECRET'));
 for(const query of ['?from=2026-12-20','?locationId=2','?supplierId=2','?reference=APP%25'])assert.equal(Number((await (await req(query)).json()).totals.receipts),1);
 assert.equal(Number((await (await req('?to=2026-12-01')).json()).totals.receipts),120);
 assert.equal(Number((await (await req('?reference=not-found')).json()).totals.receipts),0);
 for(const query of ['?from=2026-02-30','?from=2026-12-20&to=2026-12-01','?locationId=-1','?supplierId=abc','?page=0'])assert.equal((await req(query)).status,400);
 assert.equal((await req('/999')).status,404);
 const detail=await (await req('/1')).json();assert.equal(detail.lines[0].packaging,'Boîte');assert.equal(Number(detail.lines[0].purchasePrice),3);assert.equal(Number(detail.lines[0].amount),6);assert.equal(detail.receipt.actor,'Réceptionnaire');
 assert.equal((await (await req('/2')).json()).lines[0].purchasePrice,null);assert.equal(Number((await (await req('/3')).json()).lines[0].purchasePrice),0);
 assert.equal((await pool.query('SELECT COUNT(*) AS n FROM medicine_receipt_lines'))[0][0].n,122);
 console.log('Rapports appro : filtres, pagination >100, export complet, prix historiques, prix absents/zéro, droits et isolation vérifiés.');
}finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();await conn.query('DROP DATABASE '+db);await conn.end();}
