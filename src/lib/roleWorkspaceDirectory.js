// Each role owns its own pages. Shared personal tools are deliberate, never a
// reason to merge supervisor, admin, and officer workflows into one family.
import {allowedCenters,canAccessPage,pagesForWorkspaceCenter,primaryWorkspaceCenter} from './workspaceAccess.js';
import {CENTER_CONFIG,pageLabel} from './workspaceCatalog.js';
import {OPERATIONS_MODULES} from './operationsWorkspace.js';
import {DUPLICATE_ROUTES,duplicateRouteParams} from './duplicateRoutes.js';
import {PERSONNEL_VIEWS,PERSONNEL_LABELS,personnelAliasUrl} from './personnelCenter.js';
import registeredPages from './registeredPages.generated.js';
import {FileText} from 'lucide-react';
const registered=new Set(registeredPages);
const order=['admin','hr','supervisor','officer','training','accounting','support','standards','cad','dispatch','shared','client','student','visitor'];
const metadata=new Map(OPERATIONS_MODULES.flatMap(m=>m.tools.map(t=>[t.page,{...t,module:m}])));
const personal=['TimeClock','Schedule','OfficerProfile','OfficerAvailability','TimeRequests','OfficerPayrollDates'];
const shared=['OfficerInbox','OutlookMail','Announcements','SystemStatus'];
const adminOnly=new Set(['AdminLocationTracker','AdminAutoDispatchControls']);
const legacyHidden=new Set(['Home','OAuthConsent','RecordViewer','PersonnelCenter']);
const centerLabels={admin:'Administration',supervisor:'Supervisor tools',officer:'Officer tools',hr:'Human Resources',training:'Training',accounting:'Accounting',support:'Support',standards:'Professional Standards',cad:'CAD',dispatch:'Dispatch',client:'Client portal',student:'Student portal',visitor:'Visitor portal',shared:'Shared tools'};
const scopedPages={
 admin:{exclude:new Set(['OfficerRoster','DutySupervisorScheduling','AdminSupportStaffClock','ActiveTracker'])},
 supervisor:{include:personal,exclude:new Set([])},
 officer:{exclude:new Set([])},
 dispatch:{include:[],exclude:new Set([])},
 cad:{include:['CallHistory','CadResponseAnalytics'],exclude:new Set(['ActiveTracker'])},
};
const aliasLabels={
 AdminSupervisorReports:'Supervisor report approvals',AdminComplaints:'Complaint review',AdminCommendations:'Commendations',AdminConfidentialReports:'Confidential report review',AdminPerformanceReviews:'Performance review administration',
 AdminPortal:'Portal administration',AdminPropertyDutyRules:'Property duty rules',AdminQRCheckpoints:'QR checkpoint directory',OfficerRoster:'Supervisor officer roster',AdminOfficerRoster:'Admin roster records',
 AdminLocationTracker:'Officer location tracker & historical movement',SupervisorPerformanceReview:'Supervisor performance reviews',MyPerformanceAnalytics:'My performance',OfficerPerformanceReviews:'My reviews & acknowledgments',DutySupervisorScheduling:'Duty supervisor scheduling',AdminScheduling:'Admin scheduling & coverage',AdminSupervisorCodes:'Manage supervisor site-check codes',SupervisorDailyCode:'Supervisor site-check code',ShiftHandover:'My shift handover',SupervisorShiftHandover:'Supervisor shift handover',CallsForService:'Property calls for service',
};
const standardsViews={AdminSupervisorReports:'approvals',AdminComplaints:'complaints',AdminCommendations:'commendations',AdminConfidentialReports:'confidential',AdminPerformanceReviews:'reviews'};
const sharedLabel={OfficerInbox:'Teams inbox',OutlookMail:'Outlook mail',Announcements:'Read announcements',SystemStatus:'System health'};
const canonicalAlias=(page)=>DUPLICATE_ROUTES[page]&&Object.keys(DUPLICATE_ROUTES[page][1]).length===0?DUPLICATE_ROUTES[page][0]:null;
function destination(page,user){
 if(standardsViews[page]&&canAccessPage(user,'ProfessionalStandards'))return {targetPage:'ProfessionalStandards',query:'section='+standardsViews[page]};
 if(PERSONNEL_VIEWS[page]){
  const url=personnelAliasUrl(page);
  return {targetPage:'PersonnelCenter',query:url.split('?')[1]};
 }
 const entry=DUPLICATE_ROUTES[page];
 if(entry&&canAccessPage(user,entry[0]))return {targetPage:entry[0],query:duplicateRouteParams(page)};
 return {targetPage:page,query:''};
}
function groupsFor(user,role){
 const cfg=CENTER_CONFIG[role]||{groups:[],icon:FileText};
 const pages=new Set([...pagesForWorkspaceCenter(role),...(scopedPages[role]?.include||[])]);
 // The only special route grants are explicitly placed with their owning workspaces.
 if(role==='hr')pages.add('ManageTimeEntries');
 if(role==='admin'&&canAccessPage(user,'Personnel'))pages.add('Personnel');
 if(role==='shared'){for(const p of shared)pages.add(p);if(!allowedCenters(user).includes('supervisor')&&canAccessPage(user,'ActiveTracker'))pages.add('ActiveTracker');if(!allowedCenters(user).includes('officer')&&canAccessPage(user,'PostOrders'))pages.add('PostOrders');}
 const eligible=[...pages].filter(page=>registered.has(page)&&canAccessPage(user,page)&&!legacyHidden.has(page)&&!scopedPages[role]?.exclude?.has(page)&&(!adminOnly.has(page)||role==='admin'));
 const eligibleSet=new Set(eligible);
 const groupMap=new Map();
 const destinations=new Map();
 for(const page of eligible){
  const canonical=canonicalAlias(page);
  if(canonical&&eligibleSet.has(canonical))continue; // true duplicate, not a distinct view
  const existing=cfg.groups.find(g=>g.items.some(([,p])=>p===page));
  const catalogItem=existing?.items.find(([,p])=>p===page);
  const m=metadata.get(page);
  const isShared=shared.includes(page);
  const groupTitle=isShared?'Communications & system':existing?.label||m?.module?.title||'Additional tools';
  const key=groupTitle.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  const label=aliasLabels[page]||sharedLabel[page]||catalogItem?.[0]||m?.label||pageLabel(page);
  const dest=destination(page,user);
  if(!canAccessPage(user,dest.targetPage)||!registered.has(dest.targetPage))continue;
  const aliases=eligible.filter(p=>canonicalAlias(p)===page);
  const tool={page,label,icon:catalogItem?.[2]||m?.icon||cfg.icon,detail:m?.detail||'',...dest,memberPages:[page,...aliases],role,searchTerms:[PERSONNEL_LABELS[page],...aliases.map(p=>DUPLICATE_ROUTES[p][2])].filter(Boolean).join(' ')};
  const params=new URLSearchParams(dest.query);params.sort();
  const signature=dest.targetPage+"?"+params.toString();
  const prior=destinations.get(signature);
  if(prior){prior.memberPages=[...new Set([...prior.memberPages,...tool.memberPages])];prior.searchTerms=[prior.searchTerms,tool.label,tool.searchTerms].filter(Boolean).join(" ");continue;}
  destinations.set(signature,tool);
  if(!groupMap.has(key))groupMap.set(key,{id:role+'-'+key,title:groupTitle,role,icon:catalogItem?.[2]||m?.module?.icon||cfg.icon,tools:[]});
  groupMap.get(key).tools.push(tool);
 }
 // Catalog title groups stay in their declared order; uncataloged pages
 // remain visible under named functional groups instead of disappearing.
 return [...groupMap.values()];
}
export function roleWorkspaceDirectories(user){
 const centers=allowedCenters(user);
 return order.filter(role=>centers.includes(role)||(role==='shared'&&centers.some(c=>!['client','student','visitor'].includes(c)))).map(role=>({id:role,label:centerLabels[role]||role,modules:groupsFor(user,role)})).filter(area=>area.modules.some(m=>m.tools.length));
}
export function roleDirectoryForPage(user,page,requested){
 const dirs=roleWorkspaceDirectories(user);
 const matches=dirs.filter(area=>area.modules.some(m=>m.tools.some(t=>t.memberPages.includes(page)||t.targetPage===page)));
 return matches.find(a=>a.id===requested)?.id||matches[0]?.id||dirs[0]?.id||'';
}

