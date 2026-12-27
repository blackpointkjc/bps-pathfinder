import index from './pageSearchIndex.generated.js';
import {roleWorkspaceDirectories,isWorkspaceContainer} from './roleWorkspaceDirectory.js';
import {canAccessPage} from './workspaceAccess.js';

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
 const seen=new Set();
 // Search every authorized workspace, with each result labeled by its actual
 // role. Shared pages appear once, not under multiple unrelated categories.
 const all=roleWorkspaceDirectories(user).flatMap(area=>area.modules.map(module=>({...module,title:area.label+' · '+module.title,tools:module.tools.filter(t=>{if(isWorkspaceContainer(t.page)||seen.has(t.page))return false;seen.add(t.page);return true;})})));
 const groups=all.map(module=>{
  const tools=module.tools.flatMap(tool=>{
   if(!canAccessPage(user,tool.page))return [];
   const title=matchWords(query,tool.label,tool.page.replace(/([a-z])([A-Z])/g,'$1 $2'),tool.detail,tool.searchTerms);
   const history=tool.page===HISTORY_TRACKER_PAGE&&matchWords(query,HISTORY_TRACKER_LABEL,HISTORY_TRACKER_TERMS);
   const copyText=!canAccessPage(user,HISTORY_TRACKER_PAGE)&&['AdminCenter','AdminDashboard'].includes(tool.page)?pageCopy(tool.page).replace(/officer location & historical movement/g,''):pageCopy(tool.page);
   const copy=matchWords(query,tool.label,tool.detail,copyText,...(tool.memberPages||[]).filter(p=>p!==tool.page).map(pageCopy));
   if(!history&&!title&&!copy)return [];
   const targetPage=history?HISTORY_TRACKER_PAGE:tool.targetPage||tool.page;
   if(!canAccessPage(user,targetPage))return [];
   return [{...tool,targetPage,query:history?HISTORY_TRACKER_QUERY:tool.query,
    label:history?HISTORY_TRACKER_LABEL:tool.label,
    matchedLabel:history?'Officer GPS history':title?undefined:'Matches page content',
    searchOnly:false,
    score:history?4:title?3:2}];
  }).sort((a,b)=>b.score-a.score||a.label.localeCompare(b.label));
  return {...module,tools};
 }).filter(m=>m.tools.length);
 return groups.sort((a,b)=>b.tools[0].score-a.tools[0].score);
}
