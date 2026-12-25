import {useEffect,useState} from 'react';
import {FIELD_VIEWPORT_QUERY} from '@/lib/mobileFieldLayout';
export function useMobileFieldLayout(){
 const [field,setField]=useState(()=>typeof window!=='undefined'&&window.matchMedia(FIELD_VIEWPORT_QUERY).matches);
 useEffect(()=>{
  const media=window.matchMedia(FIELD_VIEWPORT_QUERY);
  const update=()=>setField(media.matches);
  update();
  media.addEventListener('change',update);
  return()=>media.removeEventListener('change',update);
 },[]);
 return field;
}
