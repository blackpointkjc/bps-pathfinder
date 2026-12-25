// One authorized launch point per function. Existing pages remain valid deep links.
// Entries are ordered by the preferred landing page; only granted pages are used.
import {operationsModules} from './operationsWorkspace.js';
const family=(id,label,pages,aliases={},native=false)=>({id,label,pages,aliases,native});
export const TOOL_FAMILIES=[
 family('cad','CAD command console',['CADCenter','CommandDashboard','Navigation','UnitStatus','BOLOAlerts','CallHistory','CadResponseAnalytics'],{},true),
 family('tracking','Unit tracking',['AdminLocationTracker','ActiveTracker']),
 family('site-checks','Supervisor site checks',['SupervisorDailyCode','AdminSupervisorCodes']),
 family('checkpoints','Patrol checkpoint management',['AdminQRCenter','AdminQRCheckpoints','AdminQRPrintManager','AdminQRReports']),
 family('handover','Shift handover',['ShiftHandover','SupervisorShiftHandover']),
 family('trespass','Trespass notices',['VATrespassNotices','MDTrespassNotices']),
 family('complaints','Criminal complaints',['VACriminalComplaints','MDCriminalComplaints']),
 family('shift-reports','Shift & activity reports',['DailyActivityReports','ShiftReports','DispatcherShiftReports']),
 family('report-review','Report review',['AdminReports','AdminClientReports','PathfinderReports']),
 family('command','Command oversight',['SupervisorOverview','SupervisorFieldOversight','SupervisorCommandBoard','SupervisorTasks']),
 family('analytics','Department analytics',['AdminDashboard','AdminAnalytics']),
 family('schedule','Schedules & coverage',['Schedule','AdminScheduling','DutySupervisorScheduling','OpenShifts','OfficerAvailability','AdminPlannedShifts','AdminAbsenceCoverage','AdminShiftBids','AdminAIScheduling']),
 family('attendance','Employee time & attendance',['ManageTimeEntries','AdminDutyAttendance','SupervisorDutyTimeline','AdminSupportStaffClock'],{HRCenter:'ManageTimeEntries'}),
 family('leave','Leave & time requests',['TimeRequests','AdminPTOApproval','SupervisorCallOuts','AdminPTOReview','AdminManualPTO','AdminPTOLossReport']),
 family('personnel','Personnel & roster',['HRManageCompanyEmployees','ManageCompanyEmployees','OfficerRoster','AdminOfficerRoster','AdminOfficerManagement','Personnel','HROverview']),
 family('structure','Organization & ranks',['RankStructure','RankDuties','DivisionDirectory','AdminDivisions','AdminPlatoonAssignments','AdminPromotions']),
 family('performance','Performance & reviews',['OfficerPerformanceReviews','MyPerformanceAnalytics','SupervisorPerformanceReview']),
 family('accountability','Field accountability',['SupervisorInspections','SupervisorWriteUps','SupervisorUseOfForce','SupervisorComplaints']),
 family('training','Training & courses',['OfficerTraining','TrainerOverview','AdminTraining','ManageStudents']),
 family('certification','Certification & records',['AdminTrainingCompliance','TrainingComplianceTracker','AdminCertificationAlerts','TrainingRecords','AdminDocuments'],{TrainingManageCompanyEmployees:'AdminTrainingCompliance'}),
 family('sites','Sites & property rules',['AdminLocations','AdminPropertyDutyRules','AdminGeofenceAlerts']),
 family('fleet','Fleet & equipment',['FleetVehicleAssignments','AdminEquipment','AdminAssets']),
 family('messages','Messages',['OfficerInbox','OfficerChat','SupervisorChat','AdminMessages'],{TeamChat:'OfficerChat'}),
 family('announcements','Announcements',['Announcements','AdminAnnouncements']),
 family('payroll','Payroll & pay dates',['AccountingPayroll','AdminPayroll','PayrollDates','OfficerPayrollDates','AdminPayrollConfig','AccountingW2Generator'],{OfficerPayrollDates:'PayrollDates'}),
 family('expenses','Expenses',['ExpenseReports','AccountingExpenses','AdminExpenseApproval']),
 family('finance','Financial reporting',['AccountingOverview','AccountingProfit','AccountingTaxLiability']),
 family('property-calls','Property calls & alerts',['ClientAlerts','ClientCallHistory']),
 family('property-reports','Property & patrol reports',['ClientReports','ClientQRReports']),
 family('service-requests','Service requests',['ClientSpecialRequests','AdminSpecialRequests']),
 family('feedback','Service feedback',['ClientFeedback','AdminClientFeedback']),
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
  const memberPages=[...f.pages,...Object.keys(f.aliases)].filter(p=>all.has(p));
  const tabs=f.pages.filter(p=>all.has(p)&&!(f.aliases[p]&&all.has(f.aliases[p]))).map(p=>({...all.get(p),tabLabel:tabLabels[p]||all.get(p).label}));
  if(!tabs.length)continue;
  const primary=tabs[0];
  // Existing CAD page handles its own tabs; alternative legacy routes remain accessible.
  const entry={...primary,label:tabs.length>1||f.id==='messages'?f.label:primary.label,detail:tabs.map(t=>t.label).join(' · '),familyId:f.id,memberPages,sections:tabs,native:f.native,aliases:f.aliases};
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
 const destination=tool.sections?.find(t=>t.page===page)||tool.sections?.find(t=>t.page===tool.aliases?.[page]);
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
