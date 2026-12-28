export type AnalyticsEvent={date:string;productId:number;sourceId:number|null;targetId:number|null;kind:string;quantity:number;revenue:number;marginRevenue:number;cost:number;pricedQuantity:number;marginQuantity:number};
export type AnalyticsStock={locationId:number;locationName:string;kind:string;active:boolean;productId:number;name:string;packaging:string|null;stock:number;expiresOn:string|null;receiptExpiry?:string|null;firstDate:string|null};
export type Forecast={days:number;quantity:number|null;low:number|null;high:number|null;confidence:'insufficient'|'low'|'medium'|'high'};
export type AnalyticsRow=AnalyticsStock&{observedDays:number;delivered:number;transferred:number;received:number;losses:number;revenue:number;grossMargin:number;pricedQuantity:number;marginQuantity:number;dailyRate:number|null;trend:number|null;model:string;backtestWape:number|null;coverDays:number|null;stockoutDate:string|null;orderDate:string|null;orderQuantity:number|null;forecasts:Forecast[];deliveryForecasts:Forecast[];alerts:{kind:string;text:string}[]};
export type AnalyticsResult={asOf:string;from:string;generatedAt:string;days:number;leadDays:number;safetyDays:number;reviewDays:number;rows:AnalyticsRow[];series:{date:string;delivered:number;received:number;transferred:number;losses:number;revenue:number}[];unallocatedDeliveries:number;unallocatedMovements:number};
const DAY=86400000;
export const addAnalyticsDays=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*DAY).toISOString().slice(0,10);
const elapsed=(a:string,b:string)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/DAY);
const sum=(v:number[])=>v.reduce((s,n)=>s+n,0),avg=(v:number[])=>v.length?sum(v)/v.length:0;
const round=(v:number)=>Math.round(v*1000)/1000;
const candidates=[7,28,56,90] as const;
// Rolling-origin tests only use values preceding each validation week.
export function forecastConsumption(values:number[],horizons=[7,30,90],stockout=false){
 const nonzero=values.filter(n=>n>0).length;
 if(values.length<14||nonzero===0)return{model:'Historique insuffisant',rate:null,wape:null,forecasts:horizons.map(days=>({days,quantity:null,low:null,high:null,confidence:'insufficient'} as Forecast))};
 const models=candidates.filter(w=>w<=values.length),errors=new Map<number,{absolute:number;actual:number;count:number}>();
 for(const w of models){let absolute=0,actual=0,count=0;for(let end=values.length-7;end>=Math.max(14,values.length-35);end-=7){const predicted=avg(values.slice(Math.max(0,end-w),end))*7,seen=sum(values.slice(end,end+7));absolute+=Math.abs(predicted-seen);actual+=seen;count++;}errors.set(w,{absolute,actual,count});}
 const best=[...models].sort((a,b)=>{const ea=errors.get(a)!,eb=errors.get(b)!;return (ea.count?ea.absolute/ea.count:Infinity)-(eb.count?eb.absolute/eb.count:Infinity)||b-a;})[0];
 const rate=avg(values.slice(-best)),e=errors.get(best)!,wape=e.actual>0?e.absolute/e.actual:null;
 const variance=avg(values.slice(-best).map(n=>(n-rate)**2));
 let confidence:Forecast['confidence']=values.length>=90&&nonzero>=30&&e.count>=4&&wape!==null&&wape<=.25?'high':values.length>=28&&nonzero>=7&&e.count>=2&&wape!==null&&wape<=.6?'medium':'low';
 if(stockout&&confidence==='high')confidence='medium';
 const forecasts=horizons.map(days=>{const quantity=rate*days;const spread=Math.max(1.64*Math.sqrt(Math.max(1,quantity)),1.64*Math.sqrt(variance*days),e.count?e.absolute/e.count*days/7:quantity*.75);return{days,quantity:round(quantity),low:round(Math.max(0,quantity-spread)),high:round(quantity+spread),confidence:days>values.length?'low':confidence} as Forecast;});
 return{rate,model:`Moyenne mobile ${best} jours`,wape:wape===null?null:round(wape),forecasts};
}
export function analyzeMedicineStock(input:{asOf:string;days:number;leadDays:number;safetyDays:number;reviewDays:number;stocks:AnalyticsStock[];events:AnalyticsEvent[]}):Omit<AnalyticsResult,'generatedAt'|'unallocatedDeliveries'|'unallocatedMovements'>{
 const {asOf,days,leadDays,safetyDays,reviewDays}=input,from=addAnalyticsDays(asOf,-days);
 const series=Array.from({length:days+1},(_,i)=>({date:addAnalyticsDays(from,i),delivered:0,received:0,transferred:0,losses:0,revenue:0}));
 const byKey=new Map<string,AnalyticsEvent[]>();
 for(const e of input.events){if(e.date<from||e.date>asOf)continue;for(const location of new Set([e.sourceId,e.targetId].filter(v=>v!==null))){const key=`${location}:${e.productId}`;if(!byKey.has(key))byKey.set(key,[]);byKey.get(key)!.push(e);}const day=series[elapsed(from,e.date)];if(!day)continue;if(['delivered','substituted'].includes(e.kind)){day.delivered+=e.quantity;day.revenue+=e.revenue;}else if(e.kind==='receipt')day.received+=e.quantity;else if(e.kind==='transfer')day.transferred+=e.quantity;else if(e.kind.startsWith('writeoff_'))day.losses+=e.quantity;}
 const rows=input.stocks.map(stock=>{
 const events=byKey.get(`${stock.locationId}:${stock.productId}`)??[],start=stock.firstDate&&stock.firstDate>from?stock.firstDate:from;
 const observedDays=stock.firstDate?Math.max(0,Math.min(days,elapsed(start,asOf))):0;
 const delivery=Array(observedDays).fill(0) as number[],outgoing=Array(observedDays).fill(0) as number[];
 let delivered=0,transferred=0,received=0,losses=0,revenue=0,grossMargin=0,pricedQuantity=0,marginQuantity=0;
 for(const e of events){const index=elapsed(start,e.date),isSource=e.sourceId===stock.locationId;
 if(isSource&&['delivered','substituted'].includes(e.kind)){delivered+=e.quantity;revenue+=e.revenue;grossMargin+=e.marginRevenue-e.cost;
 pricedQuantity+=e.pricedQuantity;marginQuantity+=e.marginQuantity;if(index>=0&&index<observedDays){delivery[index]+=e.quantity;outgoing[index]+=e.quantity;}}
 else if(isSource&&e.kind==='transfer'){transferred+=e.quantity;if(index>=0&&index<observedDays)outgoing[index]+=e.quantity;}
 else if(e.targetId===stock.locationId&&e.kind==='receipt')received+=e.quantity;
 else if(isSource&&e.kind.startsWith('writeoff_'))losses+=e.quantity;
 }
 const model=forecastConsumption(outgoing,[7,30,90],stock.stock<=0),deliveryModel=forecastConsumption(delivery,[7,30,90],stock.stock<=0),rate=model.rate;
 const coverDays=rate!==null&&rate>0?round(Math.max(0,stock.stock)/rate):null;
 const orderDate=coverDays===null||coverDays>36500?null:addAnalyticsDays(asOf,Math.max(0,Math.floor(coverDays-leadDays-safetyDays)));
 const orderQuantity=rate!==null&&stock.active?Math.ceil(Math.max(0,rate*(leadDays+safetyDays+reviewDays)-stock.stock)*1000)/1000:null;
 const recent=outgoing.slice(-14),prior=outgoing.slice(-28,-14),trend=recent.length===14&&prior.length===14&&avg(prior)>0?round((avg(recent)/avg(prior)-1)*100):null;
 const alerts:AnalyticsRow['alerts']=[];
 if(stock.stock<0)alerts.push({kind:'integrity',text:'Stock négatif : vérifier les mouvements avant de décider.'});
 if(stock.stock<=0&&stock.active)alerts.push({kind:'stockout',text:rate!==null&&rate>0?'Rupture actuelle : réapprovisionner ou transférer depuis un emplacement disponible.':'Stock nul : vérifier le besoin ; la demande ne peut pas encore être prévue.'});
 else if(coverDays!==null&&coverDays<=leadDays+safetyDays)alerts.push({kind:'stockout',text:`Couverture estimée ${round(coverDays)} j : lancer le réapprovisionnement.`});
 if(rate!==null&&rate>0&&stock.stock>rate*(90+safetyDays))alerts.push({kind:'overstock',text:'Stock supérieur à 90 jours de sorties prévues et au stock de sécurité : réduire les prochains achats.'});
 if(observedDays>=30&&stock.stock>0&&sum(outgoing.slice(-30))===0)alerts.push({kind:'slow',text:'Aucune sortie observée sur les 30 derniers jours complets : vérifier le besoin avant de commander.'});
 if(stock.stock>0&&stock.expiresOn&&stock.expiresOn<=addAnalyticsDays(asOf,90))alerts.push({kind:'expiry',text:stock.expiresOn<asOf?'Date de péremption du catalogue dépassée : contrôler les lots et isoler les produits concernés.':'Péremption du catalogue sous 90 jours : contrôler les lots et prioriser les sorties autorisées.'});
 if(stock.stock>0&&stock.receiptExpiry&&(!stock.expiresOn||stock.receiptExpiry<stock.expiresOn))alerts.push({kind:'expiry',text:`Réception avec péremption ${stock.receiptExpiry} : vérifier les lots ; leur quantité restante n’est pas connue.`});
 if(model.rate===null)alerts.push({kind:'data',text:'Pas assez d’historique de sorties pour calculer une quantité de commande fiable.'});
 if(!stock.active)alerts.push({kind:'inactive',text:'Emplacement ou médicament archivé : aucune commande recommandée.'});
 return{...stock,observedDays,delivered,transferred,received,losses,revenue:round(revenue),grossMargin:round(grossMargin),pricedQuantity,marginQuantity,dailyRate:rate===null?null:round(rate),trend,model:model.model,backtestWape:model.wape,coverDays,stockoutDate:coverDays===null||coverDays>36500?null:addAnalyticsDays(asOf,Math.min(36500,Math.floor(coverDays))),orderDate:stock.active?orderDate:null,orderQuantity,forecasts:model.forecasts,deliveryForecasts:deliveryModel.forecasts,alerts};
 });
 return{asOf,from,days,leadDays,safetyDays,reviewDays,rows,series};
}
