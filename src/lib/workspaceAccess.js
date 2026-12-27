import { PERSONNEL_PAGES } from './personnelCenter.js';
import { hasWholeAppAccess, hasIAAccess } from './portalAccess.js';
import { canAccessDispatchCenter, canAccessCadAdminPages } from './dispatchPermissions.js';
import { canAccessAccounting } from './accountingAccess.js';

const lower=value=>String(value||'').trim().toLowerCase();
export const roleSet=user=>new Set([user?.role,...(Array.isArray(user?.additional_roles)?user.additional_roles:[])].filter(Boolean).map(lower));
const SUPERVISOR_RANKS=new Set(['corporal','sergeant','sgt','first sergeant','lieutenant','lt','lt colonel','lieutenant colonel','lt col','captain','major','colonel']);
const PRIVATE_IDENTITIES=['client','student','visitor'];
export function exclusiveIdentity(user){
 const roles=roleSet(user);
 return PRIVATE_IDENTITIES.find(role=>roles.has(role)||lower(user?.user_type)===role||lower(user?.rank)===role);
}
export function activeWorkspaceAccount(user){
 return !!user&&!user.disabled&&!user.termination_date&&user.portal_approved!==false&&![user.account_status,user.employment_status].some(value=>['denied','suspended','terminated','disabled','inactive','pending'].includes(lower(value)));
}
// Admins already have server-side employee time-entry authority. A limited HR
// landing page makes that authority usable without granting all HR tools.
export function hasFullHrWorkspace(user){
 return activeWorkspaceAccount(user)&&!exclusiveIdentity(user)&&(lower(user.role)==='admin'||hasWholeAppAccess(user)||roleSet(user).has('hr')||lower(user.rank)==='human resources');
}
export function canManageEmployeeTime(user){
 return activeWorkspaceAccount(user)&&!exclusiveIdentity(user)&&(lower(user.role)==='admin'||hasFullHrWorkspace(user));
}
export function allowedCenters(user){
 if(!activeWorkspaceAccount(user))return [];
 const identity=exclusiveIdentity(user);
 if(identity)return [identity];
 const roles=roleSet(user);
 const rank=lower(user.rank).replace(/\./g,'').replace(/\s+/g,' ');
 const full=hasWholeAppAccess(user), departmentAdmin=lower(user.role)==='admin', general=full||departmentAdmin, centers=[];
 if(departmentAdmin)centers.push('admin');
 if(general||roles.has('officer'))centers.push('officer');
 // Preserve the existing supervisor hierarchy and scope, but do not infer a CAD grant from rank.
 if(general||roles.has('supervisor')||user.is_supervisor===true||SUPERVISOR_RANKS.has(rank))centers.push('supervisor','officer');
 if(full||roles.has('cad_access'))centers.push('cad');
 if(canAccessDispatchCenter(user))centers.push('dispatch');
 if(canManageEmployeeTime(user))centers.push('hr');
 if(general||roles.has('support')||roles.has('support_staff')||rank==='support staff')centers.push('support');
 if(canAccessAccounting(user))centers.push('accounting');
 if(general||roles.has('trainer'))centers.push('training');
 if(hasIAAccess(user))centers.push('standards');
 return [...new Set(centers)];
}
export const hasCadAccess=user=>allowedCenters(user).includes('cad');
export const hasOperationalAccess=user=>allowedCenters(user).some(center=>['officer','supervisor','cad','dispatch','admin'].includes(center));
export const workspaceHome=()=> 'Home';

