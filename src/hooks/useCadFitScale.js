import {useEffect,useState} from 'react';
import {effectiveCadScale} from '@/lib/cadDisplaySettings';
const read=()=>typeof window==='undefined'?{}:{dpr:window.devicePixelRatio,width:window.visualViewport?.width||window.innerWidth,height:window.visualViewport?.height||window.innerHeight};
export function useCadFitScale(id,userId){
 const [metrics,setMetrics]=useState(read);
 useEffect(()=>{const update=()=>setMetrics(read());update();window.addEventListener('resize',update);window.visualViewport?.addEventListener('resize',update);return()=>{window.removeEventListener('resize',update);window.visualViewport?.removeEventListener('resize',update);};},[]);
 return effectiveCadScale(id,userId,metrics);
}
