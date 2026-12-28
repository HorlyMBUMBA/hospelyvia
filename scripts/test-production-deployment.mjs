import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import {existsSync,readFileSync} from 'node:fs';
import mysql from 'mysql2/promise';
import {readDatabaseConfig} from '../dist-server/server/database-config.js';
import {schemaWithoutDatabaseSelection,selectConfiguredDatabase} from '../dist-server/server/database-bootstrap.js';
const hostinger=readDatabaseConfig({NODE_ENV:'production',DB_HOST:'localhost',DB_NAME:'hosting_test',DB_USER:'hosting_user',DB_PASSWORD:'temporary-test'});assert.equal(hostinger.host,'127.0.0.1');assert.equal(hostinger.database,'hosting_test');
const url=readDatabaseConfig({NODE_ENV:'production',DATABASE_URL:'mysql://user:p%40ss@localhost:3307/site_db'});assert.equal(url.password,'p@ss');assert.equal(url.port,3307);assert.equal(url.host,'127.0.0.1');
assert.equal(readDatabaseConfig({MYSQL_DATABASE:'legacy_db',DB_NAME:'host_db'}).database,'legacy_db');assert.throws(()=>readDatabaseConfig({NODE_ENV:'production'}),/DB_USER/);assert.throws(()=>readDatabaseConfig({MYSQL_PORT:'bad'}),/port/);assert.throws(()=>readDatabaseConfig({DATABASE_URL:'invalid'}),/DATABASE_URL/);
const schema=readFileSync('server/schema.sql','utf8'),body=schemaWithoutDatabaseSelection(schema);assert.ok(!/CREATE DATABASE|USE eclinic_db/i.test(body));assert.ok(body.includes('CREATE TABLE IF NOT EXISTS clinics'));assert.throws(()=>schemaWithoutDatabaseSelection('SELECT 1;'),/interrompue/);
assert.ok(existsSync('dist-server/server/schema.sql'));assert.ok(existsSync('dist-server/server/subscriptions-schema.sql'));assert.ok(existsSync('dist/index.html'));
const calls=[];await selectConfiguredDatabase({query:async(...args)=>calls.push(args)},'prefixed_hosting_db',true);assert.deepEqual(calls,[['USE ??',['prefixed_hosting_db']]]);
await assert.rejects(()=>selectConfiguredDatabase({query:async()=>{throw Object.assign(Error(),{code:'ER_BAD_DB_ERROR'});}},'missing',true),/Hostinger/);
const config=readDatabaseConfig(),database='deployment_test_'+randomBytes(6).toString('hex');const admin=await mysql.createConnection({host:config.host,port:config.port,user:config.user,password:config.password});let child;
try{
 await admin.query('CREATE DATABASE ??',[database]);await admin.query('CREATE TABLE ??.clinics(id INT PRIMARY KEY)',[database]);
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 const env={...process.env,NODE_ENV:'production',PORT:String(port),HOST:'127.0.0.1',TRUST_PROXY:'1',DB_HOST:config.host,DB_PORT:String(config.port),DB_USER:config.user,DB_PASSWORD:config.password,DB_NAME:database,JWT_SECRET:randomBytes(48).toString('hex'),SMTP_HOST:'',DOTENV_CONFIG_PATH:'__nonexistent_deployment_test_env__'};for(const k of Object.keys(env))if(k.startsWith('MYSQL_')||k==='DATABASE_URL')delete env[k];
 child=spawn(process.execPath,['-e',"require('./server.js')"],{env,stdio:['ignore','pipe','pipe']});let logs='';child.stdout.on('data',b=>logs+=b.toString());child.stderr.on('data',b=>logs+=b.toString());
 const base='http://127.0.0.1:'+port;let ready=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/health');if(r.ok){ready=true;break;}}catch{}if(child.exitCode!==null)break;await new Promise(resolve=>setTimeout(resolve,100));}
 assert.ok(ready,'Le serveur de production doit démarrer avec les seules variables DB_*.');
 assert.equal((await (await fetch(base+'/api/health')).json()).status,'ok');const home=await fetch(base+'/');assert.equal(home.status,200);const html=await home.text();assert.match(html,/Hospelyvia/);assert.match(home.headers.get('cache-control'),/no-store/);
 const script=html.match(/src="([^"\s]+\.js)"/)[1];const asset=await fetch(base+script);assert.equal(asset.status,200);assert.match(asset.headers.get('cache-control'),/immutable/);
 assert.equal((await fetch(base+'/fonctionnalites/consultation',{headers:{Accept:'text/html'}})).status,200);const missingApi=await fetch(base+'/api/nonexistent');assert.equal(missingApi.status,404);assert.equal((await missingApi.json()).error.code,'api_not_found');
 for(const path of ['/assets/missing.js','/.env','/server/schema.sql'])assert.equal((await fetch(base+path)).status,404,path);
 assert.equal((await fetch(base+'/api/auth/me')).status,401);
 console.log('Déploiement : démarrage réel en production, variables Hostinger DB_*, interface/API sur un port, routes SPA, assets, fichiers privés et sélection de la bonne base vérifiés.');
}finally{
 if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
 await admin.query('DROP DATABASE ??',[database]);await admin.end();
}
