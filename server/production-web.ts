import {existsSync,readFileSync} from 'node:fs';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import express,{type Express} from 'express';
export function attachProductionWeb(app:Express,directory=fileURLToPath(new URL('../../dist/',import.meta.url))){
 const index=join(directory,'index.html');if(!existsSync(index))throw Error('Interface compilée absente : exécutez npm run build avant npm start.');
 app.use('/api',(_q,r)=>{r.status(404).json({error:{code:'api_not_found'}});});
 for(const path of ['/confirmation-compte','/inscription-reussie'])app.get(path,(_q,r)=>{
  const html=readFileSync(index,'utf8').replace(/<meta name="robots"[^>]*>/g,'<meta name="robots" content="noindex, nofollow">');
  r.set({'X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).type('html').send(html);
 });
 app.use('/fonctionnalites',(q,r,next)=>{
  if(!['GET','HEAD'].includes(q.method))return next();
  const match=/^\/([a-z0-9-]+)\/?$/.exec(q.path);
  const page=match?join(directory,'fonctionnalites',match[1],'index.html'):null;
  if(!page||!existsSync(page)){r.set('X-Robots-Tag','noindex').status(404).send('Page introuvable');return;}
  if(!q.path.endsWith('/')){r.redirect(301,`${q.baseUrl}/${match![1]}/`);return;}
  r.set('Cache-Control','no-cache').sendFile(page);
 });
 app.use('/assets',express.static(join(directory,'assets'),{index:false,immutable:true,maxAge:'1y',dotfiles:'deny'}));
 app.use(express.static(directory,{index:false,redirect:false,dotfiles:'deny',maxAge:0}));
 app.use((q,r,next)=>{if(!['GET','HEAD'].includes(q.method))return next();if(!q.accepts('html')||extname(q.path)||q.path.split('/').some(p=>p.startsWith('.'))){r.sendStatus(404);return;}r.set('Cache-Control','no-store').sendFile(index);});
}
