import { useCallback,useEffect,useState } from 'react';
import { getDispensingLocations } from './authApi';
import type { MedicineStockProduct } from '../shared/medicine-stock';
import { translate,type Language } from './i18n';

export function MedicinePharmacyStocks({products,language}:{products:MedicineStockProduct[];language:Language}){
 const tr=(v:string)=>translate(language,v);
 const [data,setData]=useState<Awaited<ReturnType<typeof getDispensingLocations>>|null>(null),[location,setLocation]=useState(''),[query,setQuery]=useState(''),[error,setError]=useState(false);
 const refresh=useCallback(()=>{void getDispensingLocations().then(v=>{setData(v);setError(false);}).catch(()=>setError(true));},[]);
 useEffect(()=>{refresh();const t=window.setInterval(refresh,60000);return()=>window.clearInterval(t);},[refresh]);
 if(!data?.locations.length&&!error)return null;
 const locations=(data?.locations??[]).filter(l=>!location||String(l.id)===location);
 return <section className="medicine-card"><h3>{tr('Stock des emplacements de votre clinique')}</h3>{error&&<p role="alert">{tr('Impossible de charger les stocks des emplacements.')} <button onClick={refresh}>{tr('Réessayer')}</button></p>}<div className="medicine-filters"><label>{tr('Emplacement')}<select value={location} onChange={e=>setLocation(e.target.value)}><option value="">{tr('Tous')}</option>{data?.locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>{tr('Rechercher')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label></div><div className="medicine-table-scroll"><table><thead><tr><th>{tr('Médicament')}</th>{locations.map(l=><th key={l.id}>{l.name}</th>)}</tr></thead><tbody>{products.filter(p=>p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())&&data?.balances?.some(b=>Number(b.productId)===p.id&&Number(b.quantity)!==0)).map(p=><tr key={p.id}><td>{p.name}</td>{locations.map(l=><td key={l.id}>{Number(data?.balances?.find(b=>Number(b.locationId)===Number(l.id)&&Number(b.productId)===p.id)?.quantity??0).toLocaleString('fr-FR')}</td>)}</tr>)}</tbody></table></div></section>;
}
