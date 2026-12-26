// Department and operational workstations have separate navigation. This is
// presentation only: the existing workspaceAccess policy remains authoritative.
import {canAccessPage} from './workspaceAccess.js';
import {consolidatedOperationsModules,familyPages} from './operationsToolFamilies.js';
export const CAD_WORKSPACE_PAGES=['CADCenter','OfficerDispatchQueue','CommandDashboard','Navigation','UnitStatus','BOLOAlerts','CallHistory','CadResponseAnalytics','CallsForService','AdminLocationTracker','ActiveTracker','AdminAutoDispatchControls'];
export const DISPATCH_WORKSPACE_PAGES=['DispatchCenter','DispatcherShiftReports','BOLOAlerts'];
const operationalPages=new Set([...CAD_WORKSPACE_PAGES,...DISPATCH_WORKSPACE_PAGES]);
export const isOperationalWorkspacePage=page=>operationalPages.has(page);
export function departmentOperationsModules(user){
 return consolidatedOperationsModules(user).filter(m=>m.id!=='response').map(m=>({...m,tools:m.tools.flatMap(tool=>{
  // Mixed families (shift reports) must not retain hidden dispatch sections,
  // aliases, search terms, or old favorite targets.
  const memberPages=familyPages(tool).filter(p=>!isOperationalWorkspacePage(p));
  if(!memberPages.length)return [];
  if(memberPages.length===familyPages(tool).length)return [tool];
  const sections=(tool.sections||[]).filter(t=>!isOperationalWorkspacePage(t.page)&&!isOperationalWorkspacePage(t.targetPage));
  const primary=sections[0];
  if(!primary)return [];
  return [{...tool,...primary,label:sections.length>1?tool.label:primary.label,memberPages,sections,detail:sections.map(t=>t.label).join(' · '),searchTerms:sections.map(t=>t.label).join(' '),aliases:Object.fromEntries(Object.entries(tool.aliases||{}).filter(([p,target])=>memberPages.includes(p)&&memberPages.includes(target)))}];
 })})).filter(m=>m.tools.length);
}
const permitted=(user,pages)=>pages.filter(p=>canAccessPage(user,p));
export function operationalWorkspaceLaunches(user){
 // Full CAD is never granted by a launch button. Field officers enter their
 // assignment console; admin-only management grants open the management view.
 const cad=permitted(user,['CADCenter','OfficerDispatchQueue','AdminLocationTracker','ActiveTracker','AdminAutoDispatchControls','CallsForService'])[0];
 const dispatch=canAccessPage(user,'DispatchCenter')?'DispatchCenter':null;
 const cadUnread=permitted(user,CAD_WORKSPACE_PAGES).filter(p=>p!=='BOLOAlerts'||!dispatch||cad==='CADCenter');
 const dispatchUnread=permitted(user,DISPATCH_WORKSPACE_PAGES).filter(p=>p!=='BOLOAlerts'||cad!=='CADCenter');
 return {cad:cad||null,dispatch,cadUnread,dispatchUnread};
}
const cadAuxiliary=[
 ['CallsForService','Calls for service'],
 ['AdminLocationTracker','Location tracker'],
 ['ActiveTracker','Unit tracking'],
 ['AdminAutoDispatchControls','Auto-dispatch settings'],
];
export function cadAdditionalTools(user){
 return cadAuxiliary.filter(([p])=>canAccessPage(user,p)).map(([page,label])=>({page,label}));
}
// These are internal links only, never department Home shortcuts.
export function operationalRouteLinks(user,page,dispatchContext=false){
 const {cad,dispatch}=operationalWorkspaceLaunches(user);
 if(!isOperationalWorkspacePage(page)||page==='CADCenter'||page==='DispatchCenter')return [];
 if(page==='DispatcherShiftReports'||(page==='BOLOAlerts'&&(dispatchContext||!canAccessPage(user,'CADCenter'))&&dispatch)){
  return [{page:dispatch,label:'Dispatch Center'},{page:'BOLOAlerts',label:'BOLO / alerts'},{page:'DispatcherShiftReports',label:'Dispatch log'}].filter(t=>t.page&&canAccessPage(user,t.page));
 }
 if(!cad)return [];
 const links=[{page:cad,label:cad==='CADCenter'?'CAD Center':cad==='OfficerDispatchQueue'?'Assigned calls':'CAD management'},...cadAdditionalTools(user)];
 // The native CAD console already has its own operational tabs. This strip
 // gives standalone tools an in-workspace route back without a Home detour.
 return links.filter((t,i)=>links.findIndex(x=>x.page===t.page)===i);
}
