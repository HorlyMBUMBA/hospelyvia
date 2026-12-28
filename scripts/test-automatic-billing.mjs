import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import net from 'node:net';
const testDatabase='hospelyvia_billing_test_'+randomBytes(6).toString('hex');assert.match(testDatabase,/^hospelyvia_billing_test_[a-f0-9]{12}$/);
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
 child=spawn(process.execPath,['--import','tsx','server/index.ts'],{cwd:process.cwd(),env:{...process.env,MYSQL_DATABASE:testDatabase,PORT:String(port),NODE_ENV:'test',JWT_SECRET:randomBytes(48).toString('hex')},windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
 const base=`http://127.0.0.1:${port}`;let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+'/api/health')).ok;}catch{}if(ready)break;if(child.exitCode!==null)throw new Error(logs);await new Promise(resolve=>setTimeout(resolve,100));}assert.ok(ready,logs);
 async function login(email){const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});assert.equal(response.status,200,logs);return{cookie:response.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};}
 const owner=await login('owner@test.invalid'),other=await login('other@test.invalid'),otherDoctor=await login('doctor@test.invalid');
 const request=(path,method='GET',body,headers=owner)=>fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});

 async function check(path,method,body,status=200,headers=owner){const response=await request(path,method,body,headers);assert.equal(response.status,status,(await response.clone().text())+'\n'+logs);return response;}
 for(const[code,category,price]of [['CONSULTATION','consultation',25],['VITALS','vitals',5],['NURSING','other',10],['HOSPITAL_VITALS','other',2],['HOSPITAL_DAY','hospital_day',30],['DRUG-1','other',999],['DRUG-3','other',888]])await check('/api/invoices/fees','POST',{code,label:code,category,unitPrice:price},201);
 await check('/api/invoices/exam-prices','PUT',{catalogId:1,unitPrice:7});
 const vitalsResponse=await check('/api/patients/1/vitals','POST',{date:today,time:'09:00',temperature:37,weight:60},201);
 const vitalsId=(await vitalsResponse.json()).id;
 let data=await (await check('/api/invoices','GET')).json();assert.equal(data.invoices.length,1);let invoice=data.invoices[0];const invoiceId=invoice.id;assert.equal(invoice.total,30);assert.equal(invoice.currency,'CDF');assert.ok(invoice.autoEpisodeKey);assert.equal(invoice.items.length,2);
 // Verify the clinical write hook, before requesting the invoice workspace again.
 const [directInitial]=await db.query('SELECT COUNT(*) AS count FROM ??.clinic_invoice_items',[testDatabase]);assert.equal(Number(directInitial[0].count),2);
 await db.query("INSERT INTO ??.specialite(idSpec,libelle_spec) VALUES (1,'General test')",[testDatabase]);
 await db.query("INSERT INTO ??.chambre(IdCh,clinic_id,NomCh,CapaciteCh,EtatCh) VALUES (1,1,'Test room',2,0)",[testDatabase]);
 const admission=await check('/api/hospitalisations','POST',{patientId:1,doctorId:1,roomId:1,consultationId:1,admissionDate:today,admissionTime:'10:00',admissionType:'Normal',admissionReason:'Test admission'},201);const stayId=(await admission.json()).id;
 await db.query('UPDATE ??.hospitalisation SET DateAdm=DATE_SUB(?,INTERVAL 2 DAY) WHERE IdAdm=?',[testDatabase,today,stayId]);
 await check('/api/hospitalisations/'+stayId+'/treatments','POST',{date:today,time:'11:00',day:'J1',treatment:'Soin infirmier de démonstration'},201);
 await check('/api/hospitalisations/'+stayId+'/vitals','POST',{date:today,time:'11:30',temperature:37},201);
 await db.query("INSERT INTO ??.examen(examenID,IDCons,typeExamen,designationExamen,statut,dateExamen,HeurExamen,idExamenLabo,execution_location) VALUES (1,1,'Analyse','Analyse interne','En attente',?,'12:00',1,'internal'),(2,1,'Analyse','Analyse externe','Externe',?,'12:00',1,'external')",[testDatabase,today,today]);
 await check('/api/exam-results/1/performed','PUT',{});
 await db.query("INSERT INTO ??.tproduit(code_prod,lib_prod,qte_prod,pua,marge_det) VALUES (1,'Médicament A',100,2,1),(2,'Médicament B non livré',100,3,1),(3,'Médicament substitut',100,3,1),(4,'Médicament à tarifer',100,NULL,1),(5,'Médicament arrondi',100,1.23,1.6)",[testDatabase]);
 await db.query("INSERT INTO ??.tdevise_taux(num_taux,date_taux,taux) VALUES (1,DATE_SUB(?,INTERVAL 1 DAY),1),(2,?,2),(3,DATE_ADD(?,INTERVAL 1 DAY),999)",[testDatabase,today,today,today]);
 const pricing=await (await check('/api/invoices/billing-settings','GET')).json();const productPricing=pricing.medicineCatalog.find(row=>row.id===1);assert.equal(productPricing.unitPrice,4,'Price follows pua * marge_det * latest applicable rate');assert.equal(productPricing.rateId,2,'A future rate is not applicable');assert.equal(pricing.medicineCatalog.find(row=>row.id===5).unitPrice,3.94,'The formula is rounded to two decimal places');
 await check('/api/hospitalisations/'+stayId+'/prescriptions','POST',{items:[{productId:1,quantity:2,instructions:'Test'},{productId:2,quantity:1,instructions:'Test'},{productId:4,quantity:1,instructions:'Test'},{productId:2,quantity:3,instructions:'Substitution'}]},201);
 const[lines]=await db.query('SELECT item,code_prod FROM ??.tligne_commande ORDER BY item',[testDatabase]);
 await check('/api/pharmacy/deliveries/'+lines[0].item,'POST',{action:'delivered'},404,other);
 await check('/api/pharmacy/deliveries/'+lines[0].item,'POST',{action:'delivered'},201);
 await check('/api/pharmacy/deliveries/'+lines[0].item,'POST',{action:'delivered'},409);
 await check('/api/pharmacy/deliveries/'+lines[1].item,'POST',{action:'not_delivered',reason:'Not available'},201);
 await check('/api/pharmacy/deliveries/'+lines[3].item,'POST',{action:'substitute',replacementProductId:3,reason:'Equivalent de test'},201);
 data=await (await check('/api/invoices','GET')).json();invoice=data.invoices.find(row=>row.id===invoiceId);assert.equal(invoice.total,105);assert.equal(invoice.items.filter(row=>row.sourceType==='pharmacy').length,2);assert.ok(invoice.items.some(row=>row.description==='Médicament substitut'&&row.quantity===3&&row.lineTotal===18));assert.ok(!invoice.items.some(row=>row.description==='Médicament B non livré'));assert.ok(!invoice.items.some(row=>row.sourceType==='exam'&&row.sourceId===2));
 const linkedExam=invoice.items.find(row=>row.sourceType==='exam'&&row.sourceId===1);assert.equal(linkedExam.examCatalogId,1);assert.equal(linkedExam.examCategory,'Biologie');
 await check('/api/pharmacy/deliveries/'+lines[2].item,'POST',{action:'delivered'},201);
 data=await (await check('/api/invoices','GET')).json();invoice=data.invoices.find(row=>row.id===invoiceId);assert.equal(invoice.total,105);assert.equal(invoice.items.filter(row=>row.pricingPending).length,1);
 await check('/api/invoices/'+invoiceId+'/payments','POST',{amount:10,method:'cash'},409);
 await check('/api/invoices/fees','POST',{code:'DRUG-4',label:'Legacy manual price ignored',category:'other',unitPrice:999},201);
 data=await (await check('/api/invoices','GET')).json();assert.ok(data.invoices.find(row=>row.id===invoiceId).items.some(row=>row.pricingPending),'A manual drug fee cannot replace missing formula inputs');
 await db.query('UPDATE ??.tproduit SET pua=4.5 WHERE code_prod=4',[testDatabase]);
 data=await (await check('/api/invoices','GET')).json();invoice=data.invoices.find(row=>row.id===invoiceId);assert.equal(invoice.total,114);assert.ok(!invoice.items.some(row=>row.pricingPending));
 const [medicineSnapshot]=await db.query("SELECT billed_unit_price,billed_purchase_price,billed_retail_margin,billed_exchange_rate,billed_rate_id,billed_price_method FROM ??.pharmacy_delivery_events WHERE delivered_product_id=1 AND event_type='delivered'",[testDatabase]);assert.equal(Number(medicineSnapshot[0].billed_unit_price),4);assert.equal(Number(medicineSnapshot[0].billed_purchase_price),2);assert.equal(Number(medicineSnapshot[0].billed_retail_margin),1);assert.equal(Number(medicineSnapshot[0].billed_exchange_rate),2);assert.equal(Number(medicineSnapshot[0].billed_rate_id),2);assert.equal(medicineSnapshot[0].billed_price_method,'formula');
 await db.query('UPDATE ??.tproduit SET pua=99,marge_det=2 WHERE code_prod=1',[testDatabase]);await db.query('UPDATE ??.tdevise_taux SET taux=0 WHERE num_taux=2',[testDatabase]);const invalidRatePreview=await (await check('/api/invoices/billing-settings','GET')).json();assert.equal(invalidRatePreview.medicineCatalog.find(row=>row.id===1).unitPrice,null,'An invalid latest rate does not silently fall back to an older rate');await db.query('UPDATE ??.tdevise_taux SET taux=7 WHERE num_taux=2',[testDatabase]);
 const medicineFee=data.fees.find(row=>row.code==='DRUG-1');await check('/api/invoices/fees/'+medicineFee.id,'PUT',{label:'New medicine price',unitPrice:99,active:true});
 data=await (await check('/api/invoices','GET')).json();invoice=data.invoices.find(row=>row.id===invoiceId);assert.equal(invoice.total,114,'Existing prices are snapshots');
 const count=invoice.items.length;await Promise.all([check('/api/invoices','GET'),check('/api/invoices','GET')]);data=await (await check('/api/invoices','GET')).json();assert.equal(data.invoices.find(row=>row.id===invoiceId).items.length,count,'Sync is idempotent under concurrent reads');
 await check('/api/invoices/'+invoiceId+'/payments','POST',{amount:20,method:'cash',reference:'Reçu TEST'},200);await check('/api/invoices/'+invoiceId+'/payments','POST',{amount:100,method:'cash'},409);
 const discharge=await check('/api/hospitalisations/'+stayId+'/discharge','PATCH',{dischargeDate:today,dischargeTime:'17:00',dischargeReason:'Fin du séjour',observation:'Test',dischargeType:'standard'});
 data=await (await check('/api/invoices','GET')).json();invoice=data.invoices.find(row=>row.id===invoiceId);assert.equal(invoice.careClosedOn,today);assert.equal(invoice.paid,20);assert.equal(invoice.balance,94);assert.equal(invoice.items.filter(row=>row.sourceType==='hospital_day').length,1,'No duplicate stay day at discharge');
 await check('/api/invoices/'+invoiceId+'/print','GET',undefined,404,other);await check('/api/invoices/'+invoiceId+'/payments','POST',{amount:1,method:'cash'},404,other);
 const printResponse=await check('/api/invoices/'+invoiceId+'/print','GET');const html=await printResponse.text();assert.match(html,/size:A4 portrait/);assert.match(html,/Origin test clinic/);assert.match(html,/Médicaments livrés/);assert.match(html,/Test patient/);assert.match(html,/Montant à payer/);assert.match(printResponse.headers.get('cache-control'),/no-store/);assert.ok(!html.includes('Analyse externe'));
 assert.ok(html.includes('Regroupée — totaux par rubrique'));assert.ok(html.includes('Laboratoire et examens'));assert.ok(!html.includes('Analyse interne'));assert.ok(!html.includes('Médicament substitut'));
 const detailedHtml=await (await check('/api/invoices/'+invoiceId+'/print?format=detailed','GET')).text();
 assert.ok(detailedHtml.includes('Détaillée — toutes les prestations'));assert.ok(detailedHtml.includes('Analyse interne'));assert.ok(detailedHtml.includes('Médicament substitut'));assert.ok(!detailedHtml.includes('Analyse externe'));
 assert.ok(detailedHtml.includes('Prescriptions — Médicaments livrés'));assert.ok(detailedHtml.includes('Recommandations d’examens'));assert.ok(detailedHtml.includes('scope="rowgroup"'));assert.ok(detailedHtml.includes('Ordonnance '));
 await check('/api/invoices/'+invoiceId+'/print?format=unknown','GET',undefined,400);
 await check('/api/invoices/'+invoiceId+'/print?format=detailed','GET',undefined,404,other);
 if(process.argv.includes('--preview')){const {writeFile}=await import('node:fs/promises');await writeFile('billing-a4-preview.html',html);await writeFile('billing-workspace-preview.json',JSON.stringify(data));}
 await check('/api/invoices/billing-settings','PUT',{currency:'USD'});assert.equal((await (await check('/api/invoices/billing-settings','GET')).json()).currency,'USD');
 data=await (await check('/api/invoices','GET')).json();assert.equal(data.invoices.find(row=>row.id===invoiceId).currency,'CDF','Currency changes do not relabel existing invoices');
 await db.query("INSERT INTO ??.patient(IdPat,clinic_id,NomPat,SexePat,code_entite) VALUES (2,2,'Historical test','Non renseigné',2)",[testDatabase]);
 await db.query("INSERT INTO ??.consultation(IDCons,clinic_id,idmed,IdPat,dateCons,HeureCons,plainte,examenClinique,Diagnostic,trait_soins,hma,CA,author_name) VALUES (2,2,2,2,?,'09:00','Test','Test','Test','Test','','','Doctor other')",[testDatabase,today]);
 await db.query("INSERT INTO ??.examen(examenID,IDCons,typeExamen,designationExamen,statut,dateExamen,HeurExamen,idExamenLabo,execution_location) VALUES (3,2,'Analyse','Historical exam','Réalisé',?,'09:00',1,'internal'),(4,2,'Analyse','Previously recommended exam','En attente',?,'10:00',1,'internal')",[testDatabase,today,today]);
 await db.query("UPDATE ??.clinic_billing_settings SET baseline_json=JSON_OBJECT('consultation',2,'examIds',JSON_ARRAY(3)),started_on=? WHERE clinic_id=2",[testDatabase,today]);
 let historical=await (await check('/api/invoices','GET',undefined,200,other)).json();assert.equal(historical.invoices.length,0,'Historical care before activation is not replayed');
 await check('/api/exam-results/4/performed','PUT',{},200,other);
 historical=await (await check('/api/invoices','GET',undefined,200,other)).json();assert.equal(historical.invoices.length,1);assert.equal(historical.invoices[0].items.length,1);assert.equal(historical.invoices[0].items[0].sourceId,4,'A previously recommended exam is billed when newly performed');
 console.log('OK: automatic clinical hooks, vitals-to-discharge episode, exact exam tariff, delivered/substituted medicines only, pending price block, formula pua * marge_det * taux, rate/component snapshots, idempotency/concurrency, scoped payments and A4 invoice.');
}finally{if(child&&child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}await db.query('DROP DATABASE IF EXISTS ??',[testDatabase]);await db.end();}

