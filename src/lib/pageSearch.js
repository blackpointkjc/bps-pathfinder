import index from './pageSearchIndex.generated.js';
import {operationsModules} from './operationsWorkspace.js';
import {consolidatedOperationsModules,familyToolIndex,memberDestination} from './operationsToolFamilies.js';
import {workspaceSections} from './workspaceCatalog.js';
import {canAccessPage} from './workspaceAccess.js';
import {isOperationalWorkspacePage} from './departmentWorkspace.js';

export const searchWords=query=>String(query||'').toLowerCase().trim().split(/\s+/).filter(Boolean);
export const matchWords=(query,...values)=>searchWords(query).every(word=>values.filter(Boolean).join(' ').toLowerCase().includes(word));
export const pageCopy=page=>index[page]||'';
export const HISTORY_TRACKER_PAGE='AdminLocationTracker';
export const HISTORY_TRACKER_QUERY='view=history';
export const HISTORY_TRACKER_LABEL='Historical Movement';
export const HISTORY_TRACKER_TERMS='officer officers historical movement location history gps audit trail route map tracking pings start date end date select user historical tracking';

export function searchAuthorizedPages(user,query){
 const words=searchWords(query);
 if(!words.length)return [];
 const all=operationsModules(user);
 const included=new Set(all.flatMap(m=>m.tools.map(t=>t.page)));
 // Existing secondary workspace navigation may contain authorized pages not
 // included in the main function directory. Search those too, without changing
 // what is visible in the unfiltered Home directory.
 for(const section of workspaceSections(user)){
  const tools=section.links.filter(([,page])=>!included.has(page)&&canAccessPage(user,page)).map(([label,page,icon])=>{included.add(page);return {page,label,icon,detail:section.label};});
  if(tools.length)all.push({id:'search-'+section.key,title:section.label,icon:section.Icon,tools});
 }
 const families=familyToolIndex(consolidatedOperationsModules(user).flatMap(m=>m.tools));
 const groups=all.map(module=>{
  const tools=module.tools.flatMap(tool=>{
   if(!canAccessPage(user,tool.page))return [];
   const title=matchWords(query,tool.label,tool.page.replace(/([a-z])([A-Z])/g,'$1 $2'),tool.detail);
   const history=tool.page===HISTORY_TRACKER_PAGE&&matchWords(query,HISTORY_TRACKER_LABEL,HISTORY_TRACKER_TERMS);
   const copyText=!canAccessPage(user,HISTORY_TRACKER_PAGE)&&['AdminCenter','AdminDashboard'].includes(tool.page)?pageCopy(tool.page).replace(/officer location & historical movement/g,''):pageCopy(tool.page);
   const copy=matchWords(query,tool.label,tool.detail,copyText);
   if(!history&&!title&&!copy)return [];
   const family=families.get(tool.page);
   const dest=family?memberDestination(family,tool.page):tool;
   const targetPage=history?HISTORY_TRACKER_PAGE:dest.targetPage||tool.targetPage||tool.page;
   if(!canAccessPage(user,targetPage))return [];
   return [{...tool,targetPage,query:history?HISTORY_TRACKER_QUERY:dest.query||tool.query,
    label:history?HISTORY_TRACKER_LABEL:tool.label,
    matchedLabel:history?'Officer GPS history':title?undefined:'Matches page content',
    searchOnly:isOperationalWorkspacePage(tool.page)||!family,
    score:history?4:title?3:2}];
  }).sort((a,b)=>b.score-a.score||a.label.localeCompare(b.label));
  return {...module,tools};
 }).filter(m=>m.tools.length);
 return groups.sort((a,b)=>b.tools[0].score-a.tools[0].score);
}
