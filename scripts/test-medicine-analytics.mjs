import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import express from 'express';
import {forecastConsumption,analyzeMedicineStock,addAnalyticsDays} from '../dist-server/shared/medicine-analytics.js';
const stable=forecastConsumption(Array(120).fill(2));assert.equal(stable.rate,2);assert.deepEqual(stable.forecasts.map(f=>f.quantity),[14,60,180]);assert.equal(stable.forecasts[2].confidence,'high');assert.ok(stable.forecasts[0].low<14&&stable.forecasts[0].high>14);
for(const values of [[],Array(13).fill(4),Array(90).fill(0)])assert.ok(forecastConsumption(values).forecasts.every(f=>f.quantity===null&&f.confidence==='insufficient'));
assert.notEqual(forecastConsumption(Array(120).fill(2),[7],true).forecasts[0].confidence,'high');
const intermittent=forecastConsumption(Array.from({length:90},(_,i)=>i===89?100:0));assert.equal(intermittent.forecasts[2].confidence,'low');
const accelerated=forecastConsumption([...Array(100).fill(1),...Array(20).fill(10)]);assert.ok(accelerated.rate>1);assert.ok(accelerated.forecasts[2].high>=accelerated.forecasts[2].quantity);
const stock={locationId:1,locationName:'Pharmacie test',kind:'pharmacy',active:true,productId:1,name:'Produit',packaging:'Boîte',stock:4,expiresOn:null,firstDate:'2026-01-01'};
const event=(date,quantity=2,kind='delivered')=>({date,productId:1,sourceId:1,targetId:null,kind,quantity,revenue:quantity*3,marginRevenue:quantity*3,cost:quantity*2,pricedQuantity:quantity,marginQuantity:quantity});
const asOf='2026-06-01';const events=Array.from({length:90},(_,i)=>event(addAnalyticsDays(asOf,-i-1)));
const result=analyzeMedicineStock({asOf,days:90,leadDays:7,safetyDays:7,reviewDays:30,stocks:[stock],events:[...events,event(asOf,999,'writeoff_expired')]});
assert.equal(result.rows[0].delivered,180);assert.equal(result.rows[0].losses,999);assert.equal(result.rows[0].dailyRate,2);assert.equal(result.rows[0].orderQuantity,84);assert.equal(result.rows[0].orderDate,asOf);assert.equal(result.rows[0].grossMargin,180);assert.ok(result.rows[0].alerts.some(a=>a.kind==='stockout'));
const todaySpike=analyzeMedicineStock({asOf,days:90,leadDays:7,safetyDays:7,reviewDays:30,stocks:[stock],events:[...events,event(asOf,999)]});assert.equal(todaySpike.rows[0].dailyRate,2);assert.equal(todaySpike.rows[0].delivered,1179);
const short=analyzeMedicineStock({asOf,days:90,leadDays:7,safetyDays:7,reviewDays:30,stocks:[{...stock,firstDate:asOf}],events:[event(asOf)]});assert.equal(short.rows[0].orderQuantity,null);assert.equal(short.rows[0].forecasts[0].quantity,null);
const inactive=analyzeMedicineStock({asOf,days:90,leadDays:7,safetyDays:7,reviewDays:30,stocks:[{...stock,active:false}],events});assert.equal(inactive.rows[0].orderDate,null);assert.equal(inactive.rows[0].orderQuantity,null);
const db='medicine_analytics_test_'+Date.now();
const conn=await mysql.createConnection({host:process.env.MYSQL_HOST??'127.0.0.1',port:Number(process.env.MYSQL_PORT??3306),user:process.env.MYSQL_USER??'root',password:process.env.MYSQL_PASSWORD??''});
await conn.query('CREATE DATABASE '+db);process.env.MYSQL_DATABASE=db;
const {default:pool}=await import('../dist-server/server/database.js');const {registerMedicineAnalytics}=await import('../dist-server/server/medicine-analytics-routes.js');let server;
try{
for(const sql of [
 'CREATE TABLE medicine_locations(id INT PRIMARY KEY,clinic_id INT,name VARCHAR(100),kind VARCHAR(20),active INT)',
 'CREATE TABLE medicine_location_balances(location_id INT,product_id INT,quantity DECIMAL(24,8))',
 'CREATE TABLE tproduit(code_prod INT PRIMARY KEY,lib_prod VARCHAR(100),emb_prod VARCHAR(50),date_exp DATE,hospelyvia_active INT,pua DECIMAL(24,8))',
 'CREATE TABLE pharmacy_delivery_events(id INT PRIMARY KEY,clinic_id INT,event_type VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,delivered_product_id INT,quantity DECIMAL(24,8),billed_unit_price DECIMAL(24,8),billed_purchase_price DECIMAL(24,8),billed_exchange_rate DECIMAL(24,8),created_at DATETIME,patient_secret VARCHAR(100))',
 'CREATE TABLE medicine_location_events(id INT AUTO_INCREMENT PRIMARY KEY,clinic_id INT,product_id INT,source_id INT,target_id INT,kind VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci,quantity DECIMAL(24,8),created_at DATETIME,delivery_event_id INT,movement_id INT)',
 'CREATE TABLE medicine_stock_movements(id INT PRIMARY KEY,clinic_id INT,occurred_on DATE)',
 'CREATE TABLE medicine_receipts(id INT PRIMARY KEY,clinic_id INT,location_id INT,received_on DATE)',
 'CREATE TABLE medicine_receipt_lines(receipt_id INT,product_id INT,expires_on DATE)',
 "INSERT INTO medicine_locations VALUES(1,1,'Dépôt 1','depot',1),(2,1,'Pharmacie 1','pharmacy',1),(3,1,'Faible rotation','pharmacy',1),(4,2,'SECRET CLINIC','pharmacy',1)",
 'INSERT INTO medicine_location_balances VALUES(1,1,100),(2,1,12),(3,1,50),(4,1,9999)',
 "INSERT INTO tproduit VALUES(1,'Produit test','Boîte',NULL,1,999)",
 "INSERT INTO medicine_location_events(clinic_id,product_id,target_id,kind,quantity,created_at) VALUES(1,1,1,'opening_balance',100,DATE_SUB(CURRENT_DATE,INTERVAL 120 DAY)),(1,1,2,'opening_balance',100,DATE_SUB(CURRENT_DATE,INTERVAL 120 DAY)),(1,1,3,'opening_balance',50,DATE_SUB(CURRENT_DATE,INTERVAL 120 DAY)),(2,1,4,'opening_balance',9999,DATE_SUB(CURRENT_DATE,INTERVAL 120 DAY))"
])await pool.query(sql);
const [[clock]]=await pool.query("SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today");const today=clock.today;
for(let day=1;day<=100;day++){
 const date=addAnalyticsDays(today,-day);await pool.execute("INSERT INTO pharmacy_delivery_events VALUES(?,1,?,1,2,3,1,2,?,'PRIVATE PATIENT DATA')",[day,day===1?'substituted':'delivered',date]);await pool.execute('INSERT INTO medicine_location_events(clinic_id,product_id,source_id,kind,quantity,created_at,delivery_event_id) VALUES(1,1,2,?,2,?,?)',[day===1?'substituted':'delivered',date,day]);
 if(day%20===0)await pool.execute("INSERT INTO medicine_location_events(clinic_id,product_id,source_id,target_id,kind,quantity,created_at) VALUES(1,1,1,2,'transfer',20,?)",[date]);
}
await pool.query("INSERT INTO pharmacy_delivery_events VALUES(501,1,'delivered',1,1,5,NULL,NULL,DATE_SUB(CURRENT_DATE,INTERVAL 1 DAY),'PRIVATE'),(502,1,'delivered',1,1,7,2,1,DATE_SUB(CURRENT_DATE,INTERVAL 1 DAY),'PRIVATE'),(900,2,'delivered',1,9999,9999,1,1,CURRENT_DATE,'PRIVATE'),(999,1,'delivered',1,1,3,1,2,CURRENT_DATE,'PRIVATE')");
await pool.query("INSERT INTO medicine_location_events(clinic_id,product_id,source_id,kind,quantity,created_at,delivery_event_id) VALUES(1,1,2,'delivered',1,DATE_SUB(CURRENT_DATE,INTERVAL 1 DAY),501),(1,1,2,'delivered',1,DATE_SUB(CURRENT_DATE,INTERVAL 1 DAY),502),(2,1,4,'delivered',9999,CURRENT_DATE,900)");
await pool.query("INSERT INTO medicine_location_events(clinic_id,product_id,source_id,kind,quantity,created_at) VALUES(1,1,2,'writeoff_damaged',5,DATE_SUB(CURRENT_DATE,INTERVAL 5 DAY))");
await pool.query('INSERT INTO medicine_receipts VALUES(1,1,1,DATE_SUB(CURRENT_DATE,INTERVAL 10 DAY))');await pool.query('INSERT INTO medicine_receipt_lines VALUES(1,1,DATE_ADD(CURRENT_DATE,INTERVAL 10 DAY))');
await pool.query("INSERT INTO medicine_location_events(clinic_id,product_id,target_id,kind,quantity,created_at) VALUES(1,1,1,'receipt',20,DATE_SUB(CURRENT_DATE,INTERVAL 10 DAY))");
const app=express();registerMedicineAnalytics(app,(q,r,n)=>{if(!q.headers['x-clinic']){r.sendStatus(401);return;}r.locals.auth={clinicId:q.headers['x-clinic']};n();},(q,r,n)=>{if(q.headers['x-read']!=='yes'){r.sendStatus(403);return;}n();});
server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/clinic/medicines/analytics';const req=(query='',headers={'x-clinic':'1','x-read':'yes'})=>fetch(base+query,{headers});
assert.equal((await req('',{})).status,401);assert.equal((await req('',{'x-clinic':'1'})).status,403);
const response=await req();assert.equal(response.status,200,await response.clone().text());const data=await response.json();assert.equal(data.rows.length,3);assert.equal(data.unallocatedDeliveries,1);assert.equal(data.series.reduce((s,d)=>s+d.delivered,0),182);assert.equal(data.series.reduce((s,d)=>s+d.transferred,0),80);
const pharmacy=data.rows.find(r=>r.locationId===2),depot=data.rows.find(r=>r.locationId===1),slow=data.rows.find(r=>r.locationId===3);assert.equal(pharmacy.revenue,552);assert.equal(pharmacy.grossMargin,185);assert.equal(pharmacy.pricedQuantity,182);assert.equal(pharmacy.marginQuantity,181);assert.equal(pharmacy.losses,5);assert.ok(depot.alerts.some(a=>a.kind==='expiry'));assert.equal(depot.delivered,0);assert.equal(depot.revenue,0);assert.ok(slow.alerts.some(a=>a.kind==='slow'));assert.equal(slow.forecasts[0].quantity,null);
assert.ok(!JSON.stringify(data).includes('PRIVATE'));assert.ok(!JSON.stringify(data).includes('SECRET CLINIC'));assert.equal((await (await req('?locationId=4')).json()).rows.length,0);
const dep=await (await req('?locationId=1&leadDays=14&safetyDays=3&reviewDays=7')).json();assert.equal(dep.rows.length,1);assert.equal(dep.series.reduce((s,d)=>s+d.delivered,0),0);assert.equal(dep.leadDays,14);
assert.equal((await (await req('?productId=999')).json()).rows.length,0);
for(const query of ['?days=5000','?leadDays=-1','?reviewDays=0','?safetyDays=abc','?locationId=-1','?productId=1%20OR%201=1'])assert.equal((await req(query)).status,400);
assert.equal((await pool.query('SELECT quantity FROM medicine_location_balances WHERE location_id=2'))[0][0].quantity,'12.00000000');
console.log('Analyses : prévisions 7/30/90, confiance, historique court, jour incomplet, transferts, substitutions, marge partielle, péremption, droits, confidentialité et intégrité vérifiés.');
}finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();await conn.query('DROP DATABASE '+db);await conn.end();}
