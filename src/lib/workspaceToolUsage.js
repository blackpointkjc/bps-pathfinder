// Personal recommendations, separate from manually pinned favorites. Only
// stable route identifiers and aggregate usage are retained, never record data.
import {favoriteAccountKey,validFavoritePage} from './workspaceFavorites.js';
const DAY=86400000;
const MAX_TOOLS=180;
export const usageStorageKey=account=>'pf-workspace-tool-usage:v1:'+account;
const deviceKey=account=>'pf-workspace-tool-device:v1:'+account;
const ignored=new Set(['Home','NotificationCenter','StudentPortal','VisitorPortal','OAuthConsent']);
const validPage=page=>validFavoritePage(page)&&!ignored.has(page);
export const usageStorage=()=>{try{return typeof localStorage==='undefined'?null:localStorage}catch{return null}};
export function normalizeToolUsage(value){
 if(typeof value==='string'){try{value=JSON.parse(value)}catch{return {}}}
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([page,v])=>validPage(page)&&Number.isFinite(v?.lastAt)&&v.lastAt>0&&Number.isFinite(v?.count)&&v.count>0)
  .map(([page,v])=>[page,{count:Math.min(100000,Math.max(1,Math.floor(v.count))),lastAt:v.lastAt}]).sort((a,b)=>b[1].lastAt-a[1].lastAt).slice(0,MAX_TOOLS));
}
export function readLocalToolUsage(storage,user){
 const account=favoriteAccountKey(user);
 if(!storage||!account)return {};
 try{
  const raw=storage.getItem(usageStorageKey(account));
  if(raw!==null)return normalizeToolUsage(raw);
  // The old unread-visit tracker already recorded actual tool visits, scoped by
  // signed-in email. Import these once as a recency seed (not invented counts).
  const legacy=JSON.parse(storage.getItem('bps-unread-counts:'+String(user?.email||user?.id||'').toLowerCase()+':visited')||'{}');
  const seeded=normalizeToolUsage(Object.fromEntries(Object.entries(legacy||{}).map(([page,lastAt])=>[page,{count:1,lastAt:Number(lastAt)}])));
  try{storage.setItem(usageStorageKey(account),JSON.stringify(seeded));}catch{}return seeded;
 }catch{return {}}
}
export function saveLocalToolUsage(storage,user,usage){
 const account=favoriteAccountKey(user);if(!storage||!account)return false;
 try{storage.setItem(usageStorageKey(account),JSON.stringify(normalizeToolUsage(usage)));return true}catch{return false}
}
export function recordToolVisit(storage,user,page,now=Date.now()){
 if(!validPage(page)||!favoriteAccountKey(user))return false;
 const usage=readLocalToolUsage(storage,user),previous=usage[page];
 // Route mounts and CAD sub-tabs can announce the same visit twice. Count a
 // meaningful visit no more than once per minute per tool.
 if(previous&&now-previous.lastAt<60000)return false;
 return saveLocalToolUsage(storage,user,{...usage,[page]:{count:(previous?.count||0)+1,lastAt:now}});
}
export function toolUsageDevice(storage,user){
 const account=favoriteAccountKey(user);if(!storage||!account)return '';
 try{let id=storage.getItem(deviceKey(account));if(!id){id=globalThis.crypto?.randomUUID?.()||'device-'+Date.now()+'-'+Math.random().toString(36).slice(2);storage.setItem(deviceKey(account),id);}return id;}catch{return ''}
}
// Each device owns its cumulative snapshot. Merge duplicate rows from the
// same device by maximum counts, then sum across distinct devices.
function mergeDeviceUsage(a,b){
 const result={...a};
 for(const [page,v] of Object.entries(b))result[page]={count:Math.max(result[page]?.count||0,v.count),lastAt:Math.max(result[page]?.lastAt||0,v.lastAt)};
 return normalizeToolUsage(result);
}
export function mergeAccountToolUsage(rows,account,device,local){
 const devices=new Map();
 for(const row of Array.isArray(rows)?rows:[]){
  if(row?.owner_user_id!==account||!row.device_id)continue;
  devices.set(row.device_id,mergeDeviceUsage(devices.get(row.device_id)||{},normalizeToolUsage(row.usage_json)));
 }
 if(device)devices.set(device,mergeDeviceUsage(devices.get(device)||{},normalizeToolUsage(local)));
 else devices.set('local',normalizeToolUsage(local));
 const total={};
 for(const values of devices.values())for(const [page,v] of Object.entries(values))total[page]={count:(total[page]?.count||0)+v.count,lastAt:Math.max(total[page]?.lastAt||0,v.lastAt)};
 return normalizeToolUsage(total);
}
export function frequentTools(usage,authorizedTools,pins=[],now=Date.now(),limit=6){
 const pinned=new Set(pins);
 return authorizedTools.filter(tool=>!pinned.has(tool.page)&&usage[tool.page]&&validPage(tool.page)).sort((a,b)=>{
  const score=page=>Math.log2(1+usage[page].count)*Math.exp(-Math.max(0,now-usage[page].lastAt)/(60*DAY));
  return score(b.page)-score(a.page)||usage[b.page].lastAt-usage[a.page].lastAt||a.page.localeCompare(b.page);
 }).slice(0,limit);
}
