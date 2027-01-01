import {useEffect,useSyncExternalStore} from 'react';
import {checkConnection,dismissNetworkWarning,monitorConnection,networkSnapshot,subscribeNetwork} from './network';
import './network-status.css';
export function NetworkStatus(){
 const state=useSyncExternalStore(subscribeNetwork,networkSnapshot,networkSnapshot);
 useEffect(monitorConnection,[]);
 return <>{state.busy>0&&!state.offline&&<div className="network-loading" role="status"><span className="network-spinner" aria-hidden="true"/><span>Chargement en cours…</span></div>}
 {state.offline&&<aside className="network-notice" role="status"><strong>Connexion indisponible</strong><span>Vos saisies restent à l’écran. Les chargements reprendront au rétablissement de la connexion.</span><button onClick={()=>void checkConnection()}>Vérifier la connexion</button></aside>}
 {state.uncertain&&!state.offline&&<aside className="network-notice network-warning" role="alert"><strong>Connexion rétablie — vérification nécessaire</strong><span>La réponse d’un enregistrement a été interrompue. Vérifiez sa présence avant de le refaire pour éviter un doublon.</span><button onClick={dismissNetworkWarning}>J’ai compris</button></aside>}</>;
}