// The route policy is an explicit allowlist, independent of what happens to be visible in the UI.
// Personal field tools and the assigned call queue are officer functions; the full CAD console is a separate grant.
const ROLE_PAGES={
 officer:'OfficerCenter Dashboard TimeClock Schedule VirginiaFieldLawAssistant PostOrders VATrespassNotices VACriminalComplaints Summons WitnessSubpoenaRequest DailyActivityReports IncidentReports ParkingRecords RecordsAssistant RecordViewer MaintenanceReports OpenDoorReports ExpenseReports QRPatrolScan TimeRequests OfficerAvailability OpenShifts OfficerPayrollDates OfficerChat OfficerProfile MyPerformanceAnalytics OfficerTraining RankStructure RankDuties ConfidentialReport OfficerPerformanceReviews OfficerPerformance ShiftReports ShiftHandover TrespassingNotices CriminalComplaints MDCriminalComplaints MDTrespassNotices VAContactSheet OfficerDispatchQueue CallsForService TeamChat',
 supervisor:'SupervisorCenter SupervisorFieldOversight SupervisorTasks SupervisorChat SupervisorCallOuts SupervisorDailyCode SupervisorInspections SupervisorPerformanceReview SupervisorWriteUps SupervisorUseOfForce SupervisorComplaints SupervisorShiftHandover SupervisorDutyTimeline SupervisorOverview SupervisorCommandBoard ActiveTracker OfficerRoster DutySupervisorScheduling',
 cad:'CADCenter CommandDashboard Navigation UnitStatus OfficerDispatchQueue BOLOAlerts ActiveTracker',
 dispatch:'DispatchCenter DispatcherShiftReports BOLOAlerts',
 admin:'AdminCenter AdminDashboard AdminAnalytics AdminLocationTracker AdminOfficerManagement AdminDutyAttendance AdminUsers ManageClients AdminScheduling AdminPTOApproval AdminPTOReview AdminSupportStaffClock AdminLocations AdminAssets AdminReports AdminAnnouncements AdminPortalSettings AdminGeofenceAlerts AdminAutoDispatchControls AdminPlannedShifts FleetVehicleAssignments DutySupervisorScheduling AdminShiftBids AdminAbsenceCoverage AdminPlatoonAssignments AdminEquipment AdminClientReports AdminClientFeedback AdminQRCenter AdminQRCheckpoints AdminQRPrintManager AdminQRReports AdminPromotions AdminOfficerRoster AdminSpecialRequests AdminMessages AdminNotifications AdminSupervisorCodes AdminPropertyDutyRules ManageCompanyEmployees DivisionDirectory OfficerRoster ActiveTracker AdminPortal PathfinderReports Reports',
 hr:'HRCenter HROverview HRManageCompanyEmployees ManageCompanyEmployees ManageTimeEntries AdminDivisions AdminManualPTO AdminPTOLossReport AdminSupportStaffClock DivisionDirectory',
 training:'TrainerCenter TrainerOverview AdminTraining AdminTrainingCompliance AdminCertificationAlerts TrainingComplianceTracker TrainingManageCompanyEmployees TrainingRecords ManageStudents AdminDocuments',
 support:'AdminSupportStaffClock',
 accounting:'AccountingCenter AccountingPayroll AccountingInvoices AccountingExpenses AccountingProfit AccountingOverview PayrollDates AdminPayroll AdminPayrollConfig AdminExpenseApproval',
 standards:'ProfessionalStandards AdminSupervisorReports AdminComplaints AdminCommendations AdminConfidentialReports AdminPerformanceReviews',
 client:'ClientCenter ClientDashboard ClientAlerts ClientCallHistory ClientSchedule ClientSupervisors ClientLocation ClientTrespass ClientParkingRecords ClientReports ClientQRReports ClientSpecialRequests ClientPayrollReport ClientFeedback',
 student:'StudentPortal',
 visitor:'VisitorPortal',
};
export const pagesForWorkspaceCenter=center=>(ROLE_PAGES[center]||'').split(' ').filter(Boolean);
const routes=Object.fromEntries(Object.entries(ROLE_PAGES).map(([key,items])=>[key,new Set(items.split(' '))]));
const employeeShared=new Set(['Home','SystemStatus','OfficerInbox','OutlookMail','Announcements','OAuthConsent']);
const permanentlyUnavailable=new Set(['CorporateBrowser','AdminBrowserControl','AdminPostOrders','ClientDocuments','AccountingTaxLiability','AccountingW2Generator']);
export function canAccessPage(user,pageName){
 if(!activeWorkspaceAccount(user)||!pageName||permanentlyUnavailable.has(pageName))return false;
 const centers=allowedCenters(user);
 const identity=exclusiveIdentity(user);
 if(identity)return routes[identity].has(pageName)||pageName==='Home';
 if(!centers.length)return false;
 // Movement history is an actual administrator privilege, not a CAD, supervisor or additional-role grant.
 if(pageName==='AdminLocationTracker')return lower(user.role)==='admin';
 if(pageName==='PersonnelCenter')return PERSONNEL_PAGES.some(page=>canAccessPage(user,page));
 if (pageName === 'ProfessionalStandards') return hasIAAccess(user);
 if (pageName === 'HRCenter'||pageName === 'ManageTimeEntries') return canManageEmployeeTime(user);
 if (pageName === 'DispatchCenter' || pageName === 'DispatcherShiftReports') return canAccessDispatchCenter(user);
 if(['CallHistory','CadResponseAnalytics'].includes(pageName))return hasCadAccess(user)&&canAccessCadAdminPages(user);
 if(['Personnel','PathfinderReports','AdminPortal'].includes(pageName))return hasWholeAppAccess(user);
 if(pageName==='PostOrders')return centers.includes('officer')||centers.includes('cad');
 if(employeeShared.has(pageName))return true;
 return centers.some(center=>(center!=='hr'||hasFullHrWorkspace(user))&&routes[center]?.has(pageName));
}

// A single heading describes the highest authorized workspace, not a new
// role grant. Keep access decisions in allowedCenters/canAccessPage.
const WORKSPACE_TITLES=[
 ['admin','Admin'],['hr','Human Resources'],['supervisor','Supervisor'],['officer','Officer'],
 ['dispatch','Dispatch'],['cad','CAD'],
 ['training','Trainer'],['accounting','Accounting'],['standards','Professional Standards'],
 ['support','Support Staff'],['client','Client'],['student','Student'],['visitor','Visitor'],
];
export function primaryWorkspaceCenter(user){
 const centers=allowedCenters(user);
 return WORKSPACE_TITLES.find(([id])=>centers.includes(id))?.[0]||'';
}
export function workspaceTitle(user){
 const highest=WORKSPACE_TITLES.find(([id])=>id===primaryWorkspaceCenter(user));
 return highest?highest[1]+' workspace':'Workspace';
}
