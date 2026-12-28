import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import net from 'node:net';
const testDatabase='hospelyvia_medicine_test_'+randomBytes(6).toString('hex');assert.match(testDatabase,/^hospelyvia_medicine_test_[a-f0-9]{12}$/);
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

 // Synthetic fixtures only: real stock is never modified by this test.
 await db.query("INSERT INTO ??.medicine_stock_control(id) VALUES (1)",[testDatabase]);
 await db.query("INSERT INTO ??.tfamille(code_four,nom_four,marge_four,marge_fourdet) VALUES ('DIV','Divers',1.25,1.25)",[testDatabase]);
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (5,NULL,'Super test','super@test.invalid',?,'super_admin','active',NULL)",[testDatabase,hash]);
 const empty=Object.fromEntries(modules.map(id=>[id,{read:false,create:false,update:false,delete:false}]));
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (4,1,'Pharmacy test','pharmacy@test.invalid',?,'clinic_user','active',?)",[testDatabase,hash,JSON.stringify(empty)]);
 await db.query("INSERT INTO ??.clinic_user_roles(clinic_id,user_id,role_code,assigned_by_user_id) VALUES (1,4,'pharmacy',1)",[testDatabase]);
 const pharmacist=await login('pharmacy@test.invalid');
 const adminLogin=await fetch(base+'/api/super-admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'super@test.invalid',password})});assert.equal(adminLogin.status,200,logs);
 const superAdmin={cookie:adminLogin.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};
 const admin=owner;
 const adminCheck=(path,method='GET',body,status=200)=>check('/api/clinic/medicines'+path,method,body,status,admin);
 // Reproduce the production purchase trigger with every table explicitly qualified to the disposable DB.
 await db.query('CREATE TRIGGER ??.medicine_test_purchase AFTER INSERT ON ??.tachat FOR EACH ROW UPDATE ??.tproduit SET qte_prod=qte_prod+NEW.qte_achat WHERE code_prod=NEW.code_prod',[testDatabase,testDatabase,testDatabase]);
 await db.query("INSERT INTO ??.tdevise_taux(date_taux,taux) VALUES (?,2)",[testDatabase,today]);
 await db.query("INSERT INTO ??.tproduit(code_prod,lib_prod,emb_prod,qte_prod,qtedepot,pua,marge_det,code_four,date_exp) VALUES (1,'Historical medicine','Boîte',10,5,2,1.5,'DIV',DATE_ADD(?,INTERVAL 30 DAY))",[testDatabase,today]);
 await db.query("INSERT INTO ??.tachat(num_fact,code_prod,prix_achat,qte_achat,date_achat) VALUES ('HIST',1,2,4,?)",[testDatabase,today]);
 await db.query('INSERT INTO ??.tsynthese(code_prod,date_mvt,qte_stock,qte_entree) VALUES (1,?,14,4)',[testDatabase,today]);
 const baselineProduct=async id=>{const [rows]=await db.query('SELECT * FROM ??.tproduit WHERE code_prod=?',[testDatabase,id]);return rows[0];};
 await check('/api/pharmacy/stock','GET',undefined,401,{'content-type':'application/json'});
 await check('/api/pharmacy/stock','GET',undefined,403,otherDoctor);
 await check('/api/clinic/medicines','GET',undefined,403,pharmacist);
 await check('/api/clinic/medicines','GET',undefined,401,superAdmin);
 await check('/api/super-admin/medicines','GET',undefined,404,superAdmin);
 await check('/api/clinic/medicines','GET',undefined,403,otherDoctor);
 await check('/api/clinic/medicines/products','POST',{},403,pharmacist);
 // Roles can be assigned independently of dispensing or access to clinical data.
 for(const [id,role] of [[6,'warehouse'],[7,'depot']]){
  await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (?,1,?,?,?,'clinic_user','active',?)",[testDatabase,id,role,role+'@test.invalid',hash,JSON.stringify(empty)]);
  await db.query("INSERT INTO ??.clinic_user_roles(clinic_id,user_id,role_code,assigned_by_user_id) VALUES (1,?,?,1)",[testDatabase,id,role]);
 }
 const readOnlyPermissions={...empty,medicineStock:{read:true,create:false,update:false,delete:false}};
 await db.query("INSERT INTO ??.users(id,clinic_id,name,email,password_hash,role,account_status,permissions) VALUES (8,1,'Stock reader','reader@test.invalid',?,'clinic_user','active',?)",[testDatabase,hash,JSON.stringify(readOnlyPermissions)]);
 const reader=await login('reader@test.invalid');
 await check('/api/clinic/medicines','GET',undefined,200,reader);
 await check('/api/clinic/medicines/history','GET',undefined,200,reader);
 for(const [path,method,body] of [['/products','POST',{}],['/products/1','PUT',{}],['/movements','POST',{}],['/rates','POST',{}],['/products/1/status','PATCH',{}],['/movements/1/reverse','POST',{}]])await check('/api/clinic/medicines'+path,method,body,403,reader);
 const warehouse=await login('warehouse@test.invalid'),depot=await login('depot@test.invalid');
 for(const headers of [warehouse,depot]){
  await check('/api/clinic/medicines','GET',undefined,200,headers);
  await check('/api/clinic/medicines/history','GET',undefined,200,headers);
  await check('/api/pharmacy/deliveries','GET',undefined,403,headers);
  await check('/api/clinic/medicines/products/1/status','PATCH',{active:false,version:1},403,headers);
  await check('/api/clinic/medicines/movements/1/reverse','POST',{reason:'Denied',requestKey:'denied'},403,headers);
 }
 // Existing subscriptions containing pharmacy retain stock eligibility.
 await db.query("UPDATE ??.clinic_subscriptions SET modules=? WHERE clinic_id=1",[testDatabase,JSON.stringify(modules.filter(id=>id!=='medicineStock'))]);
 await check('/api/clinic/medicines','GET',undefined,200,warehouse);
 await db.query("UPDATE ??.clinic_subscriptions SET modules=? WHERE clinic_id=1",[testDatabase,JSON.stringify(modules.filter(id=>!['medicineStock','pharmacyDelivery'].includes(id)))]);
 await check('/api/clinic/medicines','GET',undefined,403,warehouse);
 await db.query("UPDATE ??.clinic_subscriptions SET modules=? WHERE clinic_id=1",[testDatabase,JSON.stringify(modules)]);
 const publicStock=await (await check('/api/pharmacy/stock','GET',undefined,200,pharmacist)).json();assert.equal(publicStock.sharedStock,true);assert.equal(publicStock.products[0].pharmacy,14);assert.equal(publicStock.products[0].depot,5);assert.ok(!('purchasePrice' in publicStock.products[0]));assert.ok(!('rates' in publicStock));assert.ok(!('purchasePriceCdf' in publicStock.products[0]));
 const catalog=await (await adminCheck('')).json();assert.equal(catalog.products[0].unitPrice,6);assert.equal(catalog.families[0].code,'DIV');
 const input={name:'New medicine',packaging:'Boîte',family:'DIV',category:'MED',barcode:'123456789012345678',alert:3,expiresOn:null,purchasePrice:3,retailMargin:1.4,active:true};
 const created=await (await adminCheck('/products','POST',input,201)).json(),productId=created.id;
 assert.equal(Number((await baselineProduct(productId)).qte_prod),0);
 await adminCheck('/products','POST',{...input,pharmacy:100},400);
 await adminCheck('/products','POST',{...input,family:'MISSING'},400);
 const getProduct=async (id=productId)=>(await (await adminCheck('')).json()).products.find(p=>p.id===id);
 let product=await getProduct();assert.equal(product.barcode,input.barcode);assert.equal(product.unitPrice,8.4);

 // Inline threshold updates preserve quantities, prices and other catalogue metadata.
 assert.equal(product.purchasePriceCdf,6,'Stock valuation uses purchase price times exchange rate, without retail margin');
 const alertSnapshot=await baselineProduct(productId),oldAlertVersion=product.version;
 await check('/api/clinic/medicines/products/'+productId+'/alert','PATCH',{alert:6.5,version:oldAlertVersion},403,reader);
 await check('/api/clinic/medicines/products/'+productId+'/alert','PATCH',{alert:6.5,version:oldAlertVersion},403,pharmacist);
 await adminCheck('/products/'+productId+'/alert','PATCH',{alert:-1,version:oldAlertVersion},400);
 await adminCheck('/products/'+productId+'/alert','PATCH',{alert:6.5,version:oldAlertVersion});
 const alertSaved=await baselineProduct(productId);assert.equal(Number(alertSaved.qte_alertprod),6.5);for(const field of ['qte_prod','qtedepot','pua','marge_det','lib_prod','emb_prod','Barcode'])assert.equal(alertSaved[field],alertSnapshot[field]);
 await adminCheck('/products/'+productId+'/alert','PATCH',{alert:8,version:oldAlertVersion},409);
 product=await getProduct();await adminCheck('/products/'+productId+'/alert','PATCH',{alert:3,version:product.version});
 const move=async(kind,quantity,key,extra={},status=201)=>await (await adminCheck('/movements','POST',{productId,kind,quantity,reason:'Synthetic stock test',reference:'TEST',requestKey:key,...extra},status)).json();
 const entry=await move('receipt',10,'receipt-1',{purchasePrice:3,updatePurchasePrice:false});assert.equal(entry.pharmacy,10);assert.equal(Number((await baselineProduct(productId)).qte_prod),10,'Purchase trigger must not add stock twice');
 assert.equal((await move('receipt',10,'receipt-1',{purchasePrice:3,updatePurchasePrice:false})).id,entry.id);
 await move('receipt',11,'receipt-1',{purchasePrice:3,updatePurchasePrice:false},409);
 assert.equal((await move('transfer_to_depot',4,'transfer-1')).depot,4);
 let result=await move('transfer_to_pharmacy',1,'transfer-2');assert.equal(result.pharmacy,7);assert.equal(result.depot,3);
 assert.equal((await move('issue',2,'issue-1')).pharmacy,5);
 assert.equal((await move('supplier_return',1,'supplier-return')).pharmacy,4);
 assert.equal((await move('return',2,'return-1')).pharmacy,6);
 assert.equal((await move('adjust_pharmacy',8,'inventory-p')).pharmacy,8);
 const depotCount=await move('adjust_depot',5,'inventory-d');assert.equal(depotCount.depot,5);
 await move('issue',100,'too-much',{},409);await move('issue',0,'zero',{},400);await move('issue',0.00001,'precision',{},400);await move('adjust_pharmacy',8,'same-inventory',{},400);
 const reverseBody={reason:'Correction of latest stock count',requestKey:'reverse-1'};
 result=await (await adminCheck(`/movements/${depotCount.id}/reverse`,'POST',reverseBody)).json();assert.equal(result.depot,3);assert.equal(result.pharmacy,8);
 assert.equal((await (await adminCheck(`/movements/${depotCount.id}/reverse`,'POST',reverseBody)).json()).id,result.id);
 await adminCheck(`/movements/${depotCount.id}/reverse`,'POST',{...reverseBody,requestKey:'reverse-again'},409);
 await adminCheck(`/movements/${entry.id}/reverse`,'POST',{...reverseBody,requestKey:'reverse-old'},409);
 // A cloned/new installation without the legacy trigger must produce exactly the same stock.
 await db.query('DROP TRIGGER ??.medicine_test_purchase',[testDatabase]);
 result=await move('receipt',2,'receipt-without-trigger',{purchasePrice:4,updatePurchasePrice:true});assert.equal(result.pharmacy,10);assert.equal(Number((await baselineProduct(productId)).pua),4);
 product=await getProduct();
 await adminCheck(`/products/${productId}`,'PUT',{...input,name:'Renamed medicine',version:1},409);
 await adminCheck(`/products/${productId}`,'PUT',{...input,name:'Renamed medicine',purchasePrice:4,version:product.version});
 product=await getProduct();await adminCheck(`/products/${productId}/status`,'PATCH',{active:false,version:product.version});
 assert.equal(Number((await baselineProduct(productId)).pua),4);
 await move('receipt',1,'inactive-entry',{purchasePrice:4},409);
 const careCatalog=await (await check('/api/consultations/care-catalog','GET')).json();assert.ok(!careCatalog.products.some(p=>p.id===productId));
 product=await getProduct();await adminCheck(`/products/${productId}/status`,'PATCH',{active:true,version:product.version});
 // Concurrent withdrawals serialize and can never create a negative stock.
 const concurrent=await Promise.all(['a','b'].map(key=>request('/api/clinic/medicines/movements','POST',{productId,kind:'issue',quantity:8,reason:'Concurrent test',reference:'CONCUR',requestKey:'concurrent-'+key},admin)));
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);assert.equal(Number((await baselineProduct(productId)).qte_prod),2);
 // Two retries of an identical command create only one stock movement.
 const same={productId,kind:'return',quantity:1,reason:'Retry test',reference:'RETRY',requestKey:'same-concurrent'};
 const retries=await Promise.all([request('/api/clinic/medicines/movements','POST',same,admin),request('/api/clinic/medicines/movements','POST',same,admin)]);assert.ok(retries.every(r=>r.status===201));const retryBodies=await Promise.all(retries.map(r=>r.json()));assert.equal(retryBodies[0].id,retryBodies[1].id);assert.equal(Number((await baselineProduct(productId)).qte_prod),3);
 // Existing pharmacy delivery updates exactly once and journals both the actual product and clinic.
 await check('/api/consultations/1/prescriptions','POST',{items:[{productId:1,quantity:1,instructions:'Prescribed'},{productId:1,quantity:2,instructions:'Substitute'},{productId:1,quantity:1,instructions:'Unavailable'}]},201);
 const [lines]=await db.query('SELECT item FROM ??.tligne_commande ORDER BY item',[testDatabase]);
 await check('/api/pharmacy/deliveries/'+lines[0].item,'POST',{action:'delivered'},201,pharmacist);
 await check('/api/pharmacy/deliveries/'+lines[0].item,'POST',{action:'delivered'},409,pharmacist);
 await check('/api/pharmacy/deliveries/'+lines[1].item,'POST',{action:'substitute',replacementProductId:productId,reason:'Equivalent'},201,pharmacist);
 assert.equal(Number((await baselineProduct(productId)).qte_prod),1);assert.equal(Number((await baselineProduct(1)).qte_prod),13);
 await check('/api/pharmacy/deliveries/'+lines[2].item,'POST',{action:'not_delivered',reason:'Unavailable'},201,pharmacist);
 const [events]=await db.query('SELECT * FROM ??.medicine_stock_movements WHERE delivery_event_id IS NOT NULL ORDER BY id',[testDatabase]);assert.equal(events.length,2);assert.equal(Number(events[1].product_id),productId);assert.equal(Number(events[1].pharmacy_delta),-2);assert.equal(Number(events[1].clinic_id),1);
 await adminCheck(`/movements/${events[1].id}/reverse`,'POST',{reason:'Cannot undo a clinical delivery',requestKey:'cannot-reverse-delivery'},409);
 // All historical sources remain available without replay or duplicate journal rows.
 for(const source of ['journal','purchases','synthesis','deliveries','changes']){const history=await (await adminCheck(`/history?source=${source}&productId=${productId}`)).json();assert.ok(Array.isArray(history.rows));assert.ok(history.rows.every(row=>row.productId===productId));}
 const history=await (await adminCheck('/history?source=journal&productId=1')).json();assert.ok(history.rows.some(row=>row.id.startsWith('A-')));assert.equal(history.rows.filter(row=>row.kind==='delivered').length,1,'Delivery event and audit movement must not duplicate one another');
 await adminCheck('/history?source=journal&page=201','GET',undefined,400);await adminCheck('/history?from=bad&to=bad','GET',undefined,400);
 const rateBody={date:today,rate:3,requestKey:'new-rate'};const rateResult=await (await adminCheck('/rates','POST',rateBody,201)).json();assert.equal((await (await adminCheck('/rates','POST',rateBody,201)).json()).id,rateResult.id);
 const [snapshots]=await db.query('SELECT billed_unit_price FROM ??.pharmacy_delivery_events WHERE event_type=?',[testDatabase,'substituted']);assert.equal(Number(snapshots[0].billed_unit_price),11.2,'Delivery price snapshot is independent of subsequent rates');
 assert.equal((await getProduct()).unitPrice,16.8);
 const [synth]=await db.query('SELECT COUNT(*) AS count FROM ??.tsynthese s INNER JOIN ??.medicine_stock_movements m ON m.synthesis_id=s.code_mvt',[testDatabase,testDatabase]);const [allMoves]=await db.query('SELECT COUNT(*) AS count FROM ??.medicine_stock_movements',[testDatabase]);assert.equal(Number(synth[0].count),Number(allMoves[0].count),'Every movement has one synthesis row');
 const noPrice=await (await adminCheck('/products','POST',{...input,name:'Price not yet set',purchasePrice:null,barcode:'001234567890123456'},201)).json();let unknown=await getProduct(noPrice.id);assert.equal(unknown.barcode,'001234567890123456');await adminCheck(`/products/${noPrice.id}/status`,'PATCH',{active:false,version:unknown.version});assert.equal((await baselineProduct(noPrice.id)).pua,null,'Archiving must never turn a missing price into a zero price');
 // Direct reception in the depot neutralizes the legacy pharmacy trigger inside the same transaction.
 await db.query('CREATE TRIGGER ??.medicine_test_purchase AFTER INSERT ON ??.tachat FOR EACH ROW UPDATE ??.tproduit SET qte_prod=qte_prod+NEW.qte_achat WHERE code_prod=NEW.code_prod',[testDatabase,testDatabase,testDatabase]);
 const depotBefore=Number((await baselineProduct(productId)).qtedepot);
 result=await move('receipt',3,'depot-receipt',{purchasePrice:4,location:'depot'});assert.equal(result.pharmacy,1);assert.equal(result.depot,depotBefore+3);
 assert.equal((await move('supplier_return',1,'depot-return',{location:'depot'})).depot,depotBefore+2);
 await db.query('DROP TRIGGER ??.medicine_test_purchase',[testDatabase]);
 await db.query('CREATE TRIGGER ??.medicine_bad_purchase AFTER INSERT ON ??.tachat FOR EACH ROW UPDATE ??.tproduit SET qte_prod=qte_prod+2*NEW.qte_achat WHERE code_prod=NEW.code_prod',[testDatabase,testDatabase,testDatabase]);
 const [beforeBad]=await db.query('SELECT COUNT(*) AS count FROM ??.tachat',[testDatabase]);
 await move('receipt',1,'bad-trigger',{purchasePrice:4},409);
 const [afterBad]=await db.query('SELECT COUNT(*) AS count FROM ??.tachat',[testDatabase]);assert.equal(afterBad[0].count,beforeBad[0].count);assert.equal(Number((await baselineProduct(productId)).qte_prod),1,'Unexpected trigger effects must roll back together with the purchase');
 await db.query('DROP TRIGGER ??.medicine_bad_purchase',[testDatabase]);
 // Warehouse/depot writes and immediate role revocation.
 const stockItem=await (await check('/api/clinic/medicines/products','POST',{...input,name:'Warehouse medicine'},201,warehouse)).json();
 await check('/api/clinic/medicines/movements','POST',{productId:stockItem.id,kind:'receipt',quantity:3,purchasePrice:1,reason:'Depot receipt',location:'depot',requestKey:'depot-role-entry'},201,depot);
 const [audit]=await db.query('SELECT actor_id,clinic_id FROM ??.medicine_stock_movements WHERE product_id=?',[testDatabase,stockItem.id]);assert.equal(Number(audit[0].actor_id),7);assert.equal(Number(audit[0].clinic_id),1);
 await db.query("DELETE FROM ??.clinic_user_roles WHERE user_id=6",[testDatabase]);
 await check('/api/clinic/medicines','GET',undefined,403,warehouse);
 const [last]=await db.query('SELECT id FROM ??.medicine_stock_movements WHERE product_id=? ORDER BY id DESC LIMIT 1',[testDatabase,stockItem.id]);
 await check('/api/clinic/medicines/movements/'+last[0].id+'/reverse','POST',{reason:'Other clinic cannot reverse',requestKey:'other-clinic-reversal'},403,other);

 // Multi-location carts, tenant boundaries and delivery integration.
 for(const path of ['/receipts','/transfers','/locations','/suppliers'])await check('/api/clinic/medicines'+path,'POST',{},403,reader);
 await check('/api/clinic/medicines/logistics','GET',undefined,403,pharmacist);
 await check('/api/clinic/medicines/logistics','GET',undefined,401,superAdmin);
 await check('/api/clinic/medicines/logistics','GET',undefined,200,reader);
 const newLocation=async(name,kind='pharmacy',headers=owner,isDefault=false)=>(await (await check('/api/clinic/medicines/locations','POST',{name,kind,active:true,isDefault},201,headers)).json()).id;
 await check('/api/clinic/medicines/locations','POST',{name:'Denied',kind:'depot'},403,depot);
 const depotId=await newLocation('Dépôt principal','depot'),pharmacy1=await newLocation('Pharmacie 1','pharmacy',owner,true),pharmacy2=await newLocation('Pharmacie 2');
 const otherPharmacy=await newLocation('Other clinic pharmacy','pharmacy',other,true);
 const supplier=(await (await check('/api/clinic/medicines/suppliers','POST',{name:'Supplier test',contact:'Local supplier',active:true},201)).json()).id;
 const otherSupplier=(await (await check('/api/clinic/medicines/suppliers','POST',{name:'Other supplier',active:true},201,other)).json()).id;
 const logistics=async(headers=owner)=>await (await check('/api/clinic/medicines/logistics','GET',undefined,200,headers)).json();
 const balance=async(location,product)=>Number((await logistics()).balances.find(b=>Number(b.locationId)===location&&Number(b.productId)===product)?.quantity??0);
 const medA=(await (await adminCheck('/products','POST',{...input,name:'Multi stock A',purchasePrice:7},201)).json()).id;
 const medB=(await (await adminCheck('/products','POST',{...input,name:'Multi stock B',purchasePrice:9},201)).json()).id;
 const receipt={supplierId:supplier,locationId:depotId,reference:'APP-2026/0001 LONG REFERENCE',receivedOn:today,requestKey:'cart-receipt',lines:[{productId:medA,quantity:20,purchasePrice:null,expiresOn:'2028-05-01',updatePurchasePrice:true},{productId:medB,quantity:12,purchasePrice:0,updatePurchasePrice:true}]};
 const receiptResult=await (await check('/api/clinic/medicines/receipts','POST',receipt,201,depot)).json();
 assert.equal(Number((await baselineProduct(medA)).pua),7);assert.equal(Number((await baselineProduct(medB)).pua),9);assert.equal(await balance(depotId,medA),20);assert.equal(await balance(depotId,medB),12);
 assert.equal((await (await check('/api/clinic/medicines/receipts','POST',receipt,201,depot)).json()).id,receiptResult.id);assert.equal(await balance(depotId,medA),20);
 const receiptHistory=(await logistics()).receipts.find(r=>Number(r.id)===receiptResult.id);assert.equal(receiptHistory.reference,receipt.reference);assert.equal(receiptHistory.lines[0].expiresOn,'2028-05-01');assert.equal(receiptHistory.lines[0].purchasePrice,null);assert.equal(receiptHistory.supplierName,'Supplier test');
 await check('/api/clinic/medicines/receipts','POST',{...receipt,requestKey:'duplicate-appro'},409,depot);
 await check('/api/clinic/medicines/receipts','POST',{...receipt,reference:'OTHER',requestKey:'wrong-location',locationId:otherPharmacy},403,depot);
 await check('/api/clinic/medicines/receipts','POST',{...receipt,reference:'OTHER',requestKey:'wrong-supplier',supplierId:otherSupplier},400,depot);
 await check('/api/clinic/medicines/receipts','POST',{...receipt,reference:'ROLLBACK',requestKey:'bad-cart',lines:[{productId:medA,quantity:1,purchasePrice:100},{productId:999999,quantity:1}]},404,depot);
 assert.equal(await balance(depotId,medA),20);assert.equal(Number((await baselineProduct(medA)).pua),7,'A failed second line must roll back the entire cart and price changes');
 await check('/api/clinic/medicines/receipts','POST',{...receipt,reference:'POSITIVE',requestKey:'positive-price',lines:[{productId:medA,quantity:1,purchasePrice:8},{productId:medB,quantity:1,purchasePrice:20,updatePurchasePrice:false}]},201,depot);assert.equal(Number((await baselineProduct(medA)).pua),8);assert.equal(Number((await baselineProduct(medB)).pua),9);
 const transfer=async(sourceId,targetId,lines,key,status=201,headers=depot)=>check('/api/clinic/medicines/transfers','POST',{sourceId,targetId,lines,reference:'T-'+key,reason:'Synthetic location transfer',requestKey:key},status,headers);
 const transferred=await (await transfer(depotId,pharmacy1,[{productId:medA,quantity:8},{productId:medB,quantity:4}],'depot-p1')).json();assert.equal(await balance(pharmacy1,medA),8);assert.equal(await balance(depotId,medA),13);assert.equal(Number((await baselineProduct(medA)).qte_prod),8);
 assert.deepEqual(await (await transfer(depotId,pharmacy1,[{productId:medA,quantity:8},{productId:medB,quantity:4}],'depot-p1')).json(),transferred);assert.equal(await balance(pharmacy1,medA),8);
 await transfer(pharmacy1,pharmacy2,[{productId:medA,quantity:3}],'p1-p2');assert.equal(await balance(pharmacy1,medA),5);assert.equal(await balance(pharmacy2,medA),3);assert.equal(Number((await baselineProduct(medA)).qte_prod),8,'Pharmacy-to-pharmacy transfer preserves aggregate pharmacy stock');
 await transfer(depotId,pharmacy2,[{productId:medB,quantity:2}],'depot-p2');assert.equal(await balance(pharmacy2,medB),2);
 await transfer(pharmacy1,pharmacy2,[{productId:medA,quantity:1},{productId:medB,quantity:100}],'rollback-transfer',409);assert.equal(await balance(pharmacy1,medA),5);assert.equal(await balance(pharmacy2,medA),3);
 await transfer(pharmacy1,pharmacy1,[{productId:medA,quantity:1}],'same-location',400);
 await transfer(pharmacy1,otherPharmacy,[{productId:medA,quantity:1}],'cross-target',403);
 await transfer(otherPharmacy,pharmacy1,[{productId:medA,quantity:1}],'cross-source',403);
 await check('/api/clinic/medicines/transfers','POST',{sourceId:depotId,targetId:pharmacy1,lines:[],reference:'EMPTY',reason:'Invalid',requestKey:'empty-transfer'},400,depot);
 // Two concurrent withdrawals cannot spend the same location stock twice.
 const race=await Promise.all(['a','b'].map(key=>request('/api/clinic/medicines/transfers','POST',{sourceId:pharmacy1,targetId:pharmacy2,lines:[{productId:medA,quantity:4}],reference:'RACE',reason:'Concurrent transfer',requestKey:'location-race-'+key},depot)));assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);assert.equal(await balance(pharmacy1,medA),1);assert.equal(await balance(pharmacy2,medA),7);
 await check('/api/clinic/medicines/movements','POST',{productId:medA,kind:'issue',quantity:1,location:'pharmacy',reason:'Must protect allocated stock',reference:'PROTECTED',requestKey:'protect-allocated'},409,depot);
 await transfer('legacy_depot',depotId,[{productId:1,quantity:1}],'legacy-denied',403,depot);
 await transfer('legacy_depot',depotId,[{productId:1,quantity:1}],'legacy-allocated',201,owner);
 assert.equal(await balance(depotId,1),1);assert.equal(Number((await baselineProduct(1)).qtedepot),5,'Allocating a legacy depot balance preserves the global quantity');
 const ownLogistics=await logistics(),otherLogistics=await logistics(other);assert.ok(!ownLogistics.locations.some(l=>Number(l.id)===otherPharmacy));assert.equal(otherLogistics.receipts.length,0);assert.equal(otherLogistics.events.length,0);assert.equal(otherLogistics.balances.length,0);
 let location=ownLogistics.locations.find(l=>Number(l.id)===pharmacy1);location={...location,active:Boolean(location.active),isDefault:Boolean(location.isDefault)};
 await check('/api/clinic/medicines/locations/'+pharmacy1,'PUT',{...location,active:false,isDefault:false},409);
 await check('/api/clinic/medicines/locations/'+pharmacy1,'PUT',{...location,version:0,name:'Changed'},409);
 await check('/api/clinic/medicines/locations/'+pharmacy1,'PUT',{...location,kind:'depot'},400);
 await check('/api/clinic/medicines/locations/'+pharmacy1,'PUT',{...location,name:'Pharmacie principale'},200);
 // Deliver from the chosen pharmacy only, including substitution and acquired pricing.
 await db.query("INSERT INTO ??.tcommande(num_cde,IDCons,date_cde,statutPres) VALUES ('MULTI-ORDER',1,?,'1')",[testDatabase,today]);
 for(const [item,product,qty] of [[201,medA,2],[202,medA,2],[203,medA,1]])await db.query("INSERT INTO ??.tligne_commande(item,num_cde,code_prod,qte_cde,ModEmploi) VALUES (?,'MULTI-ORDER',?,?,'Test')",[testDatabase,item,product,qty]);
 let queue=await (await check('/api/pharmacy/deliveries?locationId='+pharmacy2,'GET',undefined,200,pharmacist)).json();assert.equal(queue.deliveries.find(l=>l.lineId===201).prescribedStock,7);assert.equal(queue.products.find(p=>p.id===medA).stock,7);
 await check('/api/pharmacy/deliveries/201','POST',{action:'delivered',locationId:pharmacy1},409,pharmacist);
 await check('/api/pharmacy/deliveries/201','POST',{action:'delivered',locationId:otherPharmacy},403,pharmacist);
 await check('/api/pharmacy/deliveries/201','POST',{action:'delivered',locationId:pharmacy2},201,pharmacist);assert.equal(await balance(pharmacy2,medA),5);assert.equal(await balance(pharmacy1,medA),1);
 await check('/api/pharmacy/deliveries/202','POST',{action:'substitute',replacementProductId:medB,locationId:pharmacy2,reason:'Test substitute'},201,pharmacist);assert.equal(await balance(pharmacy2,medB),0);
 await check('/api/pharmacy/deliveries/203','POST',{action:'delivered'},201,pharmacist);assert.equal(await balance(pharmacy1,medA),0,'Default pharmacy is used when the request does not specify a pharmacy');
 const [locationDeliveries]=await db.query("SELECT * FROM ??.medicine_location_events WHERE kind IN ('delivered','substituted')",[testDatabase]);assert.equal(locationDeliveries.length,3);
 await check('/api/pharmacy/deliveries/201','POST',{action:'delivered',locationId:pharmacy2},409,pharmacist);assert.equal(await balance(pharmacy2,medA),5);
 await check('/api/pharmacy/deliveries?locationId='+otherPharmacy,'GET',undefined,403,pharmacist);
 const [beforeCartTrigger]=await db.query('SELECT COUNT(*) AS n FROM ??.medicine_receipts',[testDatabase]);
 await db.query('CREATE TRIGGER ??.medicine_bad_cart AFTER INSERT ON ??.tachat FOR EACH ROW UPDATE ??.tproduit SET qte_prod=qte_prod+2*NEW.qte_achat WHERE code_prod=NEW.code_prod',[testDatabase,testDatabase,testDatabase]);
 await check('/api/clinic/medicines/receipts','POST',{...receipt,reference:'BAD-TRIGGER',requestKey:'bad-cart-trigger'},409,depot);
 const [afterCartTrigger]=await db.query('SELECT COUNT(*) AS n FROM ??.medicine_receipts',[testDatabase]);assert.equal(beforeCartTrigger[0].n,afterCartTrigger[0].n);await db.query('DROP TRIGGER ??.medicine_bad_cart',[testDatabase]);
 // A zero or omitted purchase price also preserves pua on the compatibility endpoint.
 for(const value of [0,null,undefined]){await check('/api/clinic/medicines/movements','POST',{productId:medA,kind:'receipt',quantity:1,purchasePrice:value,updatePurchasePrice:true,reason:'Optional price',reference:'ZERO',requestKey:'optional-price-'+String(value)},201,depot);assert.equal(Number((await baselineProduct(medA)).pua),8);}

 // Existing stocks become one-time opening balances, never purchases or duplicate stock.
 await check('/api/clinic/medicines/opening-balances','POST',{},403,depot);
 await check('/api/clinic/medicines/opening-balances','POST',{},403,reader);
 const originalA=Number((await baselineProduct(medA)).qte_prod);
 await db.query('UPDATE ??.tproduit SET qte_prod=-1 WHERE code_prod=?',[testDatabase,medA]);
 await check('/api/clinic/medicines/opening-balances','POST',{},409);
 const [failedOpening]=await db.query('SELECT COUNT(*) AS n FROM ??.medicine_opening_imports',[testDatabase]);assert.equal(Number(failedOpening[0].n),0);
 await db.query('UPDATE ??.tproduit SET qte_prod=? WHERE code_prod=?',[testDatabase,originalA,medA]);
 const [beforeOpening]=await db.query('SELECT code_prod,qte_prod,qtedepot,pua FROM ??.tproduit ORDER BY code_prod',[testDatabase]);
 const [purchasesBeforeOpening]=await db.query('SELECT COUNT(*) AS n FROM ??.tachat',[testDatabase]);
 const opening=await (await check('/api/clinic/medicines/opening-balances','POST',{})).json();assert.equal(opening.alreadyInitialized,false);assert.equal(opening.clinicId,1);assert.ok(opening.pharmacyProducts>0);assert.ok(opening.depotProducts>0);
 const openingData=await logistics();assert.equal(openingData.opening.initialized,true);assert.equal(openingData.opening.assignedHere,true);assert.equal(openingData.locations.find(l=>Number(l.id)===opening.depotId).name,'Dépôt 1');assert.equal(openingData.locations.find(l=>Number(l.id)===opening.pharmacyId).name,'Pharmacie 1');
 assert.equal(Boolean(openingData.locations.find(l=>Number(l.id)===pharmacy1).isDefault),true,'An existing default pharmacy must remain the default');
 const [afterOpening]=await db.query('SELECT code_prod,qte_prod,qtedepot,pua FROM ??.tproduit ORDER BY code_prod',[testDatabase]);assert.deepEqual(afterOpening,beforeOpening,'Opening allocation must preserve every global quantity and purchase price');
 const [purchasesAfterOpening]=await db.query('SELECT COUNT(*) AS n FROM ??.tachat',[testDatabase]);assert.equal(purchasesAfterOpening[0].n,purchasesBeforeOpening[0].n,'Opening stock must not create purchases');
 const [remaining]=await db.query("SELECT p.code_prod,COALESCE(p.qte_prod,0)-(SELECT COALESCE(SUM(b.quantity),0) FROM ??.medicine_location_balances b JOIN ??.medicine_locations l ON l.id=b.location_id WHERE b.product_id=p.code_prod AND l.kind='pharmacy') AS pharmacy,COALESCE(p.qtedepot,0)-(SELECT COALESCE(SUM(b.quantity),0) FROM ??.medicine_location_balances b JOIN ??.medicine_locations l ON l.id=b.location_id WHERE b.product_id=p.code_prod AND l.kind='depot') AS depot FROM ??.tproduit p",[testDatabase,testDatabase,testDatabase,testDatabase,testDatabase]);assert.ok(remaining.every(r=>Math.abs(Number(r.pharmacy))<1e-8&&Math.abs(Number(r.depot))<1e-8));
 const [openingEvents]=await db.query("SELECT COUNT(*) AS n FROM ??.medicine_location_events WHERE kind='opening_balance'",[testDatabase]);assert.equal(Number(openingEvents[0].n),opening.depotProducts+opening.pharmacyProducts);
 const retriedOpening=await (await check('/api/clinic/medicines/opening-balances','POST',{})).json();assert.equal(retriedOpening.alreadyInitialized,true);assert.equal(retriedOpening.pharmacyId,opening.pharmacyId);
 await check('/api/clinic/medicines/opening-balances','POST',{},409,other);
 const [openingAgain]=await db.query("SELECT COUNT(*) AS n FROM ??.medicine_location_events WHERE kind='opening_balance'",[testDatabase]);assert.equal(openingAgain[0].n,openingEvents[0].n);
 await transfer(opening.pharmacyId,pharmacy2,[{productId:medA,quantity:1}],'after-opening-transfer');const openingQuantityAfterTransfer=await balance(opening.pharmacyId,medA);
 await check('/api/clinic/medicines/opening-balances','POST',{});assert.equal(await balance(opening.pharmacyId,medA),openingQuantityAfterTransfer,'Retrying the import must not reset subsequent movements');

 // Non-commercial write-offs for expired or damaged stock, isolated by location.
 for(const headers of [reader,pharmacist])await check('/api/clinic/medicines/write-offs','POST',{},403,headers);
 await check('/api/clinic/medicines/write-offs','POST',{},401,superAdmin);
 const writeoffProduct=(await (await adminCheck('/products','POST',{...input,name:'Write-off medicine',expiresOn:'2025-01-01'},201)).json()).id;
 await check('/api/clinic/medicines/receipts','POST',{supplierId:supplier,locationId:depotId,reference:'WRITE-OFF-ENTRY',receivedOn:today,requestKey:'writeoff-entry',lines:[{productId:writeoffProduct,quantity:20,purchasePrice:9,updatePurchasePrice:false}]},201,depot);
 await transfer(depotId,pharmacy1,[{productId:writeoffProduct,quantity:10}],'writeoff-p1');await transfer(pharmacy1,pharmacy2,[{productId:writeoffProduct,quantity:4}],'writeoff-p2');
 const accountingSnapshot=async()=>{const result={};for(const table of ['tachat','pharmacy_delivery_events','clinic_invoices','clinic_invoice_items','clinic_invoice_payments']){const [rows]=await db.query('SELECT COUNT(*) AS n FROM ??.??',[testDatabase,table]);result[table]=Number(rows[0].n);}return result;};
 const beforeWriteoffs=await accountingSnapshot(),medicineBeforeWriteoffs=await baselineProduct(writeoffProduct);
 const writeoffBody={productId:writeoffProduct,locationId:pharmacy1,quantity:2,category:'expired',reason:'Expiration physically confirmed',reference:'PV-001',requestKey:'expired-writeoff'};
 const writeoff=await (await check('/api/clinic/medicines/write-offs','POST',writeoffBody,201,depot)).json();assert.equal(writeoff.quantityBefore,6);assert.equal(writeoff.quantityAfter,4);assert.equal(await balance(pharmacy1,writeoffProduct),4);assert.equal(await balance(pharmacy2,writeoffProduct),4);assert.equal(await balance(depotId,writeoffProduct),10);
 assert.equal((await (await check('/api/clinic/medicines/write-offs','POST',writeoffBody,201,depot)).json()).movementId,writeoff.movementId);assert.equal(await balance(pharmacy1,writeoffProduct),4,'Retry cannot remove stock twice');
 await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,quantity:3},409,depot);
 for(const [key,body,status] of [['zero',{quantity:0},400],['negative',{quantity:-1},400],['precision',{quantity:0.0001},400],['missing-reason',{reason:''},400],['wrong-category',{category:'sale'},400],['too-much',{quantity:100},409],['wrong-clinic',{locationId:otherPharmacy},403],['missing-product',{productId:999999},404]])await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,...body,requestKey:'invalid-writeoff-'+key},status,depot);
 assert.equal(await balance(pharmacy1,writeoffProduct),4);
 await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,locationId:depotId,quantity:3,category:'damaged',reason:'Damaged packages',requestKey:'damaged-depot'},201,depot);assert.equal(await balance(depotId,writeoffProduct),7);assert.equal(Number((await baselineProduct(writeoffProduct)).qte_prod),8);assert.equal(Number((await baselineProduct(writeoffProduct)).qtedepot),7);
 let archivedWriteoff=await getProduct(writeoffProduct);await adminCheck('/products/'+writeoffProduct+'/status','PATCH',{active:false,version:archivedWriteoff.version});
 await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,locationId:pharmacy2,quantity:1,category:'damaged',requestKey:'archived-writeoff'},201,depot);assert.equal(await balance(pharmacy2,writeoffProduct),3,'Archived medicines can still be physically withdrawn');assert.equal(Number((await baselineProduct(writeoffProduct)).hospelyvia_active),0);
 const raceWriteoffs=await Promise.all(['a','b'].map(key=>request('/api/clinic/medicines/write-offs','POST',{...writeoffBody,quantity:3,category:'damaged',requestKey:'writeoff-race-'+key},depot)));assert.deepEqual(raceWriteoffs.map(r=>r.status).sort(),[201,409]);assert.equal(await balance(pharmacy1,writeoffProduct),1);
 const sameWriteoff={...writeoffBody,locationId:depotId,quantity:2,category:'damaged',requestKey:'writeoff-concurrent-retry'};const duplicateWriteoffs=await Promise.all([request('/api/clinic/medicines/write-offs','POST',sameWriteoff,depot),request('/api/clinic/medicines/write-offs','POST',sameWriteoff,depot)]);assert.ok(duplicateWriteoffs.every(r=>r.status===201));const duplicateWriteoffResults=await Promise.all(duplicateWriteoffs.map(r=>r.json()));assert.equal(duplicateWriteoffResults[0].movementId,duplicateWriteoffResults[1].movementId);assert.equal(await balance(depotId,writeoffProduct),5);
 await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,quantity:1,category:'damaged',requestKey:'all-remaining-stock'},201,depot);assert.equal(await balance(pharmacy1,writeoffProduct),0);await check('/api/clinic/medicines/write-offs','POST',{...writeoffBody,quantity:1,requestKey:'empty-stock'},409,depot);
 const medicineAfterWriteoffs=await baselineProduct(writeoffProduct);for(const field of ['pua','marge_det','lib_prod','emb_prod','Barcode'])assert.equal(medicineAfterWriteoffs[field],medicineBeforeWriteoffs[field]);assert.equal(String(medicineAfterWriteoffs.date_exp),String(medicineBeforeWriteoffs.date_exp));assert.deepEqual(await accountingSnapshot(),beforeWriteoffs,'Write-offs must not create purchases, patient deliveries, invoices or payments');
 assert.equal(Number(medicineAfterWriteoffs.qte_prod),3);assert.equal(Number(medicineAfterWriteoffs.qtedepot),5);
 const [writeoffEvents]=await db.query("SELECT * FROM ??.medicine_location_events WHERE product_id=? AND kind LIKE 'writeoff_%' ORDER BY id",[testDatabase,writeoffProduct]);assert.equal(writeoffEvents.length,6);assert.equal(writeoffEvents[0].kind,'writeoff_expired');assert.equal(Number(writeoffEvents[0].source_before),6);assert.equal(Number(writeoffEvents[0].source_after),4);assert.equal(Number(writeoffEvents[0].actor_id),7);assert.equal(Number(writeoffEvents[0].clinic_id),1);assert.ok(writeoffEvents[0].target_label.includes('Périmé'));
 const [writeoffSynthesis]=await db.query("SELECT SUM(s.qte_vendue) AS sold,SUM(s.qte_entree) AS purchased,COUNT(*) AS n FROM ??.tsynthese s JOIN ??.medicine_stock_movements m ON m.synthesis_id=s.code_mvt WHERE m.product_id=? AND m.kind LIKE 'writeoff_%'",[testDatabase,testDatabase,writeoffProduct]);assert.equal(Number(writeoffSynthesis[0].n),6);assert.equal(Number(writeoffSynthesis[0].sold),0);assert.equal(Number(writeoffSynthesis[0].purchased),0);
 console.log('OK: shared stock read permissions, clinic administrator, warehouse/depot roles, subscription masks, immediate revocation, no super-admin stock administration, purchase triggers without double counting, depot transfers, inventory, returns, reversals, concurrent withdrawals, retries, pharmacy delivery/substitution integration, historical sources, archive safety, acquired billing prices, atomic receipt/transfer carts, optional zero/null purchase prices, supplier and receipt provenance, expiration capture, multiple clinic pharmacies, legacy allocation, cross-clinic rejection and dispensing-location stock integration, one-time opening balances, unchanged aggregate quantities/prices, no duplicate purchases, rollback on inconsistency and preserved later movements, expired/damaged write-offs, partial/full withdrawals, isolated depot/pharmacy balances, immutable commercial records and serialized/idempotent stock deductions.');
}catch(error){console.error(error);if(logs)console.error(logs);process.exitCode=1;}finally{if(child&&child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}await db.query('DROP DATABASE IF EXISTS ??',[testDatabase]);await db.end();}
