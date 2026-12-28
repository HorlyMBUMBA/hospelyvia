import { useEffect,useId,useRef,useState,type RefObject } from 'react';
import { searchMedicines,resolveMedicineScan,medicineNameMatches,medicineDisplayName } from '../shared/medicine-search';
import type { MedicineStockProduct } from '../shared/medicine-stock';
import { translate,type Language } from './i18n';

type Detector={detect:(source:HTMLVideoElement)=>Promise<{rawValue:string}[]>};
type DetectorConstructor={new(options:{formats:string[]}):Detector;getSupportedFormats?:()=>Promise<string[]>};

export function MedicineProductPicker({products,query,selectedId,onQueryChange,onSelect,language,inputRef,disabled=false}:{products:MedicineStockProduct[];query:string;selectedId:string;onQueryChange:(value:string)=>void;onSelect:(product:MedicineStockProduct)=>void;language:Language;inputRef:RefObject<HTMLInputElement|null>;disabled?:boolean}){
 const tr=(v:string)=>translate(language,v),listId=useId(),helpId=useId();
 const [open,setOpen]=useState(false),[active,setActive]=useState(0),[navigated,setNavigated]=useState(false),[message,setMessage]=useState(''),[scanning,setScanning]=useState(false);
 const root=useRef<HTMLDivElement>(null),video=useRef<HTMLVideoElement>(null),scanButton=useRef<HTMLButtonElement>(null),stream=useRef<MediaStream|null>(null),cameraDialog=useRef<HTMLDialogElement>(null),generation=useRef(0);
 const scannedMatches=resolveMedicineScan(products,query),matches=scannedMatches.length>1?scannedMatches:searchMedicines(products,query);
 function choose(product:MedicineStockProduct){setOpen(false);setMessage('');onSelect(product);}
 function scanned(raw:string){const exact=resolveMedicineScan(products,raw);if(exact.length===1){choose(exact[0]);return true;}onQueryChange(raw);setOpen(true);setActive(0);setNavigated(false);setMessage(tr(exact.length>1?'Ce code correspond à plusieurs médicaments. Sélectionnez le produit exact dans la liste.':'Aucun médicament actif ne correspond à ce code. Recherchez-le par son nom.'));return false;}
 function stopCamera(){generation.current++;stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;if(video.current)video.current.srcObject=null;setScanning(false);}
 useEffect(()=>{if(!scanning)return;let live=true,frame:number|undefined,ownedStream:MediaStream|null=null;const current=++generation.current;const dialog=cameraDialog.current;dialog?.showModal();
  void(async()=>{try{
   const Constructor=(window as unknown as {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
   if(!window.isSecureContext){setMessage(tr('La caméra nécessite HTTPS ou localhost. Vous pouvez aussi utiliser une douchette dans le champ médicament.'));setScanning(false);return;}
   if(!navigator.mediaDevices?.getUserMedia){setMessage(tr('La lecture caméra n’est pas disponible dans ce navigateur. Utilisez une douchette USB/Bluetooth dans ce champ, ou saisissez le code.'));setScanning(false);return;}
   const decodeQR=(await import('jsqr')).default;let detector:Detector|null=null;
   if(Constructor){try{const formats=Constructor.getSupportedFormats?await Constructor.getSupportedFormats():['qr_code'];if(formats.includes('qr_code'))detector=new Constructor({formats:['qr_code',...['ean_13','ean_8','code_128','data_matrix'].filter(f=>formats.includes(f))]});}catch{/* The local QR decoder also works without the native detector. */}}
   if(!live||generation.current!==current)return;
   const camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(!live||generation.current!==current){camera.getTracks().forEach(t=>t.stop());return;}stream.current=camera;ownedStream=camera;
   const player=video.current;if(!player){stopCamera();return;}player.srcObject=camera;await player.play();
   const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
   let previous=0;
   const tick=async(time:number)=>{if(!live||generation.current!==current)return;if(time-previous<180||player.readyState<2){frame=requestAnimationFrame(tick);return;}previous=time;
    try{let raw:string|undefined;if(detector){try{raw=(await detector.detect(player))[0]?.rawValue;}catch{detector=null;}}if(!detector&&context){const scale=Math.min(1,960/player.videoWidth);canvas.width=Math.round(player.videoWidth*scale);canvas.height=Math.round(player.videoHeight*scale);context.drawImage(player,0,0,canvas.width,canvas.height);const pixels=context.getImageData(0,0,canvas.width,canvas.height);raw=decodeQR(pixels.data,canvas.width,canvas.height)?.data;}if(!live||generation.current!==current)return;if(raw){stopCamera();dialog?.close();const resolved=scanned(raw);if(!resolved)inputRef.current?.focus();return;}}catch{/* Keep scanning until the user closes the camera. */}
    if(live&&generation.current===current)frame=requestAnimationFrame(tick);
   };frame=requestAnimationFrame(tick);
  }catch{if(live){setMessage(tr('Impossible d’ouvrir la caméra. Autorisez son accès dans le navigateur, ou utilisez une douchette USB/Bluetooth dans le champ médicament.'));stopCamera();}}
  })();
  return()=>{live=false;dialog?.close();if(frame!==undefined)cancelAnimationFrame(frame);ownedStream?.getTracks().forEach(t=>t.stop());stream.current=null;};
  // The open camera resolves against the catalog and callbacks captured at startup.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[scanning]);
 return <div ref={root} className="medicine-product-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOpen(false);}}>
  <label htmlFor={listId+'-input'}>{tr('Médicament — recherche ou scan')}</label>
  <div className="medicine-picker-control"><input ref={inputRef} id={listId+'-input'} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={open&&matches[active]?`${listId}-${matches[active].id}`:undefined} aria-describedby={helpId} aria-invalid={Boolean(query&&!selectedId)} required autoComplete="off" placeholder={tr('Nom, code-barres ou QR code…')} disabled={disabled} value={query} onFocus={()=>{if(!selectedId)setOpen(true);}} onChange={e=>{onQueryChange(e.target.value);setActive(0);setNavigated(false);setOpen(true);setMessage('');}} onKeyDown={e=>{
   if(e.nativeEvent.isComposing)return;
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(i=>matches.length?(!navigated?(e.key==='ArrowDown'?0:matches.length-1):(i+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length):0);setNavigated(true);}
   else if(e.key==='Escape'){setOpen(false);}
   else if(e.key==='Enter'){e.preventDefault();if(selectedId){const p=products.find(p=>String(p.id)===selectedId&&p.active);if(p)choose(p);return;}const exact=resolveMedicineScan(products,query);if(exact.length===1){choose(exact[0]);return;}if(exact.length>1&&!navigated){setMessage(tr('Plusieurs médicaments utilisent ce code. Sélectionnez le produit exact.'));setOpen(true);return;}if(!navigated&&(!medicineNameMatches(matches[active],query)||/^[0-9]+$/.test(query.trim())||/^(?:https?:|\{|MEDICAMENT:|MEDICINE:|PRODUCT:)/i.test(query.trim()))){setMessage(tr('Code inconnu. Choisissez explicitement un médicament dans les suggestions.'));setOpen(true);return;}if(open&&matches[active])choose(matches[active]);else{setOpen(true);setMessage(tr('Sélectionnez un médicament dans les suggestions.'));}}
   else if(e.key==='Tab'&&!e.shiftKey&&!selectedId){const exact=resolveMedicineScan(products,query);if(exact.length===1){e.preventDefault();choose(exact[0]);}}
  }}/><button ref={scanButton} type="button" className="medicine-scan-button" title={tr('Scanner un QR code avec la caméra')} aria-label={tr(scanning?'Fermer la caméra':'Scanner un QR code avec la caméra')} disabled={disabled} onClick={()=>{if(scanning)stopCamera();else{setOpen(false);setMessage('');setScanning(true);}}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4M3 12h18"/><path d="M7 7h3v3H7zm7 0h3v3h-3zM7 15h3v3H7zm7 0h3v3h-3z"/></svg></button></div>
  <small id={helpId} className="medicine-picker-help">{tr('Nom ou scan douchette, puis Entrée.')} {selectedId&&<span className="medicine-picker-selected">✓ {tr('Sélectionné')}</span>}</small>
  {message&&<small className="medicine-picker-message" role="status">{message}</small>}
  {open&&<ul id={listId} className="medicine-picker-options" role="listbox" aria-label={tr('Médicaments proposés')}>{matches.length?matches.map((p,index)=><li key={p.id} id={`${listId}-${p.id}`} role="option" aria-selected={index===active} className={index===active?'active':''} tabIndex={-1} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(p)} onMouseMove={()=>setActive(index)}><strong>{medicineDisplayName(p)}</strong><small>#{p.id}{p.barcode!=='0'?` · ${p.barcode}`:''}</small></li>):<li role="presentation" className="medicine-picker-empty">{tr('Aucun médicament trouvé.')}</li>}</ul>}
  {scanning&&<dialog ref={cameraDialog} className="medicine-camera" aria-label={tr('Lecture du QR code')} onCancel={e=>{e.preventDefault();stopCamera();scanButton.current?.focus();}}><video ref={video} muted playsInline aria-label={tr('Aperçu caméra du lecteur QR')}/><p>{tr('Placez le QR code dans le cadre. La lecture reste sur cet appareil.')}</p><button type="button" className="secondary-button" onClick={()=>{stopCamera();scanButton.current?.focus();}}>{tr('Fermer la caméra')}</button></dialog>}
 </div>;
}
