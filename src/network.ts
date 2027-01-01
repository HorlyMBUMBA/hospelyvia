type NetworkState={offline:boolean;busy:number;uncertain:boolean};
let state:NetworkState={offline:typeof navigator!=='undefined'&&!navigator.onLine,busy:0,uncertain:false};
const listeners=new Set<()=>void>();
const nativeFetch:typeof fetch=(...args)=>globalThis.fetch(...args);
function update(patch:Partial<NetworkState>){state={...state,...patch};listeners.forEach(fn=>fn());}
export const networkSnapshot=()=>state;
export function subscribeNetwork(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function dismissNetworkWarning(){update({uncertain:false});}
let probing:Promise<boolean>|null=null;
export function checkConnection():Promise<boolean>{
 if(probing)return probing;
 probing=(async()=>{try{const r=await nativeFetch('/api/health',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(5000)});const ok=r.ok;update({offline:!ok});return ok;}catch{update({offline:true});return false;}finally{probing=null;}})();return probing;
}
export function monitorConnection(){
 const offline=()=>update({offline:true});const online=()=>{void checkConnection();};
 window.addEventListener('offline',offline);window.addEventListener('online',online);
 if(!navigator.onLine)offline();
 const timer=setInterval(()=>{if(state.offline)void checkConnection();},5000);
 return()=>{clearInterval(timer);window.removeEventListener('offline',offline);window.removeEventListener('online',online);};
}
async function waitForConnection(signal?:AbortSignal|null){
 const deadline=Date.now()+120000;
 while(state.offline){
  signal?.throwIfAborted();if(Date.now()>deadline)throw new Error('network_wait_expired');
  await new Promise<void>((resolve,reject)=>{
   const done=()=>{clearTimeout(timer);unsubscribe();signal?.removeEventListener('abort',abort);resolve();};
   const abort=()=>{clearTimeout(timer);unsubscribe();reject(signal?.reason??new DOMException('Aborted','AbortError'));};
   const unsubscribe=subscribeNetwork(()=>{if(!state.offline)done();});const timer=setTimeout(done,1000);
   signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  });
  if(state.offline)await checkConnection();
 }
 signal?.throwIfAborted();
}
/** Resume reads safely. A write whose response was lost is never replayed. */
export async function resilientFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 const path=typeof input==='string'?input:input instanceof URL?input.pathname:input.url;
 if(!path.startsWith('/api/'))return nativeFetch(input,init);
 const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
 const signal=init?.signal??(input instanceof Request?input.signal:undefined);
 const read=method==='GET'||method==='HEAD';update({busy:state.busy+1});
 try{
  if(typeof navigator!=='undefined'&&!navigator.onLine)update({offline:true});
  for(let attempt=0;;attempt++){
   await waitForConnection(signal);signal?.throwIfAborted();
   try{return await nativeFetch(input,{...init,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});}
   catch(error){
    if(signal?.aborted)throw error;
    update({offline:true,uncertain:state.uncertain||!read});void checkConnection();
    if(!read||attempt>=2)throw error;
   }
  }
 }finally{update({busy:Math.max(0,state.busy-1)});}
}
