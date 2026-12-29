// .env configures NODE_ENV=development for the local API; don't let that pull
// React's development runtime into the production client bundle.
process.env.NODE_ENV = "production";

const { build } = await import("vite");
await build();

// Render the same public React components for visitors and crawlers, without a database.
const {createServer}=await import('vite');
const {readFile,mkdir,writeFile}=await import('node:fs/promises');
const server=await createServer({server:{middlewareMode:true},appType:'custom'});
try{
 const {publicFeatures,featurePath,featureSlug,metadata,structuredData,publicOrigin,renderPublic}=await server.ssrLoadModule('/scripts/prerender-public.tsx');
 const template=await readFile('dist/index.html','utf8');
 const escape=value=>String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const urls=[];
 for(const feature of [undefined,...publicFeatures]){
  const slug=feature?featureSlug(feature.title):null;
  const path=slug?featurePath(slug):'/';const meta=metadata(feature);urls.push(meta.url);
  const head=`<link rel="canonical" href="${escape(meta.url)}" />
<meta name="robots" content="index, follow, max-image-preview:large" />
<meta property="og:type" content="website" /><meta property="og:site_name" content="Hospelyvia" /><meta property="og:locale" content="fr_FR" />
<meta property="og:title" content="${escape(meta.title)}" /><meta property="og:description" content="${escape(meta.description)}" /><meta property="og:url" content="${escape(meta.url)}" />
<meta property="og:image" content="${publicOrigin}/social-card.png" /><meta property="og:image:alt" content="Hospelyvia — Gestion hospitalière et clinique, développé par Homni Services" />
<meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="${escape(meta.title)}" /><meta name="twitter:description" content="${escape(meta.description)}" /><meta name="twitter:image" content="${publicOrigin}/social-card.png" />
<script id="public-schema" type="application/ld+json">${JSON.stringify(structuredData(feature)).replace(/</g,'\\u003c')}</script>`;
  const html=template.replace(/<title>[^<]*<\/title>/,`<title>${escape(meta.title)}</title>`).replace(/<meta name="description"[^>]*\/>/,`<meta name="description" content="${escape(meta.description)}" />`).replace('</head>',head+'</head>').replace('<div id="root"></div>',`<div id="root">${renderPublic(slug)}</div>`);
  const directory=`dist${path}`;await mkdir(directory,{recursive:true});await writeFile(`${directory}${path.endsWith('/')?'':'/'}index.html`,html);
 }
 await writeFile('dist/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url=>`<url><loc>${escape(url)}</loc></url>`).join('')}</urlset>`);
 await writeFile('dist/robots.txt',`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\nDisallow: /connexion/\nSitemap: ${publicOrigin}/sitemap.xml\n`);
 console.log(`SEO : ${urls.length} pages publiques pré-rendues et sitemap généré.`);
}finally{await server.close();}
