// Favorites are independent of recommendations and stored per signed-in account.
// Never persist unauthorized tool metadata; only store stable route identifiers.
export const favoriteAccountKey=user=>String(user?.id||user?.email||'').trim();
const currentKey=account=>'pf-workspace-favorites:v1:'+account;
const legacyKey=account=>'pf-workspace-pins:'+account;
export const normalizeFavoritePages=pages=>Array.isArray(pages)?[...new Set(pages.filter(page=>typeof page==='string'&&page.trim()).map(page=>page.trim()))]:[];
export function readFavoritePages(storage,account){
 if(!storage||!account)return [];
 try{
  const saved=storage.getItem(currentKey(account));
  if(saved!==null){
   try{return normalizeFavoritePages(JSON.parse(saved));}catch{return [];}
  }
  // Older pins were appended in oldest-first order. Preserve existing stars,
  // but put the most recently chosen tool first in the new Favorites section.
  const old=storage.getItem(legacyKey(account));
  return old===null?[]:normalizeFavoritePages(JSON.parse(old)).reverse();
 }catch{return [];}
}
export function writeFavoritePages(storage,account,pages){
 if(!storage||!account)return false;
 try{storage.setItem(currentKey(account),JSON.stringify(normalizeFavoritePages(pages)));return true;}catch{return false;}
}
export function toggleFavoritePage(pages,page){
 const current=normalizeFavoritePages(pages);
 if(typeof page!=='string'||!page.trim())return current;
 const key=page.trim();
 return current.includes(key)?current.filter(p=>p!==key):[key,...current];
}
export function favoriteTools(pages,authorizedTools=[]){
 const byPage=new Map(authorizedTools.map(tool=>[tool.page,tool]));
 return normalizeFavoritePages(pages).map(page=>byPage.get(page)).filter(Boolean);
}

// Recover older keys associated with this authenticated account only. An
// explicit current-account empty list is a valid user removal, not a legacy miss.
export function readAccountFavoritePages(storage,user){
 const account=favoriteAccountKey(user);
 if(!storage||!account)return [];
 try{
  if(storage.getItem(currentKey(account))!==null||storage.getItem(legacyKey(account))!==null)return readFavoritePages(storage,account);
  const aliases=[user?.email,user?.auth_email,user?.work_email,user?.pathfinder_email,user?.microsoft_email,...(Array.isArray(user?.email_aliases)?user.email_aliases:[])].filter(Boolean).map(x=>String(x).trim());
  for(const alias of [...new Set(aliases.flatMap(value=>[value,value.toLowerCase()]))]){
   if(alias===account)continue;
   const pages=readFavoritePages(storage,alias);
   if(pages.length)return pages;
  }
 }catch{}
 return [];
}
const pendingKey=account=>'pf-workspace-favorites-pending:v2:'+account;
const syncedKey=account=>'pf-workspace-favorites-synced:v2:'+account;
export const validFavoritePage=page=>typeof page==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(page);
export function readFavoritePending(storage,account){
 try{
  const value=JSON.parse(storage?.getItem(pendingKey(account))||'{}');
  return Object.fromEntries(Object.entries(value||{}).filter(([page,entry])=>validFavoritePage(page)&&typeof entry?.selected==='boolean'&&typeof entry?.token==='string'&&Number.isFinite(Date.parse(entry.at))));
 }catch{return {}}
}
export function writeFavoritePending(storage,account,pending){
 try{if(!storage||!account)return false;storage.setItem(pendingKey(account),JSON.stringify(pending));return true}catch{return false}
}
export function isFavoriteSynced(storage,account){
 try{return storage?.getItem(syncedKey(account))==='1'}catch{return false}
}
export function markFavoriteSynced(storage,account){
 try{storage?.setItem(syncedKey(account),'1')}catch{}
}
export function favoriteRowsByPage(rows){
 const map=new Map();
 for(const row of Array.isArray(rows)?rows:[]){
  if(!validFavoritePage(row?.page)||typeof row.selected!=='boolean')continue;
  const old=map.get(row.page);
  const revision=entry=>Date.parse(entry.updated_date||entry.created_date||entry.position_at)||0;
  if(!old||revision(row)>revision(old)||(revision(row)===revision(old)&&String(row.id)>String(old.id)))map.set(row.page,row);
 }
 return map;
}
export function applyFavoritePending(pages,pending){
 let next=normalizeFavoritePages(pages);
 for(const [page,entry] of Object.entries(pending||{}).sort((a,b)=>Date.parse(a[1].at)-Date.parse(b[1].at))){
  next=next.filter(item=>item!==page);
  if(entry.selected)next.unshift(page);
 }
 return next;
}
export function cloudFavoritePages(rows,pending={}){
 const sorted=[...favoriteRowsByPage(rows).values()].filter(row=>row.selected).sort((a,b)=>(Date.parse(b.position_at)||0)-(Date.parse(a.position_at)||0)||String(a.page).localeCompare(String(b.page))).map(row=>row.page);
 return applyFavoritePending(sorted,pending);
}
// Import only pages with no server record, including unstar tombstones.
export function migrateFavoritePages(pages,rows,pending,now=Date.now()){
 const known=favoriteRowsByPage(rows);
 const next={...pending};
 const old=normalizeFavoritePages(pages);
 old.forEach((page,index)=>{
  if(validFavoritePage(page)&&!known.has(page)&&!Object.hasOwn(next,page))next[page]={selected:true,at:new Date(now-old.length*1000-index*1000).toISOString(),token:'migration:'+page};
 });
 return next;
}