// One home directory follows the highest authorized role. Actual center landing
// pages are separate direct links, never tabs or duplicate tool rows.
const centerPages={AdminCenter:'Admin Center',OfficerCenter:'Officer Center',SupervisorCenter:'Supervisor Center',HRCenter:'HR Center',TrainerCenter:'Training Center',AccountingCenter:'Accounting Center',ProfessionalStandards:'Professional Standards Center',ClientCenter:'Client Center',StudentPortal:'Student Portal',VisitorPortal:'Visitor Portal'};
export function unifiedWorkspace(user){
 const primary=primaryWorkspaceCenter(user);
 const dirs=roleWorkspaceDirectories(user);
 const ordered=[...dirs].sort((a,b)=>Number(b.id===primary)-Number(a.id===primary));
 const seen=new Set(),centers=[],modules=[];
 for(const area of ordered){
  for(const group of area.modules){
   const list=[];
   for(const tool of group.tools){
    // Destinations with different query views are independent functions.
    const query=new URLSearchParams(tool.query||'');query.sort();
    const signature=tool.targetPage+'?'+query.toString();
    if(seen.has(signature))continue;
    seen.add(signature);
    if(centerPages[tool.page]){
     centers.push({...tool,label:centerPages[tool.page]});
    }else if(['CADCenter','DispatchCenter'].includes(tool.page)){
     // The native operational launch buttons already link to these consoles.
     continue;
    }else{
     list.push(tool);
    }
   }
   if(list.length)modules.push({...group,title:area.id===primary||area.id==='shared'?group.title:area.label+' · '+group.title,tools:list});
  }
 }
 return {primary,modules,centers};
}
