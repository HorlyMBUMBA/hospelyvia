import {useEffect,useRef,useState,type ReactNode} from 'react';
export type AdminSection='dashboard'|'clinics'|'create'|'validations'|'subscriptions'|'offers'|'messages'|'support';
const groups=[
 {id:'clinics',label:'Cliniques',icon:'building',items:[{id:'clinics',label:'Liste des cliniques'},{id:'create',label:'Ajouter une clinique'},{id:'validations',label:'Demandes à valider'}]},
 {id:'subscriptions',label:'Abonnements',icon:'calendar',items:[{id:'subscriptions',label:'Suivi des abonnements'},{id:'offers',label:'Offres, modules et tarifs'}]},
 {id:'communication',label:'Communication',icon:'mail',items:[{id:'messages',label:'Messages publics'},{id:'support',label:'Support des cliniques'}]},
] as const;
export function SuperAdminNavigation({section,pending,onNavigate,tr,icon}:{section:AdminSection;pending:number;onNavigate:(s:AdminSection)=>void;tr:(s:string)=>string;icon:(s:string)=>ReactNode}){
 const [open,setOpen]=useState<string|null>(null);const nav=useRef<HTMLElement>(null);const triggers=useRef<Record<string,HTMLButtonElement|null>>({});
 function close(restore=false){const previous=open;setOpen(null);if(restore&&previous)triggers.current[previous]?.focus();}
 useEffect(()=>{const mobile=window.matchMedia('(max-width:800px)');const sync=()=>setOpen(mobile.matches?null:groups.find(g=>g.items.some(i=>i.id===section))?.id??null);sync();mobile.addEventListener('change',sync);return()=>mobile.removeEventListener('change',sync);},[section]);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(window.matchMedia('(max-width:800px)').matches&&!nav.current?.contains(e.target as Node))setOpen(null);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
 return <nav ref={nav} className="sa-navigation sa-grouped-navigation" aria-label={tr('Menu super administrateur')} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close(true);}}}>
 <button type="button" className={section==='dashboard'?'active':''} aria-current={section==='dashboard'?'page':undefined} onClick={()=>{close();onNavigate('dashboard');}}>{icon('grid')}<span>{tr('Tableau de bord')}</span></button>
 {groups.map(group=>{const expanded=open===group.id;const active=group.items.some(item=>item.id===section);return <div className="sa-nav-group" key={group.id}><button ref={el=>{triggers.current[group.id]=el;}} type="button" className={`sa-nav-group-trigger${active?' active':''}`} aria-expanded={expanded} aria-controls={'sa-submenu-'+group.id} onClick={()=>setOpen(expanded?null:group.id)}>{icon(group.icon)}<span>{tr(group.label)}</span>{group.id==='clinics'&&pending>0&&<b aria-label={`${pending} ${tr('demandes à valider')}`}>{pending}</b>}<i className="sa-nav-chevron" aria-hidden="true">{expanded?'⌃':'⌄'}</i></button><div id={'sa-submenu-'+group.id} className="sa-nav-submenu" hidden={!expanded}><header><strong>{tr(group.label)}</strong><button type="button" aria-label={tr('Fermer le sous-menu')} onClick={()=>close(true)}>×</button></header>{group.items.map(item=><button type="button" key={item.id} className={section===item.id?'active':''} aria-current={section===item.id?'page':undefined} onClick={()=>{close();onNavigate(item.id);}}><span>{tr(item.label)}</span>{item.id==='validations'&&pending>0&&<b>{pending}</b>}</button>)}</div></div>;})}
 </nav>;
}
