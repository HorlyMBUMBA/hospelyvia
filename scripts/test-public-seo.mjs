import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import express from 'express';
import {attachProductionWeb} from '../dist-server/server/production-web.js';
const app=express();attachProductionWeb(app);
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
try{
 const sitemap=await(await fetch(base+'/sitemap.xml')).text();
 const urls=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match=>match[1]);
 assert.equal(urls.length,28);assert.equal(new Set(urls).size,28);
 const titles=new Set();
 for(const path of ['/confirmation-compte','/inscription-reussie']){
  const response=await fetch(base+path);assert.equal(response.status,200);assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');assert.equal(response.headers.get('cache-control'),'no-store');assert.ok((await response.text()).includes('noindex, nofollow'));assert.ok(!urls.some(url=>new URL(url).pathname===path));
 }
 for(const url of urls){
  const path=new URL(url).pathname;const res=await fetch(base+path);assert.equal(res.status,200,path);
  const html=await res.text();assert.ok(html.includes(`<link rel="canonical" href="${url}"`),path);
  assert.ok(html.includes('<h1>'),path);assert.ok(html.includes('Homni Services'),path);
  const title=/<title>(.*?)<\/title>/.exec(html)?.[1];assert.ok(title);assert.ok(!titles.has(title));titles.add(title);
  const schema=JSON.parse(/<script id="public-schema" type="application\/ld\+json">(.*?)<\/script>/.exec(html)[1]);assert.equal(schema['@graph'].find(item=>item['@type']==='WebPage').url,url);
  assert.ok(html.includes('og:image'));assert.ok(html.includes('twitter:card'));
  if(path!=='/')assert.ok(html.includes('Le parcours, étape par étape'));
  else assert.equal((html.match(/class="feature-card-toggle" href="\/fonctionnalites\//g)??[]).length,27);
 }
 const firstPath=new URL(urls[1]).pathname;
 const redirect=await fetch(base+firstPath.slice(0,-1),{redirect:'manual'});assert.equal(redirect.status,301);assert.equal(redirect.headers.get('location'),firstPath);
 const absent=await fetch(base+'/fonctionnalites/inconnue/');assert.equal(absent.status,404);assert.equal(absent.headers.get('x-robots-tag'),'noindex');
 const robots=await(await fetch(base+'/robots.txt')).text();assert.ok(robots.includes('Sitemap: https://hospelyvia.chlagrace-fogra.com/sitemap.xml'));assert.ok(robots.includes('Disallow: /api/'));
 assert.equal((await fetch(base+'/social-card.png')).status,200);
 assert.ok((await readFile('public/social-card.png')).length>0);
 console.log('SEO vérifié : 28 pages HTML, liens, métadonnées, JSON-LD, sitemap, robots, image, redirection et 404.');
}finally{await new Promise(resolve=>server.close(resolve));}
