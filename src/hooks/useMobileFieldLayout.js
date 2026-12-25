import {useEffect,useState} from 'react';
import {FIELD_VIEWPORT_QUERY} from '@/lib/mobileFieldLayout';
export function useMobileFieldLayout(){
 const [field,setField]=useState(()=>typeof window!=='undefined'&&Boolean(window.matchMedia?.(FIELD_VIEWPORT_QUERY)?.matches));
 useEffect(()=>{
  if(typeof window==='undefined'||!window.matchMedia)return;
  const media=window.matchMedia(FIELD_VIEWPORT_QUERY);
  const update=()=>setField(media.matches);
  update();
  if(media.addEventListener){media.addEventListener('change',update);return()=>media.removeEventListener('change',update);}
  media.addListener?.(update);return()=>media.removeListener?.(update);
 },[]);
 return field;
}
