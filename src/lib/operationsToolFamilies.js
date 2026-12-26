// One authorized launch point per function. Existing pages remain valid deep links.
// Entries are ordered by the preferred landing page; only granted pages are used.
import {operationsModules,searchOperations} from './operationsWorkspace.js';
import {PERSONNEL_PAGES,PERSONNEL_VIEWS,PERSONNEL_LABELS} from './personnelCenter.js';
import {DUPLICATE_ROUTES,duplicateRouteParams} from './duplicateRoutes.js';
import {canAccessPage} from './workspaceAccess.js';
const family=(id,label,pages,aliases={},native=false)=>({id,label,pages,aliases,native});
export const TOOL_FAMILIES=[
 family('cad','CAD command console',['CADCenter','CommandDashboard','Navigation','UnitStatus','BOLOAlerts','CallHistory','CadResponseAnalytics'],{},true),
 family('tracking','Unit tracking',['AdminLocationTracker','ActiveTracker']),
 family('site-checks','Supervisor site checks',['SupervisorDailyCode','AdminSupervisorCodes']),
 family('checkpoints','Site operations & patrol verification',['AdminQRCenter','AdminQRCheckpoints','AdminQRPrintManager','AdminQRReports','AdminPropertyDutyRules']),
 family('handover','Shift handover',['ShiftHandover','SupervisorShiftHandover']),
 family('trespass','Trespass notices',['VATrespassNotices','MDTrespassNotices']),
 family('complaints','Criminal complaints',['VACriminalComplaints','MDCriminalComplaints']),
 family('shift-reports','Shift & activity reports',['DailyActivityReports','ShiftReports','DispatcherShiftReports']),
 family('report-review','Report review',['AdminReports','AdminClientReports','AdminClientFeedback','PathfinderReports']),
 family('command','Command oversight',['SupervisorOverview','SupervisorFieldOversight','SupervisorCommandBoard','SupervisorTasks']),
 family('analytics','Department analytics',['AdminDashboard','AdminAnalytics']),
 family('schedule','Schedules & coverage',['Schedule','AdminScheduling','DutySupervisorScheduling','OpenShifts','OfficerAvailability','AdminPlannedShifts','AdminShiftBids','AdminAIScheduling']),
 family('attendance','Employee time & attendance',['ManageTimeEntries','AdminDutyAttendance','SupervisorDutyTimeline','AdminSupportStaffClock'],{HRCenter:'ManageTimeEntries'}),
 family('leave','Leave & time requests',['TimeRequests','AdminPTOApproval','SupervisorCallOuts','AdminPTOReview','AdminManualPTO','AdminPTOLossReport']),
 family('personnel','Personnel & organization',['PersonnelCenter',...PERSONNEL_PAGES,'AdminAbsenceCoverage'],Object.fromEntries(PERSONNEL_PAGES.map(page=>[page,'PersonnelCenter']))),
 family('performance','Performance & reviews',['OfficerPerformanceReviews','MyPerformanceAnalytics','SupervisorPerformanceReview']),
 family('accountability','Field accountability',['SupervisorInspections','SupervisorWriteUps','SupervisorUseOfForce','SupervisorComplaints']),
 family('training-management','Training management',['TrainerCenter','TrainerOverview','AdminTraining','ManageStudents','AdminTrainingCompliance','TrainingComplianceTracker','AdminCertificationAlerts','TrainingRecords','AdminDocuments','TrainingManageCompanyEmployees']),
 family('sites','Sites & property rules',['AdminLocations','AdminGeofenceAlerts']),
 family('fleet','Fleet & equipment',['AdminAssets','AdminEquipment','FleetVehicleAssignments']),
 family('messages','Messages',['OfficerInbox','OfficerChat','SupervisorChat','AdminMessages'],{TeamChat:'OfficerChat'}),
 family('announcements','Announcements',['Announcements','AdminAnnouncements']),
 family('payroll','Payroll & pay dates',['AccountingPayroll','AdminPayroll','PayrollDates','OfficerPayrollDates','AdminPayrollConfig'],{OfficerPayrollDates:'PayrollDates'}),
 family('expenses','Expenses',['ExpenseReports','AccountingExpenses','AdminExpenseApproval']),
 family('finance','Financial reporting',['AccountingOverview','AccountingProfit']),
 family('property-calls','Property calls & alerts',['ClientAlerts','ClientCallHistory']),
 family('property-reports','Property & patrol reports',['ClientReports','ClientQRReports']),
 family('service-requests','Service requests',['ClientSpecialRequests','AdminSpecialRequests']),

];
const tabLabels={
 OfficerInbox:'Teams inbox',OfficerChat:'Field channel',SupervisorChat:'Command channel',AdminMessages:'Message administration',
 Announcements:'Read announcements',AdminAnnouncements:'Publish & manage',
 VATrespassNotices:'Virginia',MDTrespassNotices:'Maryland',VACriminalComplaints:'Virginia',MDCriminalComplaints:'Maryland',
 TimeRequests:'My requests',AdminPTOApproval:'Approvals',AdminManualPTO:'Adjust balances',AdminPTOLossReport:'PTO history',
 ManageTimeEntries:'Employee time records',HRManageCompanyEmployees:'HR employee records',ManageCompanyEmployees:'Company directory',
 Schedule:'My schedule',OfficerAvailability:'My availability',AdminScheduling:'Manage schedule',AdminAIScheduling:'Scheduling assistant',
 PayrollDates:'Pay dates',OfficerPayrollDates:'My pay dates',AdminPayroll:'Payroll administration',AccountingPayroll:'Payroll processing',
 AdminQRCenter:'Site checkpoint workbench',AdminQRCheckpoints:'Checkpoint directory',AdminQRPrintManager:'Print labels',AdminQRReports:'Verification reports',
};
export function consolidatedOperationsModules(user){
 const raw=operationsModules(user);
 const all=new Map(raw.flatMap(m=>m.tools).map(t=>[t.page,t]));
 const claimed=new Map(), groups=new Map();
 for(const f of TOOL_FAMILIES){
  // Keep BOLO available as its own tool to dispatch-only staff. CAD already contains its own navigation.
  if(f.native&&!all.has('CADCenter'))continue;
  const aliases={...f.aliases,...Object.fromEntries(f.pages.flatMap(page=>DUPLICATE_ROUTES[page]&&all.has(DUPLICATE_ROUTES[page][0])?[[page,DUPLICATE_ROUTES[page][0]]]:[]))};
  const memberPages=[...new Set([...f.pages,...Object.keys(aliases)])].filter(p=>all.has(p));
  if(f.native&&canAccessPage(user,'CadResponseAnalytics'))memberPages.push('CadResponseAnalytics');
  const tabs=f.pages.filter(p=>all.has(p)&&!(aliases[p]&&all.has(aliases[p]))).map(p=>({...all.get(p),tabLabel:tabLabels[p]||all.get(p).label}));
  if(!tabs.length)continue;
  const primary=tabs[0];
  // Existing CAD page handles its own tabs; alternative legacy routes remain accessible.
  const entry={...primary,label:tabs.length>1||['messages','training-management','checkpoints'].includes(f.id)?f.label:primary.label,detail:f.id==='personnel'?primary.detail:tabs.map(t=>t.label).join(' · '),familyId:f.id,memberPages,searchTerms:memberPages.map(p=>[PERSONNEL_LABELS[p],all.get(p)?.label,DUPLICATE_ROUTES[p]?.[2]].filter(Boolean).join(' ')).join(' '),sections:tabs,native:f.native,aliases};
  groups.set(f.id,entry);
  for(const page of memberPages)claimed.set(page,f.id);
 }
 const emitted=new Set();
 return raw.map(m=>({...m,tools:m.tools.flatMap(t=>{
  const id=claimed.get(t.page);
  if(!id)return [{...t,memberPages:[t.page]}];
  // Place the family in the category of its preferred authorized landing, not the first alias.
  const entry=groups.get(id);
  if(entry.page!==t.page||emitted.has(id))return [];
  emitted.add(id);return [entry];
 })})).filter(m=>m.tools.length);
}
export const familyPages=tool=>tool.memberPages||[tool.page];
export function familyToolIndex(tools){
 return new Map(tools.flatMap(t=>familyPages(t).map(page=>[page,t])));
}
function memberDestination(tool,page){
 if(DUPLICATE_ROUTES[page]&&tool.aliases?.[page]===DUPLICATE_ROUTES[page][0])return {...tool,targetPage:DUPLICATE_ROUTES[page][0],query:duplicateRouteParams(page)};
 if(tool.familyId==='personnel'&&PERSONNEL_VIEWS[page])return {...tool,targetPage:'PersonnelCenter',query:'view='+PERSONNEL_VIEWS[page]};
 if(tool.native&&page==='CadResponseAnalytics')return {...tool,targetPage:'CADCenter',query:'section=analysis&tool=response'};
 const destination=tool.sections?.find(t=>t.page===page)||tool.sections?.find(t=>t.page===tool.aliases?.[page]);
 if(tool.native&&page==='BOLOAlerts')return {...tool,targetPage:'CADCenter',query:'section=alerts&tool=bolo'};
 if(tool.native&&page==='CallHistory')return {...tool,targetPage:'CADCenter',query:'section=history&tool=history'};
 return destination?{...tool,targetPage:destination.targetPage||destination.page,query:destination.query}:tool;
}
export function consolidatedFavorites(pins,tools){
 const index=familyToolIndex(tools),seen=new Set();
 return pins.flatMap(page=>{
  const tool=index.get(page);
  if(!tool||seen.has(tool.page))return [];
  seen.add(tool.page);return [memberDestination(tool,page)];
 });
}
export function consolidatedUsage(usage,tools){
 const totals={};
 for(const tool of tools){
  const entries=familyPages(tool).map(p=>usage[p]).filter(Boolean);
  if(entries.length)totals[tool.page]={count:entries.reduce((n,v)=>n+v.count,0),lastAt:Math.max(...entries.map(v=>v.lastAt))};
 }
 return totals;
}
export function familyForRoute(user,page){
 const tools=consolidatedOperationsModules(user).flatMap(m=>m.tools);
 return familyToolIndex(tools).get(page);
}

