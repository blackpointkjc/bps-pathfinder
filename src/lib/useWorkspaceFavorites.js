import { useEffect, useRef, useState } from 'react';
import {favoriteAccountKey,readAccountFavoritePages,readFavoritePending,writeFavoritePending,writeFavoritePages,isFavoriteSynced,markFavoriteSynced,favoriteRowsByPage,cloudFavoritePages,applyFavoritePending,migrateFavoritePages,validFavoritePage} from './workspaceFavorites.js';
const storage=()=>{try{return typeof localStorage==='undefined'?null:localStorage}catch{return null}};
let nonce=0;
const initial=user=>{
 const account=favoriteAccountKey(user),local=storage();
 const pending=readFavoritePending(local,account);
 return {account,pages:applyFavoritePending(readAccountFavoritePages(local,user),pending),pending,rows:[],loading:false,stopped:false,verified:false,cacheOkay:true,lastAt:0};
};
const getRows=async(entity,account)=>{
 const result=await entity.filter({owner_user_id:account},'-updated_date',500);
 if(Array.isArray(result))return result;
 if(Array.isArray(result?.items))return result.items;
 throw Error('Favorites could not be verified');
};
export function useWorkspaceFavorites(user){
 const account=favoriteAccountKey(user);
 const [view,setView]=useState(()=>({...initial(user),status:'loading'}));
 const sessionRef=useRef(null);
 const [message,setMessage]=useState('');
 const statusRef=useRef('loading');
 const fallback=initial(user);
 const render=view.account===account?view:fallback;
 const show=(session,status)=>{
  if(session.stopped||sessionRef.current!==session)return;
  statusRef.current=status;
  setView({account:session.account,pages:session.pages.slice(),status});
 };
 const cache=session=>{
  const local=storage();
  const saved=writeFavoritePages(local,session.account,session.pages);
  const pendingSaved=writeFavoritePending(local,session.account,session.pending);
  session.cacheOkay=saved&&pendingSaved;
  return session.cacheOkay;
 };
 useEffect(()=>{
  const session=initial(user);
  sessionRef.current=session;
  setMessage('');
  show(session,user?.id?'loading':'local');
  let retryTimer;
  let lastStart=0;
  let requested=false;
  const schedule=()=>{
   clearTimeout(retryTimer);
   if(!session.stopped)retryTimer=setTimeout(()=>{void sync(true)},25000);
  };
  async function sync(force=false,writeOnly=false){
   if(session.stopped||!user?.id)return;
   if(session.loading){if(!writeOnly)requested=true;return}
   if(!force&&Date.now()-lastStart<15000)return;
   session.loading=true;lastStart=Date.now();
   clearTimeout(retryTimer);
   try{
    // Do not load a network SDK during the server-rendered/offline shell.
    const {base44}=await import('../api/base44Client.js');
    if(session.stopped)return;
    const entity=base44.entities.WorkspaceFavorite;
    // A star click after hydration writes immediately instead of waiting for
    // another throttled list read. Focus, reconnect and retries read the cloud.
    const rows=writeOnly&&session.verified?session.rows:await getRows(entity,session.account);
    if(session.stopped)return;
    session.verified=true;
    session.rows=rows;
    // Once a real account snapshot exists, stale browser pins are never used
    // to override server deselections. Unmigrated cache is imported once.
    if(!isFavoriteSynced(storage(),session.account)||(!rows.length&&session.pages.length)){
     session.pending=migrateFavoritePages(session.pages,rows,session.pending);
    }
    // Keep current in-flight interactions, including removals, over a read.
    session.pages=cloudFavoritePages(session.rows,session.pending);
    cache(session);
    show(session,Object.keys(session.pending).length?'saving':'saved');
    // Save only the changed tool, never overwrite the whole account list.
    // New clicks while a request is in flight keep their token and are saved next.
    for(;;){
     const entries=Object.entries(session.pending);
     if(!entries.length||session.stopped)break;
     const [page,change]=entries[0];
     const existing=favoriteRowsByPage(session.rows).get(page);
     const fields={selected:change.selected,position_at:change.at};
     const row=existing?await entity.update(existing.id,fields):await entity.create({owner_user_id:session.account,page,...fields});
     if(session.stopped)return;
     if(!row?.id)throw Error('Favorite write could not be confirmed');
     session.rows=[...session.rows.filter(item=>item.id!==row.id),{...row,page,selected:fields.selected,position_at:fields.position_at}];
     if(session.pending[page]?.token===change.token)delete session.pending[page];
     session.pages=cloudFavoritePages(session.rows,session.pending);
     cache(session);show(session,Object.keys(session.pending).length?'saving':'saved');
    }
    if(!session.stopped){markFavoriteSynced(storage(),session.account);show(session,'saved')}
   }catch{
    // A failed/limited/offline read is not an empty authoritative list.
    // Preserve pending changes and all existing local favorites for retry.
    if(!session.stopped){cache(session);show(session,session.cacheOkay?'retry':'retry-memory');schedule()}
   }finally{
    session.loading=false;
    if(requested&&!session.stopped){requested=false;if(!statusRef.current.startsWith('retry'))void sync(true)}
   }
  }
  session.sync=sync;
  const refresh=()=>{void sync(false)};
  const onOnline=()=>{void sync(true)};
  const onVisibility=()=>{if(document.visibilityState==='visible')refresh()};
  const onStorage=event=>{
   if(event.key==='pf-workspace-favorites-pending:v2:'+account){
    const changed=readFavoritePending(storage(),account);
    // Never erase local unsaved changes just because another tab cleared storage.
    session.pending={...changed,...session.pending};
    session.pages=applyFavoritePending(session.pages,session.pending);show(session,'saving');
    void sync(true);
   }else if(event.key===null||event.key==='pf-workspace-favorites:v1:'+account){refresh()}
  };
  window.addEventListener('focus',refresh);window.addEventListener('online',onOnline);
  window.addEventListener('storage',onStorage);document.addEventListener('visibilitychange',onVisibility);
  void sync(true);
  return()=>{session.stopped=true;clearTimeout(retryTimer);window.removeEventListener('focus',refresh);window.removeEventListener('online',onOnline);window.removeEventListener('storage',onStorage);document.removeEventListener('visibilitychange',onVisibility)};
 },[account,user?.id]);
 function toggle(page,label){
  if(!validFavoritePage(page)||!account)return;
  const session=sessionRef.current;
  if(!session||session.stopped||session.account!==account)return;
  const selected=!session.pages.includes(page);
  session.lastAt=Math.max(Date.now(),session.lastAt+1);
  const at=new Date(session.lastAt).toISOString();
  session.pending={...session.pending,[page]:{selected,at,token:at+':'+(++nonce)}};
  session.pages=applyFavoritePending(session.pages,session.pending);
  cache(session);
  show(session,'saving');
  setMessage(label+(selected?' added to Favorites.':' removed from Favorites.'));
  void session.sync?.(true,true);
 }
 return {pins:render.pages,status:render.status||'loading',message,toggle,retry:()=>sessionRef.current?.sync?.(true)};
}
