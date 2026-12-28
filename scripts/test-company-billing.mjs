import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import net from 'node:net';
const testDatabase='hospelyvia_company_test_'+randomBytes(6).toString('hex');assert.match(testDatabase,/^hospelyvia_company_test_[a-f0-9]{12}$/);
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

 // All fixtures and API writes below target an isolated temporary database.
 await db.query('DELETE FROM ??.consultation',[testDatabase]);
 const period=today.slice(0,7),basePath='/api/company-billing';
 const contract={name:'Entreprise test <script>',contact:'finance@test.invalid',address:'Test address',coveragePercent:80,categories:['other'],invoiceCap:null,currency:'CDF',active:true};
 const co=await (await check(basePath+'/companies','POST',contract,201)).json();const companyId=co.id;
 const companyPath=`${basePath}/companies/${companyId}`;
 await check(basePath+'/companies','POST',contract,409);
 await check(companyPath,'PUT',contract,404,other);
 await check(basePath,'GET',undefined,403,otherDoctor);
 await check(companyPath,'PUT',{...contract,coveragePercent:101},400);
 await check(`${basePath}/members/1`,'PUT',{companyId,memberNumber:'AFF-001',startsOn:today,endsOn:null});
 await check(`${basePath}/members/1`,'PUT',{companyId,memberNumber:'AFF-001',startsOn:today,endsOn:null},404,other);
 await check(`${basePath}/members/1`,'PUT',{companyId,memberNumber:'AFF-001',startsOn:today,endsOn:'2020-01-01'},400);
 async function seedInvoice(number,total,unit='CDF',pending=false,dateValue=today){
   const [invoice]=await db.query('INSERT INTO ??.clinic_invoices(clinic_id,patient_id,invoice_number,invoice_date,total_amount,created_by_user_id,currency) VALUES (1,1,?,?,?,1,?)',[testDatabase,number,dateValue,total,unit]);
   await db.query("INSERT INTO ??.clinic_invoice_items(clinic_id,invoice_id,description,quantity,unit_price,line_total,source_type,pricing_pending,billing_category) VALUES (1,?,'No medical detail in company statement',1,?,?,'manual',?,'other')",[testDatabase,invoice.insertId,total,total,pending?1:0]);return invoice.insertId;
 }
 const first=await seedInvoice('TEST-001',100),second=await seedInvoice('TEST-002',200),foreignCurrency=await seedInvoice('USD-001',100,'USD'),pending=await seedInvoice('PENDING',100,'CDF',true);
 const statement=async(headers=owner)=>(await (await check(`${companyPath}/statement?month=${period}&currency=CDF`,'GET',undefined,200,headers)).json());
 const overview=async(periodValue)=>(await (await check(`${basePath}/overview${periodValue?`?month=${periodValue}`:''}`,'GET')).json());
 let workspace=await (await check('/api/invoices','GET')).json();
 assert.equal(workspace.invoices.find(row=>row.id===first).companyShare.covered,80);
 assert.equal(workspace.invoices.find(row=>row.id===foreignCurrency).companyShare,null,'Contract currency must match');
 await check(`/api/invoices/${first}/payments`,'POST',{amount:21,method:'cash'},409);
 let view=await statement();assert.equal(view.lines.length,0);assert.equal(view.candidates,3);
 await check(`${companyPath}/prepare`,'POST',{month:period,currency:'CDF'});
 view=await statement();assert.equal(view.lines.length,2);assert.equal(view.totals.covered,240);assert.equal(view.candidates,1);
 assert.deepEqual(view.lines.map(row=>row.patientBalance),[20,40]);
 // Different currencies, clinics and unprepared invoices cannot receive this payment.
 await check(`${companyPath}/payments`,'POST',{amount:10,currency:'USD',date:today,method:'bank',reference:'bad',invoiceIds:[first],requestKey:'bad-currency'},409);
 await check(`${companyPath}/payments`,'POST',{amount:10,currency:'CDF',date:today,method:'bank',reference:'bad',invoiceIds:[pending],requestKey:'bad-pending'},409);
 await check(`${companyPath}/payments`,'POST',{amount:10,currency:'CDF',date:today,method:'bank',reference:'bad',invoiceIds:[first],requestKey:'bad-other'},404,other);
 const payBody={amount:100,currency:'CDF',date:today,method:'bank',reference:'VIREMENT 001',invoiceIds:[second,first],requestKey:'receive-001'};
 const receipt=await (await check(`${companyPath}/payments`,'POST',payBody,201)).json();assert.equal(receipt.allocated,100);assert.equal(receipt.credit,0);
 const again=await (await check(`${companyPath}/payments`,'POST',payBody,201)).json();assert.equal(again.id,receipt.id,'A network retry must not duplicate the receipt');
 await check(`${companyPath}/payments`,'POST',{...payBody,amount:101},409);
 view=await statement();assert.equal(view.lines.find(row=>row.invoiceId===first).balance,0);assert.equal(view.lines.find(row=>row.invoiceId===second).balance,140);
 let dashboard=await overview();let situation=dashboard.rows.find(row=>row.companyId===companyId&&row.currency==='CDF');
 assert.equal(situation.covered,240);assert.equal(situation.paid,100);assert.equal(situation.balance,140);assert.equal(situation.pending,1);assert.equal(situation.unprepared,1);
 assert.equal(dashboard.totals.find(row=>row.currency==='CDF').balance,140);
 await check(`${basePath}/overview?month=invalid`,'GET',undefined,400);
 await check(`${basePath}/overview`,'GET',undefined,403,otherDoctor);
 const isolated=await (await check(`${basePath}/overview`,'GET',undefined,200,other)).json();assert.equal(isolated.rows.length,0);
 const emptyPermissions=Object.fromEntries(modules.map(module=>[module,{read:false,create:false,update:false,delete:false}]));
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (4,1,'Finance test','finance@test.invalid',?,'clinic_user','active',?)",[testDatabase,hash,JSON.stringify(emptyPermissions)]);
 await db.query("INSERT INTO ??.clinic_user_roles(clinic_id,user_id,role_code,assigned_by_user_id) VALUES (1,4,'billing',1)",[testDatabase]);
 const finance=await login('finance@test.invalid');
 await check(`${basePath}/overview`,'GET',undefined,200,finance);
 await check('/api/clinic/users','GET',undefined,403,finance);
 const priorMonthDate=new Date(`${today}T00:00:00Z`);priorMonthDate.setUTCDate(1);priorMonthDate.setUTCMonth(priorMonthDate.getUTCMonth()-1);
 assert.equal((await overview(priorMonthDate.toISOString().slice(0,7))).totals.find(row=>row.currency==='CDF').covered,0);
 assert.equal((await overview(period)).totals.find(row=>row.currency==='CDF').covered,240);
 await check(`/api/invoices/${first}/payments`,'POST',{amount:20,method:'cash'});
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===first).status,'paid');
 const receipt2=await (await check(`${companyPath}/payments`,'POST',{...payBody,amount:200,invoiceIds:[first,second],requestKey:'receive-002'},201)).json();assert.equal(receipt2.allocated,140);assert.equal(receipt2.credit,60);
 view=await statement();assert.equal(view.totals.balance,0);assert.equal(view.totals.credit,60);assert.equal(view.lines.find(row=>row.invoiceId===second).patientBalance,40);
 dashboard=await overview();situation=dashboard.rows.find(row=>row.companyId===companyId&&row.currency==='CDF');assert.equal(situation.paid,240);assert.equal(situation.balance,0);assert.equal(situation.credit,60,'Unallocated credit must not be counted as an invoice payment');
 // An independent patient balance stays due after the enterprise is fully settled.
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===second).balance,40);assert.equal(workspace.invoices.find(row=>row.id===second).status,'partial');
 const html=await (await check(`${companyPath}/print?month=${period}&currency=CDF`,'GET')).text();assert.ok(html.includes('Entreprise test &lt;script&gt;'));assert.ok(!html.includes('No medical detail'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('AFF-001'));
 const invoiceHtml=await (await check(`/api/invoices/${first}/print`,'GET')).text();assert.ok(invoiceHtml.includes('Reste dû entreprise'));assert.ok(!invoiceHtml.includes('Naissance :'));
 const detailResponse=await check(`${companyPath}/invoices/${first}`,'GET');
 const detail=(await detailResponse.json()).invoice;
 const mainInvoice=(await (await check('/api/invoices','GET')).json()).invoices.find(row=>row.id===first);
 assert.equal(detail.id,first);assert.equal(detail.total,mainInvoice.total);assert.equal(detail.paid,mainInvoice.paid);assert.deepEqual(detail.items,mainInvoice.items);assert.deepEqual(detail.companyShare,mainInvoice.companyShare);assert.match(detailResponse.headers.get('cache-control'),/no-store/);
 await check(`${companyPath}/invoices/${first}`,'GET',undefined,404,other);
 await check(`${companyPath}/invoices/${first}`,'GET',undefined,403,otherDoctor);
 await check(`${companyPath}/invoices/${foreignCurrency}`,'GET',undefined,404);
 const detailedReport=await (await check(`${companyPath}/print?month=${period}&currency=CDF&format=detailed`,'GET')).text();
 assert.ok(detailedReport.includes('Détaillée — toutes les prestations'));assert.ok(detailedReport.includes('No medical detail in company statement'));assert.ok(detailedReport.includes('scope="rowgroup"'));assert.ok(detailedReport.includes('Part entreprise'));assert.ok(detailedReport.includes('TEST-001'));assert.ok(detailedReport.includes('TEST-002'));assert.ok(!detailedReport.includes('USD-001'));
 await check(`${companyPath}/print?month=${period}&currency=CDF&format=unknown`,'GET',undefined,400);
 // Cancellation reverses the exact allocations, retaining the original ledger and audit.
 await check(`${companyPath}/payments/${receipt.id}/cancel`,'POST',{reason:'Bank transfer reversed',requestKey:'cancel-001'});
 view=await statement();assert.equal(view.totals.balance,100);assert.equal(view.payments.find(row=>row.id===receipt.id).status,'cancelled');assert.ok(view.payments.find(row=>row.id===receipt.id).allocations.every(row=>row.reversed));
 situation=(await overview()).rows.find(row=>row.companyId===companyId&&row.currency==='CDF');assert.equal(situation.paid,140);assert.equal(situation.balance,100);assert.equal(situation.credit,60);
 await check(`${companyPath}/payments/${receipt.id}/cancel`,'POST',{reason:'Bank transfer reversed',requestKey:'cancel-001'});
 await check(`${companyPath}/payments/${receipt2.id}/allocate`,'POST',{invoiceIds:[first,second],requestKey:'credit-001'});
 view=await statement();assert.equal(view.totals.credit,0);assert.equal(view.totals.balance,40);
 // Concurrent receipts serialize on the clinic, never exceeding the enterprise share.
 const results=await Promise.all(['a','b'].map(key=>check(`${companyPath}/payments`,'POST',{...payBody,amount:50,invoiceIds:[first,second],requestKey:'concurrent-'+key},201)));
 const bodies=await Promise.all(results.map(row=>row.json()));assert.equal(bodies.reduce((sum,row)=>sum+row.allocated,0),40);assert.equal(bodies.reduce((sum,row)=>sum+row.credit,0),60);
 view=await statement();assert.equal(view.totals.balance,0);assert.equal(view.totals.credit,60);
 await check(`/api/invoices/${second}/payments`,'POST',{amount:40,method:'cash'});
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===second).status,'paid');
 // Existing snapshots survive a contract edit and the company's archival.
 await check(companyPath,'PUT',{...contract,coveragePercent:25,active:false});
 view=await statement();assert.equal(view.lines.find(row=>row.invoiceId===first).covered,80);
 await check(`${basePath}/members/1`,'PUT',{companyId,memberNumber:'x',startsOn:today,endsOn:null},404);
 // A new contract can limit both category and amount. Paid historical invoices are not reopened.
 const newCompany=await (await check(basePath+'/companies','POST',{...contract,name:'Capped company',coveragePercent:100,invoiceCap:30},201)).json();
 await check(`${basePath}/members/1`,'PUT',{companyId:newCompany.id,memberNumber:'CAP-1',startsOn:today,endsOn:null});
 const capInvoice=await seedInvoice('CAP-001',100);workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===capInvoice).companyShare.covered,30);
 await check(`${companyPath}/invoices/${capInvoice}`,'GET',undefined,404);
 await check(`${basePath}/companies/${newCompany.id}/invoices/${first}`,'GET',undefined,404);
 assert.equal(workspace.invoices.find(row=>row.id===first).companyShare.covered,80);
 // A later change to a contract applies to new invoices only; category exclusion is exact.
 await check(`${basePath}/companies/${newCompany.id}`,'PUT',{...contract,name:'Capped company',coveragePercent:50,invoiceCap:null,categories:['lab']});
 const mixed=await seedInvoice('MIXED-001',100);
 await db.query("UPDATE ??.clinic_invoice_items SET source_type='exam',billing_category='lab',unit_price=40,line_total=40 WHERE invoice_id=?",[testDatabase,mixed]);
 await db.query("INSERT INTO ??.clinic_invoice_items(clinic_id,invoice_id,description,quantity,unit_price,line_total,source_type,billing_category) VALUES (1,?,'Excluded medicines',1,60,60,'pharmacy','medicines')",[testDatabase,mixed]);
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===mixed).companyShare.covered,20);assert.equal(workspace.invoices.find(row=>row.id===capInvoice).companyShare.covered,30);
 // Late care follows the snapshotted policy and updates the existing month's balance.
 await db.query('UPDATE ??.clinic_invoices SET total_amount=120 WHERE id=?',[testDatabase,mixed]);
 await db.query("UPDATE ??.clinic_invoice_items SET unit_price=60,line_total=60 WHERE invoice_id=? AND source_type='exam'",[testDatabase,mixed]);
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===mixed).companyShare.covered,30);
 // Existing entite is the company source of truth, including native patient/settings forms.
 await check('/api/clinic/settings/entities','POST',{name:'Existing entity employer'},201);
 let catalog=await (await check(basePath,'GET')).json();
 const imported=catalog.companies.find(row=>row.name==='Existing entity employer');assert.ok(imported);assert.equal(imported.active,false,'Existing entities need an explicit contract activation');assert.ok(imported.entityCode);
 const [entityRows]=await db.query('SELECT code_entite FROM ??.entite WHERE clinic_id=1 AND nom_entite=?',[testDatabase,contract.name]);
 assert.equal(entityRows.length,1,'Company creation creates exactly one shared entity');
 const patientInput={name:'Test patient',gender:'Non renseigné',birthDate:null,entityCode:imported.entityCode,relationships:[],address:null,phone:null,category:null,birthPlace:null,profession:null,maritalStatus:null,antecedent:null};
 await check('/api/patients/1','PUT',patientInput);
 catalog=await (await check(basePath,'GET')).json();assert.equal(catalog.members.find(row=>row.patientId===1).companyId,imported.id,'Native patient entity controls company affiliation');
 const beforeActivation=await seedInvoice('ENTITY-UNCONFIGURED',100);
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===beforeActivation).companyShare,null);
 const {id:importedId,...importedContract}=imported;
 await check(`${basePath}/companies/${importedId}`,'PUT',{...importedContract,active:true,coverageStartsOn:today});
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===beforeActivation).companyShare.covered,100,'No second membership is required');
 await check(`/api/clinic/settings/entities/${imported.entityCode}`,'PUT',{name:'Renamed existing employer'});
 catalog=await (await check(basePath,'GET')).json();assert.equal(catalog.companies.find(row=>row.id===importedId).name,'Renamed existing employer');
 await check('/api/patients/1','PUT',{...patientInput,entityCode:1});
 const privateInvoice=await seedInvoice('PRIVATE-001',100);
 workspace=await (await check('/api/invoices','GET')).json();assert.equal(workspace.invoices.find(row=>row.id===privateInvoice).companyShare,null,'Stale optional membership cannot override Privé');
 assert.equal(workspace.invoices.find(row=>row.id===beforeActivation).companyShare.covered,100,'Historical coverage survives entity changes');
 await check(basePath+'/companies','POST',{...contract,name:'Privé'},400);
 await check(`/api/clinic/settings/entities/${imported.entityCode}`,'DELETE',undefined,409);
 await check('/api/clinic/settings/entities','POST',{name:'Unused entity'},201);
 catalog=await (await check(basePath,'GET')).json();
 const unused=catalog.companies.find(row=>row.name==='Unused entity');
 await check(`/api/clinic/settings/entities/${unused.entityCode}`,'DELETE',undefined,204);
 await db.query("UPDATE ??.clinic_invoices SET status='cancelled' WHERE id=?",[testDatabase,beforeActivation]);
 situation=(await overview()).rows.find(row=>row.companyId===importedId&&row.currency==='CDF');assert.equal(situation.covered,0,'Cancelled invoices must not contribute to company totals');
 const [audit]=await db.query('SELECT COUNT(*) AS count FROM ??.clinic_company_billing_events',[testDatabase]);assert.ok(audit[0].count>8);
 const [receipts]=await db.query('SELECT COUNT(*) AS count FROM ??.clinic_company_payments',[testDatabase]);assert.equal(Number(receipts[0].count),4,'Invalid and repeated requests must not create extra payments');
 const cdfBefore=(await overview()).totals.find(row=>row.currency==='CDF');
 await check(`${companyPath}/payments`,'POST',{amount:5,currency:'USD',date:today,method:'bank',reference:'USD CREDIT',invoiceIds:[],requestKey:'usd-credit-only'},201);
 dashboard=await overview();assert.equal(dashboard.totals.find(row=>row.currency==='USD').credit,5);assert.equal(dashboard.totals.find(row=>row.currency==='USD').paid,0);assert.equal(dashboard.totals.find(row=>row.currency==='USD').covered,0);assert.deepEqual(dashboard.totals.find(row=>row.currency==='CDF'),cdfBefore,'Currencies must never be combined');
 console.log('OK: company contracts, dated membership, automatic shares, monthly statements, partial/full settlement, patient co-pay, credits, oldest-first allocation, retry safety, concurrency, reversal audit, currency and clinic isolation, private print and unchanged historical snapshots.');
}catch(error){console.error(error);if(logs)console.error(logs);process.exitCode=1;}finally{if(child){child.kill();await Promise.race([once(child,'exit'),new Promise(resolve=>setTimeout(resolve,3000))]);}await db.query('DROP DATABASE IF EXISTS ??',[testDatabase]);await db.end();}