// Search the consolidated directory, but jump directly to a specifically
// requested authorized subsection rather than making staff open another menu.
export function searchConsolidatedOperations(modules,query){
 const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
 return searchOperations(modules,query).map(m=>({...m,tools:m.tools.map(tool=>{
  if(tool.familyId==='personnel'){
   const matching=tool.memberPages.filter(p=>PERSONNEL_LABELS[p]&&words.every(w=>PERSONNEL_LABELS[p].toLowerCase().includes(w)));
   const views=[...new Set(matching.map(p=>PERSONNEL_VIEWS[p]))];
   if(views.length===1)return memberDestination(tool,matching[0]);
  }
  const aliasMatches=tool.memberPages.filter(p=>DUPLICATE_ROUTES[p]&&tool.aliases?.[p]===DUPLICATE_ROUTES[p][0]&&words.every(w=>DUPLICATE_ROUTES[p][2].toLowerCase().includes(w)));
  if(aliasMatches.length===1)return {...memberDestination(tool,aliasMatches[0]),matchedLabel:DUPLICATE_ROUTES[aliasMatches[0]][2]};
  const matches=(t)=>words.every(w=>[t.label,t.tabLabel,t.page,t.detail].join(' ').toLowerCase().includes(w));
  const matching=tool.sections?.filter(matches)||[];
  return matching.length===1?{...memberDestination(tool,matching[0].page),matchedLabel:matching[0].label}:tool;
 })}));
}
