import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

const testDatabase = 'hospelyvia_auth_test_' + randomBytes(6).toString('hex');
const db = await mysql.createConnection({ host: process.env.MYSQL_HOST ?? '127.0.0.1', port: Number(process.env.MYSQL_PORT ?? 3306), user: process.env.MYSQL_USER ?? 'root', password: process.env.MYSQL_PASSWORD ?? '' });
const sourceDatabase = process.env.MYSQL_DATABASE ?? 'eclinic_db';
assert.match(testDatabase, /^hospelyvia_auth_test_[a-f0-9]{12}$/);
let child;
try {
  await db.query('CREATE DATABASE ??', [testDatabase]);
  for (const table of ['clinics', 'users', 'clinic_user_roles', 'clinic_user_role_events', 'entite', 'clinic_subscriptions', 'clinic_subscription_events', 'subscription_plans', 'subscription_plan_events']) await db.query('CREATE TABLE ??.?? LIKE ??.??', [testDatabase, table, sourceDatabase, table]);
  await db.query('INSERT INTO ??.clinics (id, name, status) VALUES (1, ?, ?)', [testDatabase, 'Test clinic', 'active']);
  const modules = [...(await readFile('shared/permissions.ts', 'utf8')).matchAll(/id: "([a-zA-Z]+)"/g)].map(match => match[1]);
  const standardPreset = ['dashboard', 'patients', 'appointments', 'records', 'vitalsIntake', 'consultation', 'prescription', 'invoicePayment'];
  for (const [id, enabled, price] of [['trial', modules, '0.00'], ['standard', standardPreset, null], ['professional', modules.filter(module => module !== 'maternity'), null]]) await db.query("INSERT INTO ??.subscription_plans (id, modules, price_usd) VALUES (?, ?, ?)", [testDatabase, id, JSON.stringify(enabled), price]);
  const today = new Date().toISOString().slice(0, 10);
  const end = new Date(today + 'T00:00:00Z'); end.setUTCDate(end.getUTCDate() + 29);
  await db.query("INSERT INTO ??.clinic_subscriptions (clinic_id, plan, starts_on, ends_on, modules) VALUES (1, 'trial', ?, ?, ?)", [testDatabase, today, end.toISOString().slice(0, 10), JSON.stringify(modules)]);
  const password = randomBytes(24).toString('hex');
  const hash = await bcrypt.hash(password, 4);
  await db.query("INSERT INTO ??.users (clinic_id, name, email, password_hash, role) VALUES (NULL, 'Admin test', 'admin@test.invalid', ?, 'super_admin'), (1, 'Clinic test', 'clinic@test.invalid', ?, 'clinic_admin')", [testDatabase, hash, hash]);
  const listener = net.createServer(); listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: process.cwd(), env: { ...process.env, MYSQL_DATABASE: testDatabase, PORT: String(port), NODE_ENV: 'test', JWT_SECRET: randomBytes(48).toString('hex') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let logs = ''; child.stdout.on('data', chunk => { logs += chunk; }); child.stderr.on('data', chunk => { logs += chunk; });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(base + '/api/health')).ok; } catch {}
    if (ready) break;
    if (child.exitCode !== null) throw new Error('API test failed: ' + logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Test API started');
  const login = (path, email, value = password) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: value }) });
  let adminCookie;
  for (const path of ['/api/auth/login', '/api/super-admin/login']) {
    const response = await login(path, 'admin@test.invalid'); assert.equal(response.status, 200, path);
    assert.equal((await response.json()).role, 'super_admin');
    const cookie = response.headers.get('set-cookie'); assert.ok(cookie?.includes('eclinic_admin_session=')); assert.ok(!cookie.includes('eclinic_session='));
    const headers = { cookie: cookie.split(';')[0] }; adminCookie = headers.cookie;
    assert.equal((await fetch(base + '/api/super-admin/session', { headers })).status, 200);
    assert.equal((await fetch(base + '/api/auth/me', { headers })).status, 401);
  }
  assert.equal((await login('/api/auth/login', 'admin@test.invalid', 'incorrect')).status, 401);
  const clinic = await login('/api/auth/login', 'clinic@test.invalid'); assert.equal(clinic.status, 200); assert.equal((await clinic.json()).user.role, 'clinic_admin');
  const clinicHeaders = { cookie: clinic.headers.get('set-cookie').split(';')[0] };
  const adminHeaders = { cookie: adminCookie, 'content-type': 'application/json' };
  const subscriptionPath = '/api/super-admin/clinics/1/subscription';
  const standardModules = ['dashboard', 'patients', 'appointments', 'records', 'vitalsIntake', 'consultation', 'prescription', 'invoicePayment'];
  const standard = { plan: 'standard', startsOn: today, endsOn: end.toISOString().slice(0, 10), status: 'active', modules: standardModules };
  const saveSubscription = input => fetch(base + subscriptionPath, { method: 'PUT', headers: adminHeaders, body: JSON.stringify(input) });
  assert.equal((await fetch(base + subscriptionPath, { method: 'PUT', headers: { ...clinicHeaders, 'content-type': 'application/json' }, body: JSON.stringify(standard) })).status, 401, 'Clinic cannot administer subscriptions');
  assert.equal((await saveSubscription({ ...standard, modules: [...standard.modules, 'hospitalization'] })).status, 400, 'Reject out of plan module');
  assert.equal((await saveSubscription({ ...standard, startsOn: '2026-02-30' })).status, 400, 'Reject invalid date');
  assert.equal((await saveSubscription({ ...standard, startsOn: '2030-01-02', endsOn: '2030-01-01' })).status, 400, 'Reject reversed range');
  assert.equal((await saveSubscription({ ...standard, plan: 'trial', modules, endsOn: today })).status, 400, 'Trial is exactly 30 days');
  assert.equal((await saveSubscription(standard)).status, 200);
  let me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); assert.equal(me.status, 200); let session = await me.json(); assert.equal(session.user.permissions.hospitalization.read, false); assert.equal(session.user.permissions.patients.create, true);
  assert.equal((await fetch(base + '/api/hospitalisations/count', { headers: clinicHeaders })).status, 403, 'Clinic admin cannot bypass modules');
  const professional = { ...standard, plan: 'professional', modules: modules.filter(module => module !== 'maternity') };
  assert.equal((await saveSubscription(professional)).status, 200);
  me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); session = await me.json(); assert.equal(session.user.permissions.hospitalization.read, true); assert.equal(session.user.permissions.maternity.read, false);
  assert.equal((await saveSubscription({ ...standard, startsOn: '2020-01-01', endsOn: '2020-01-30' })).status, 200);
  me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); assert.equal(me.status, 403); assert.equal((await me.json()).error.code, 'subscription_expired');
  assert.equal((await login('/api/auth/login', 'clinic@test.invalid')).status, 403, 'Expired subscription blocks login');
  assert.equal((await saveSubscription({ ...standard, startsOn: '2099-01-01', endsOn: '2099-02-01' })).status, 200);
  me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); assert.equal((await me.json()).error.code, 'subscription_scheduled');
  assert.equal((await saveSubscription({ ...standard, status: 'suspended' })).status, 200);
  me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); assert.equal((await me.json()).error.code, 'subscription_suspended');
  assert.equal((await saveSubscription({ ...standard, endsOn: today })).status, 200, 'Renewal restores access, end day inclusive');
  assert.equal((await fetch(base + '/api/auth/me', { headers: clinicHeaders })).status, 200);
  const historyResponse = await fetch(base + subscriptionPath + '/history', { headers: adminHeaders }); assert.equal(historyResponse.status, 200); const history = await historyResponse.json(); assert.equal(history.history.length, 6); assert.equal(history.history[0].updatedBy, 'admin@test.invalid');
  assert.equal((await fetch(base + '/api/super-admin/clinics', { headers: adminHeaders })).status, 200);
  await db.query("INSERT INTO ??.clinics (id, name, status) VALUES (2, 'Pending test clinic', 'pending')", [testDatabase]);
  const approve = () => fetch(base + '/api/super-admin/clinics/2/status', { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ status: 'active' }) });
  assert.equal((await approve()).status, 200, 'Approval starts trial');
  const [trialRows] = await db.query("SELECT plan, DATEDIFF(ends_on, starts_on) + 1 AS days, DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on FROM ??.clinic_subscriptions WHERE clinic_id=2", [testDatabase]);
  assert.equal(trialRows[0].plan, 'trial'); assert.equal(trialRows[0].days, 30); assert.equal(trialRows[0].starts_on, today);
  assert.equal((await approve()).status, 200);
  const [trialHistory] = await db.query('SELECT COUNT(*) AS count FROM ??.clinic_subscription_events WHERE clinic_id=2', [testDatabase]); assert.equal(trialHistory[0].count, 1, 'Reapproval does not reset trial');


  assert.equal((await login('/api/super-admin/login', 'clinic@test.invalid')).status, 401);

  for (const [query, count] of [['Clinic test', 1], ['clinic@test.invalid', 1], ['2', 1], ['does-not-exist', 0], ["%_\\'", 0]]) {
    const found = await fetch(base + '/api/super-admin/clinics?q=' + encodeURIComponent(query), { headers: adminHeaders }); assert.equal(found.status, 200); assert.equal((await found.json()).clinics.length, count, 'Search ' + query);
  }
  assert.equal((await fetch(base + '/api/super-admin/subscription-plans', { headers: clinicHeaders })).status, 401);
  let plansResponse = await fetch(base + '/api/super-admin/subscription-plans', { headers: adminHeaders }); let plans = (await plansResponse.json()).plans;
  assert.equal(plans.length, 3); assert.equal(plans.find(plan => plan.id === 'trial').priceUsd, '0.00');
  const standardPlan = plans.find(plan => plan.id === 'standard');
  const putPlan = (id, body, headers = adminHeaders) => fetch(base + '/api/super-admin/subscription-plans/' + id, { method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await putPlan('standard', standardPlan, clinicHeaders)).status, 401);
  for (const priceUsd of ['-1', '1.001', '1000000', '1e2', 'not-a-price']) assert.equal((await putPlan('standard', { ...standardPlan, priceUsd })).status, 400);
  assert.equal((await putPlan('trial', { ...plans.find(plan => plan.id === 'trial'), priceUsd: '10.00' })).status, 400, 'Trial stays free');
  await db.query("INSERT INTO ??.clinics (id,name,status) VALUES (3,'Custom clinic','active')", [testDatabase]);
  await db.query("INSERT INTO ??.clinic_subscriptions (clinic_id,plan,starts_on,ends_on,modules) VALUES (3,'standard',?,?,?)", [testDatabase, today, end.toISOString().slice(0,10), JSON.stringify(['dashboard','patients'])]);
  const changedModules = [...standardModules.filter(module => module !== 'prescription'), 'hospitalization'];
  let updated = await putPlan('standard', { ...standardPlan, modules: changedModules, priceUsd: '49.95', billingPeriod: 'month' }); assert.equal(updated.status, 200); assert.equal((await updated.json()).affectedClinics, 2);
  assert.equal((await putPlan('standard', { ...standardPlan, priceUsd: '50.00' })).status, 409, 'Stale edit rejected');
  me = await fetch(base + '/api/auth/me', { headers: clinicHeaders }); session = await me.json(); assert.equal(session.subscription.priceUsd, '49.95'); assert.equal(session.subscription.billingPeriod, 'month'); assert.equal(session.user.permissions.hospitalization.read, true); assert.equal(session.user.permissions.prescription.read, false);
  const [custom] = await db.query('SELECT modules FROM ??.clinic_subscriptions WHERE clinic_id=3', [testDatabase]); assert.deepEqual(typeof custom[0].modules === 'string' ? JSON.parse(custom[0].modules) : custom[0].modules, ['dashboard','patients'], 'Per-clinic restriction preserved');
  assert.equal((await saveSubscription(standard)).status, 400, 'Removed module rejected immediately');
  assert.equal((await saveSubscription({ ...standard, modules: changedModules })).status, 200, 'New configured modules accepted');
  const trialPlan = plans.find(plan => plan.id === 'trial');
  assert.equal((await putPlan('trial', { ...trialPlan, modules: ['dashboard','patients'], priceUsd: '0.00', billingPeriod: 'subscription' })).status, 200, 'Trial modules are configurable while free');
  const [trialConfigured] = await db.query('SELECT modules FROM ??.clinic_subscriptions WHERE clinic_id=2', [testDatabase]); assert.deepEqual(typeof trialConfigured[0].modules === 'string' ? JSON.parse(trialConfigured[0].modules) : trialConfigured[0].modules, ['dashboard','patients']);
  const [audit] = await db.query('SELECT price_usd, updated_by FROM ??.subscription_plan_events WHERE plan=\'standard\'', [testDatabase]); assert.equal(audit[0].price_usd, '49.95'); assert.equal(audit[0].updated_by, 'admin@test.invalid');

  const newClinic = { clinicName: 'Clinique test précise', nationalId: 'NAT-TEST-001', rccm: 'RCCM-TEST-001', taxNumber: 'TAX-TEST-001', phone: '+243000000000', address: '123 rue des Tests, quartier Central', logoData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFz0AAAAASUVORK5CYII=', adminName: 'Administrateur test', email: 'new-clinic@test.invalid', password, status: 'active', subscription: { ...professional } };
  const createClinic = (body, headers = adminHeaders) => fetch(base + '/api/super-admin/clinics', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await createClinic(newClinic, clinicHeaders)).status, 401);
  assert.equal((await createClinic({ ...newClinic, password: 'short' })).status, 400);
  assert.equal((await createClinic({ ...newClinic, clinicName: '' })).status, 400);
  assert.equal((await createClinic({ ...newClinic, logoData: 'data:image/png;base64,aW52YWxpZA==' })).status, 400);
  assert.equal((await createClinic({ ...newClinic, subscription: { ...professional, modules: [...professional.modules, 'maternity'] } })).status, 400);
  const createdResponse = await createClinic(newClinic); assert.equal(createdResponse.status, 201); assert.ok(!createdResponse.headers.get('set-cookie'), 'Super admin session unchanged');
  const created = await createdResponse.json(); assert.equal(created.name, newClinic.clinicName);
  const [createdClinics] = await db.query('SELECT * FROM ??.clinics WHERE id=?', [testDatabase, created.id]);
  assert.equal(createdClinics[0].national_id, newClinic.nationalId); assert.equal(createdClinics[0].rccm, newClinic.rccm); assert.equal(createdClinics[0].tax_number, newClinic.taxNumber); assert.equal(createdClinics[0].phone, newClinic.phone); assert.equal(createdClinics[0].address, newClinic.address); assert.equal(createdClinics[0].logo_data, newClinic.logoData); assert.equal(createdClinics[0].reviewed_by, 'admin@test.invalid');
  const [createdUsers] = await db.query('SELECT role,password_hash,clinic_id FROM ??.users WHERE email=?', [testDatabase,newClinic.email]); assert.equal(createdUsers[0].role,'clinic_admin'); assert.equal(createdUsers[0].clinic_id,created.id); assert.ok(await bcrypt.compare(password,createdUsers[0].password_hash)); assert.notEqual(createdUsers[0].password_hash,password);
  const [privateEntities] = await db.query("SELECT nom_entite FROM ??.entite WHERE clinic_id=?",[testDatabase,created.id]); assert.equal(privateEntities[0].nom_entite,'Privé');
  const [creationHistory] = await db.query('SELECT updated_by FROM ??.clinic_subscription_events WHERE clinic_id=?',[testDatabase,created.id]); assert.equal(creationHistory.length,1); assert.equal(creationHistory[0].updated_by,'admin@test.invalid');
  const newAdminLogin = await login('/api/auth/login',newClinic.email); assert.equal(newAdminLogin.status,200,'New administrator can log in');
  const newAdminHeaders = { cookie: newAdminLogin.headers.get('set-cookie').split(';')[0] };
  const [beforeDuplicate] = await db.query('SELECT COUNT(*) AS count FROM ??.clinics',[testDatabase]);
  assert.equal((await createClinic(newClinic)).status,409);
  const [afterDuplicate] = await db.query('SELECT COUNT(*) AS count FROM ??.clinics',[testDatabase]); assert.equal(afterDuplicate[0].count,beforeDuplicate[0].count,'Duplicate email rolls back clinic creation');
  const pendingCreate = await createClinic({ ...newClinic, email:'pending-clinic@test.invalid',status:'pending' }); assert.equal(pendingCreate.status,201); assert.equal((await login('/api/auth/login','pending-clinic@test.invalid')).status,403);

  const profilePath = base + '/api/super-admin/clinics/' + created.id + '/profile';
  assert.equal((await fetch(profilePath,{headers:clinicHeaders})).status,401);
  const profileResponse = await fetch(profilePath,{headers:adminHeaders}); assert.equal(profileResponse.status,200); const originalProfile = (await profileResponse.json()).clinic;
  assert.equal(originalProfile.name,newClinic.clinicName); assert.equal(originalProfile.nationalId,newClinic.nationalId); assert.equal(originalProfile.logoData,newClinic.logoData);
  const changedProfile = { ...originalProfile, name:'Clinique test mise à jour',nationalId:'NAT-UPDATED',rccm:'RCCM-UPDATED',taxNumber:'',phone:'+243111111111',address:'456 avenue des Tests',logoData:null,original:originalProfile,status:'suspended',email:'must-not-change@test.invalid' };
  const putProfile = (body,headers=adminHeaders,path=profilePath)=>fetch(path,{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await putProfile(changedProfile,clinicHeaders)).status,401);
  assert.equal((await putProfile({...changedProfile,name:''})).status,400);
  assert.equal((await putProfile({...changedProfile,rccm:'x'.repeat(81)})).status,400);
  assert.equal((await putProfile({...changedProfile,logoData:'data:image/png;base64,aW52YWxpZA=='})).status,400);
  assert.equal((await putProfile({...changedProfile,original:undefined})).status,400);
  assert.equal((await fetch(base+'/api/super-admin/clinics/9999999/profile',{headers:adminHeaders})).status,404);
  const updatedProfileResponse = await putProfile(changedProfile); assert.equal(updatedProfileResponse.status,200); const updatedProfile = (await updatedProfileResponse.json()).clinic; assert.equal(updatedProfile.name,changedProfile.name); assert.equal(updatedProfile.taxNumber,null); assert.equal(updatedProfile.logoData,null);
  assert.equal((await putProfile({...changedProfile,name:'Stale update'})).status,409,'Concurrent profile edit rejected');
  const replacement = await putProfile({ ...updatedProfile, logoData:newClinic.logoData, original:updatedProfile }); assert.equal(replacement.status,200); assert.equal((await replacement.json()).clinic.logoData,newClinic.logoData,'Valid replacement logo saved');
  const ownProfile = await fetch(base+'/api/clinic/profile',{headers:newAdminHeaders}); assert.equal(ownProfile.status,200); assert.equal((await ownProfile.json()).clinic.name,changedProfile.name);
  const [afterProfile] = await db.query('SELECT status,national_id,rccm,tax_number,phone,address,logo_data,reviewed_by FROM ??.clinics WHERE id=?',[testDatabase,created.id]); assert.equal(afterProfile[0].status,'active'); assert.equal(afterProfile[0].national_id,'NAT-UPDATED'); assert.equal(afterProfile[0].rccm,'RCCM-UPDATED'); assert.equal(afterProfile[0].address,changedProfile.address); assert.equal(afterProfile[0].phone,changedProfile.phone); assert.equal(afterProfile[0].reviewed_by,'admin@test.invalid');
  const [afterUserProfile] = await db.query('SELECT password_hash FROM ??.users WHERE email=?',[testDatabase,newClinic.email]); assert.equal(afterUserProfile[0].password_hash,createdUsers[0].password_hash);
  const [afterSubscription] = await db.query('SELECT plan FROM ??.clinic_subscriptions WHERE clinic_id=?',[testDatabase,created.id]); assert.equal(afterSubscription[0].plan,'professional');
  const foundUpdated = await fetch(base+'/api/super-admin/clinics?q='+encodeURIComponent(changedProfile.name),{headers:adminHeaders}); const foundUpdatedBody = await foundUpdated.json(); assert.equal(foundUpdated.status,200,JSON.stringify(foundUpdatedBody)+' '+logs); assert.equal(foundUpdatedBody.clinics.length,1);

  const publicOffersResponse = await fetch(base+'/api/public/subscription-plans'); assert.equal(publicOffersResponse.status,200); const publicOffers = (await publicOffersResponse.json()).plans; assert.equal(publicOffers.length,3);
  assert.equal(publicOffers.find(plan=>plan.id==='trial').priceUsd,'0.00'); assert.equal(publicOffers.find(plan=>plan.id==='standard').priceUsd,'49.95'); assert.deepEqual(publicOffers.find(plan=>plan.id==='standard').modules,changedModules);
  for (const plan of publicOffers) assert.deepEqual(Object.keys(plan).sort(),['billingPeriod','id','modules','priceUsd'],'Public offers do not expose audit fields');
  assert.equal((await fetch(base+'/api/clinic/subscription')).status,401);
  assert.equal((await saveSubscription({ ...standard, modules:changedModules, endsOn:today })).status,200);
  const ownSubscriptionResponse = await fetch(base+'/api/clinic/subscription',{headers:clinicHeaders}); assert.equal(ownSubscriptionResponse.status,200); const ownSubscription = await ownSubscriptionResponse.json(); assert.equal(ownSubscription.progress.daysRemaining,0); assert.equal(ownSubscription.progress.renewalSoon,true); assert.equal(ownSubscription.subscription.plan,'standard'); assert.ok(ownSubscription.history.length>1);
  for (const event of ownSubscription.history) { assert.ok(!('updatedBy' in event)); assert.ok(!('note' in event)); }
  const newOwnSubscription = await fetch(base+'/api/clinic/subscription',{headers:newAdminHeaders}); assert.equal(newOwnSubscription.status,200); const newOwnData = await newOwnSubscription.json(); assert.equal(newOwnData.subscription.plan,'professional'); assert.equal(newOwnData.history.length,1); assert.equal(newOwnData.progress.renewalSoon,false);
  await db.query("INSERT INTO ??.users (clinic_id,name,email,password_hash,role,account_status) VALUES (1,'Staff test','staff@test.invalid',?,'clinic_user','active')",[testDatabase,hash]);
  const staffLogin = await login('/api/auth/login','staff@test.invalid'); assert.equal(staffLogin.status,200); const staffHeaders={cookie:staffLogin.headers.get('set-cookie').split(';')[0]}; assert.equal((await fetch(base+'/api/clinic/subscription',{headers:staffHeaders})).status,403,'Subscription management reserved to clinic administrator');
  const adminSession = await fetch(base+'/api/super-admin/session',{headers:adminHeaders}); assert.equal(adminSession.status,200); assert.equal((await adminSession.json()).email,'admin@test.invalid');
  await db.query("UPDATE ??.users SET account_status = 'disabled' WHERE role = 'super_admin'", [testDatabase]);
  assert.equal((await login('/api/auth/login', 'admin@test.invalid')).status, 401);
  console.log('OK: clinic creation/updates, public dynamic offers, private subscription timeline, expiry warnings and administrator access isolation.');
} finally {
  if (child && child.exitCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
  await db.query('DROP DATABASE IF EXISTS ??', [testDatabase]);
  await db.end();
}
