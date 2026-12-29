import type {publicFeatures} from './publicFeatures';
type Feature = (typeof publicFeatures)[number];
export const publicOrigin = 'https://hospelyvia.chlagrace-fogra.com';
export const publicTitle = 'Hospelyvia — Logiciel de gestion hospitalière et clinique';
export const publicDescription = 'Gérez patients, consultations, laboratoire, hospitalisation, pharmacie, stocks et facturation avec Hospelyvia, développé par Homni Services.';
export const featureSlug = (title:string) => title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const featurePath = (slug:string) => `/fonctionnalites/${slug}/`;
export function readPublicFeatureSlug(){
 return /^\/fonctionnalites\/([a-z0-9-]+)\/?$/.exec(window.location.pathname)?.[1] ?? /^#fonctionnalite\/([a-z0-9-]+)$/.exec(window.location.hash)?.[1] ?? null;
}
export function metadata(feature?:Feature){
 const url=publicOrigin+(feature?featurePath(featureSlug(feature.title)):'/');
 return {title:feature?`${feature.title} | Hospelyvia`:publicTitle,description:feature?.text??publicDescription,url};
}
export function structuredData(feature?:Feature){
 const {title,description,url}=metadata(feature);
 return {'@context':'https://schema.org','@graph':[
  {'@type':'Organization','@id':`${publicOrigin}/#developer`,name:'Homni Services'},
  {'@type':'WebSite','@id':`${publicOrigin}/#website`,name:'Hospelyvia',url:publicOrigin+'/',inLanguage:'fr',publisher:{'@id':`${publicOrigin}/#developer`}},
  {'@type':'SoftwareApplication','@id':`${publicOrigin}/#application`,name:'Hospelyvia',applicationCategory:'BusinessApplication',operatingSystem:'Web',url:publicOrigin+'/',description:publicDescription,creator:{'@id':`${publicOrigin}/#developer`}},
  {'@type':'WebPage','@id':url,name:title,description,url,inLanguage:'fr',isPartOf:{'@id':`${publicOrigin}/#website`},about:{'@id':`${publicOrigin}/#application`}},
  ...(feature?[{'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Accueil',item:publicOrigin+'/'},{'@type':'ListItem',position:2,name:feature.title,item:url}]}]:[])
 ]};
}
export function updatePublicMetadata(feature?:Feature){
 const {title,description,url}=metadata(feature);document.title=title;
 for(const [key,value] of Object.entries({'description':description,'og:title':title,'og:description':description,'og:url':url,'twitter:title':title,'twitter:description':description})){
  const attr=key.startsWith('og:')?'property':'name';let tag=document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if(!tag){tag=document.createElement('meta');tag.setAttribute(attr,key);document.head.append(tag);}tag.content=value;
 }
 let canonical=document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');if(!canonical){canonical=document.createElement('link');canonical.rel='canonical';document.head.append(canonical);}canonical.href=url;
 let schema=document.getElementById('public-schema');if(!schema){schema=document.createElement('script');schema.id='public-schema';schema.setAttribute('type','application/ld+json');document.head.append(schema);}schema.textContent=JSON.stringify(structuredData(feature));
}
