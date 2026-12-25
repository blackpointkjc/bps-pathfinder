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
