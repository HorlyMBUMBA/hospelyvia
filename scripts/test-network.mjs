import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
const source=await readFile('src/network.ts','utf8');
const js=stripTypeScriptTypes(source);
const network=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const original=globalThis.fetch;let calls=[];
try{
 let failed=false;
 globalThis.fetch=async(path)=>{calls.push(path);if(path==='/api/health')return new Response('{}');if(!failed){failed=true;throw new TypeError('network lost');}return new Response('{}');};
 assert.equal((await network.resilientFetch('/api/patients')).status,200);
 assert.equal(calls.filter(p=>p==='/api/patients').length,2,'Read resumes after a network failure');
 assert.equal(network.networkSnapshot().busy,0);
 calls=[];globalThis.fetch=async(path)=>{calls.push(path);if(path==='/api/health')return new Response('{}');throw new TypeError('response lost');};
 await assert.rejects(network.resilientFetch('/api/invoices',{method:'POST',body:'{}'}));
 assert.equal(calls.filter(p=>p==='/api/invoices').length,1,'A write with unknown outcome is never repeated');
 assert.equal(network.networkSnapshot().uncertain,true);network.dismissNetworkWarning();
 globalThis.fetch=async()=>new Response('{}');await network.checkConnection();
 const aborted=new AbortController();aborted.abort();calls=[];
 globalThis.fetch=async(path)=>{calls.push(path);return new Response('{}');};
 await assert.rejects(network.resilientFetch('/api/patients',{signal:aborted.signal}));assert.equal(calls.length,0);
 const stopped=new AbortController();
 globalThis.fetch=async()=>{throw new TypeError('offline');};await network.checkConnection();
 const waiting=network.resilientFetch('/api/patients',{signal:stopped.signal});stopped.abort();await assert.rejects(waiting);assert.equal(network.networkSnapshot().busy,0);
 console.log('Réseau : reprise des lectures, absence de doublon en écriture, annulation et fin du chargement vérifiées.');
}finally{globalThis.fetch=original;}
