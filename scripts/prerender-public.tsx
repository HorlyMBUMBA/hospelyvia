import {renderToString} from 'react-dom/server';
import {PublicHome} from '../src/App';
import {publicFeatures} from '../src/publicFeatures';
import {featurePath,featureSlug,metadata,structuredData,publicOrigin} from '../src/publicSeo';
export {publicFeatures,featurePath,featureSlug,metadata,structuredData,publicOrigin};
export function renderPublic(slug:string|null){
 const noop=()=>{};
 return renderToString(<PublicHome initialFeatureSlug={slug} language="fr" onLanguageChange={noop} onOpenAuth={noop} onOpenSuperAdmin={noop} onDemo={noop}/>);
}
