import {useEffect,useState} from 'react';
import {favoriteAccountKey} from './workspaceFavorites.js';
import {usageStorage,usageStorageKey,readLocalToolUsage,saveLocalToolUsage,toolUsageDevice,mergeAccountToolUsage,normalizeToolUsage} from './workspaceToolUsage.js';

const accountSnapshots=new Map();
// Recommendations appear immediately from local history. Only Home reconciles
// account usage; field page navigation never generates background API writes.
export function useWorkspaceToolUsage(user){
 const account=favoriteAccountKey(user);
 const [view,setView]=useState(()=>({account,usage:readLocalToolUsage(usageStorage(),user)}));
 useEffect(()=>{
  const storage=usageStorage();
  const device=toolUsageDevice(storage,user);
  let stopped=false,active=false,timer;
  const cached=accountSnapshots.get(account);let lastSync=cached?.at||0,rows=cached?.rows||[];
  const remember=()=>{if(!account)return;accountSnapshots.set(account,{at:lastSync,rows});if(accountSnapshots.size>8)accountSnapshots.delete(accountSnapshots.keys().next().value)};
  const local=()=>readLocalToolUsage(storage,user);
  const show=()=>{if(!stopped)setView({account,usage:mergeAccountToolUsage(rows,account,device,local())})};
  const schedule=(delay=3500)=>{clearTimeout(timer);if(!stopped)timer=setTimeout(sync,delay)};
  async function sync(){
   if(stopped||active||!user?.id||navigator.onLine===false||document.hidden)return;
   if(Date.now()-lastSync<30000){schedule(30000-(Date.now()-lastSync));return;}
   active=true;lastSync=Date.now();
   try{
    const {base44,getBase44RequestHealth}=await import('../api/base44Client.js');
    if(stopped)return;
    if(getBase44RequestHealth().rateLimitedUntil){schedule(45000);return;}
    const entity=base44.entities.WorkspaceToolUsage;
    const response=await entity.filter({owner_user_id:account},'-updated_date',200);
    if(stopped)return;
    if(!Array.isArray(response))throw Error('Usage history unavailable');
    rows=response;remember();show();
    if(!device)return;
    const existing=rows.filter(r=>r.owner_user_id===account&&r.device_id===device).sort((a,b)=>String(b.updated_date||'').localeCompare(String(a.updated_date||'')))[0];
    // Restore a same-device snapshot if it was written by another tab before
    // this one. Never include other devices' totals in this device's write.
    const own=mergeAccountToolUsage(rows.filter(r=>r.device_id===device),account,device,local());
    if(Object.keys(own).length===0)return;
    saveLocalToolUsage(storage,user,own);
    const serialized=JSON.stringify(normalizeToolUsage(own));
    if(existing&&JSON.stringify(normalizeToolUsage(existing.usage_json))===serialized){show();return;}
    const saved=existing?await entity.update(existing.id,{usage_json:serialized}):await entity.create({owner_user_id:account,device_id:device,usage_json:serialized});
    if(stopped)return;
    if(!saved?.id)throw Error('Usage save not confirmed');
    rows=[...rows.filter(r=>r.id!==saved.id),{...saved,owner_user_id:account,device_id:device,usage_json:serialized}];remember();show();
   }catch{if(!stopped)schedule(60000);}
   finally{active=false;}
  }
  show();schedule();
  const onStorage=event=>{if(event.key===null||event.key===usageStorageKey(account)){show();schedule()}};
  const onOnline=()=>schedule();
  const onVisible=()=>{if(!document.hidden)schedule()};
  window.addEventListener('storage',onStorage);window.addEventListener('online',onOnline);document.addEventListener('visibilitychange',onVisible);
  return()=>{stopped=true;clearTimeout(timer);window.removeEventListener('storage',onStorage);window.removeEventListener('online',onOnline);document.removeEventListener('visibilitychange',onVisible)};
 },[account,user?.id]);
 return view.account===account?view.usage:readLocalToolUsage(usageStorage(),user);
}
