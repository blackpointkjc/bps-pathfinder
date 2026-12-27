import { AlertTriangle, Award, BarChart3, Bell, BookOpen, Briefcase, Building2, Car, Calendar, CalendarClock, ClipboardCheck, ClipboardList, Clock3, DollarSign, DoorOpen, FileText, FileWarning, Gauge, GraduationCap, Layers, Map as MapIcon, MapPin, MessageCircle, Package, Radio, Settings, Shield, ShieldCheck, UserCheck, UserX, Users, Wrench, Bot } from 'lucide-react';
import { allowedCenters, canAccessPage } from './workspaceAccess.js';

export const CENTER_CONFIG = {
  standards: {label:'Professional Standards', icon:ShieldCheck, groups:[{label:'Professional Standards',items:[['Standards Workspace','ProfessionalStandards',ShieldCheck]]}]},
  visitor: {label:'Visitor Portal',icon:Users,groups:[{label:'Visitor Services',items:[['Visitor Portal','VisitorPortal',Users]]}]},
  dispatch: {label:'Dispatch Center',icon:Radio,groups:[{label:'Dispatch Operations',items:[['Dispatch Queue','DispatchCenter',Radio],['Dispatch Shift Reports','DispatcherShiftReports',ClipboardList],['BOLO / Alerts','BOLOAlerts',FileWarning]]}]},
  cad: {
    label: 'CAD Center',
    icon: Radio,
    groups: [
      { label: 'Live Operations', items: [
        ['Command Dashboard', 'CommandDashboard', Gauge],
        ['Officer Queue', 'OfficerDispatchQueue', Radio],
        ['Live Map', 'Navigation', MapIcon],
        ['Unit Board', 'UnitStatus', Users],
        ['BOLO / Alerts', 'BOLOAlerts', FileWarning],
      ]},
      { label: 'History & Intelligence', items: [
        ['Call History', 'CallHistory', Clock3],

      ]},
      { label: 'CAD Administration', fullAccessOnly: true, items: [
        ['Personnel', 'Personnel', Users],
      ]},
    ],
  },
  officer: {
    label: 'Officer Tools',
    icon: Shield,
    groups: [
      { label: 'Quick Access', items: [
        ['Dashboard', 'Dashboard', Gauge],
        ['Time Clock', 'TimeClock', Clock3],
        ['My Schedule', 'Schedule', Calendar],
        ['My Assigned Calls', 'OfficerDispatchQueue', Radio],
        ['Virginia Law', 'VirginiaFieldLawAssistant', BookOpen],
      ]},
      { label: 'Field Tools', items: [
        ['Post Orders', 'PostOrders', BookOpen],
        ['VA Trespass', 'VATrespassNotices', UserX],
        ['VA Complaint', 'VACriminalComplaints', Shield],
        ['VA Summons', 'Summons', FileText],
        ['Witness Subpoena', 'WitnessSubpoenaRequest', FileText],
      ]},
      { label: 'Reports & Requests', items: [
        ['Shift Handover', 'ShiftHandover', ClipboardCheck],
        ['Daily Activity', 'DailyActivityReports', ClipboardList],
        ['Incident Report', 'IncidentReports', AlertTriangle],
        ['Shift Reports','ShiftReports',ClipboardList],
        ['Confidential Report','ConfidentialReport',ShieldCheck],
        ['Parking Tickets', 'ParkingRecords', Car],
        ['Search App Records', 'RecordsAssistant', Bot],
        ['Maintenance', 'MaintenanceReports', Wrench],
        ['Open Door', 'OpenDoorReports', DoorOpen],

        ['Expense Report', 'ExpenseReports', DollarSign],
        ['QR Patrol Scan', 'QRPatrolScan', MapPin],
        ['Time Request', 'TimeRequests', CalendarClock],
      ]},
      { label: 'Schedule & Availability', items: [
        ['Availability', 'OfficerAvailability', CalendarClock],
        ['Open Shifts', 'OpenShifts', Briefcase],
        ['Payroll Dates', 'OfficerPayrollDates', DollarSign],
      ]},
      { label: 'Communications', items: [
        ['Teams Messages', 'OfficerInbox', MessageCircle],
        ['Officer Chat', 'OfficerChat', Radio],
        ['Announcements', 'Announcements', Bell],
      ]},
      { label: 'Profile & Training', items: [
        ['My Profile', 'OfficerProfile', UserCheck],
        ['My Performance', 'MyPerformanceAnalytics', BarChart3],
        ['Reviews & Acknowledgments','OfficerPerformanceReviews',ClipboardCheck],

        ['Training', 'OfficerTraining', GraduationCap],
        ['Rank Structure', 'RankStructure', Shield],
        ['Rank Duties', 'RankDuties', Shield],
      ]},
    ],
  },
  supervisor: {
    label: 'Supervision',
    icon: ClipboardCheck,
    groups: [
      { label: 'My Shift', items: [
        ['Dashboard', 'Dashboard', Gauge],
        ['Time Clock', 'TimeClock', Clock3],
        ['My Schedule', 'Schedule', Calendar],
        ['My Dispatch Queue', 'OfficerDispatchQueue', Radio],
      ]},
      { label: 'Field Tools', items: [
        ['Shift Handover', 'ShiftHandover', ClipboardCheck],
        ['Post Orders', 'PostOrders', BookOpen],
        ['Virginia Law', 'VirginiaFieldLawAssistant', BookOpen],
        ['VA Trespass', 'VATrespassNotices', UserX],
        ['VA Complaint', 'VACriminalComplaints', Shield],
        ['VA Summons', 'Summons', FileText],
        ['Witness Subpoena', 'WitnessSubpoenaRequest', FileText],
      ]},
      { label: 'Reports & Requests', items: [
        ['Daily Activity', 'DailyActivityReports', ClipboardList],
        ['Incident Report', 'IncidentReports', AlertTriangle],
        ['Maintenance', 'MaintenanceReports', Wrench],
        ['Open Door', 'OpenDoorReports', DoorOpen],

        ['Expense Report', 'ExpenseReports', DollarSign],
        ['QR Patrol Scan', 'QRPatrolScan', MapPin],
        ['Time Request', 'TimeRequests', CalendarClock],
      ]},
      { label: 'Schedule & Availability', items: [
        ['Availability', 'OfficerAvailability', CalendarClock],
        ['Open Shifts', 'OpenShifts', Briefcase],
        ['Payroll Dates', 'OfficerPayrollDates', DollarSign],
      ]},
      { label: 'Supervisor Operations', items: [
        ['Live Field Oversight', 'SupervisorFieldOversight', ShieldCheck],
        ['Action Items', 'SupervisorTasks', ClipboardList],
        ['Officer Call-Outs','SupervisorCallOuts',CalendarClock],
        ['Duty Timeline','SupervisorDutyTimeline',Clock3],
        ['Daily Code','SupervisorDailyCode',Shield],
      ]},
      { label: 'Officer Oversight', items: [
        ['Inspections','SupervisorInspections',ClipboardCheck],
        ['Performance Reviews','SupervisorPerformanceReview',BarChart3],
        ['Write-Ups','SupervisorWriteUps',FileWarning],
        ['Use of Force','SupervisorUseOfForce',Shield],
        ['Complaints','SupervisorComplaints',FileText],
      ]},
      { label: 'Communication & Profile', items: [
        ['Supervisor Chat', 'SupervisorChat', MessageCircle],
        ['Announcements', 'Announcements', Bell],
        ['My Profile', 'OfficerProfile', UserCheck],
        ['My Performance', 'MyPerformanceAnalytics', BarChart3],

        ['Training', 'OfficerTraining', GraduationCap],
        ['Rank Structure', 'RankStructure', Shield],
        ['Rank Duties', 'RankDuties', Shield],
      ]},
    ],
  },
  admin: {
    label: 'Administration',
    icon: Settings,
    groups: [
      { label: 'Command', items: [
        ['Admin Dashboard', 'AdminDashboard', Gauge],
        ['Company Analytics', 'AdminAnalytics', BarChart3],
        ['Officer Location & Historical Movement', 'AdminLocationTracker', MapPin],
      ]},
      { label: 'People & Accounts', items: [
        ['Personnel & Command','AdminOfficerManagement',Users],
        ['Duty & Attendance','AdminDutyAttendance',ClipboardCheck],
        ['Accounts & Access','AdminUsers',UserCheck],
        ['Client Accounts','ManageClients',Building2],
      ]},
      { label: 'Scheduling', items: [
        ['Scheduling & Coverage','AdminScheduling',Calendar],
        ['Time Off Approval','AdminPTOApproval',ClipboardCheck],
      ]},
      {label:'Support Time',items:[
        ['Support Clock In','AdminSupportStaffClock',Clock3],
      ]},
      { label: 'Sites & Assets', items: [
        ['Sites & Patrol','AdminLocations',Building2],
        ['Company Assets','AdminAssets',Package],
      ]},
      { label: 'Reports & Quality', items: [
        ['Report Review','AdminReports',ClipboardList],
      ]},
      { label: 'Company Communications', items: [
        ['Announcements', 'AdminAnnouncements', Bell],
      ]},
      { label: 'QR Patrol', items: [
      ]},
      { label: 'System', items: [
        ['Portal Settings', 'AdminPortalSettings', Settings],
      ]},
    ],
  },
  training: {
    label: 'Training',
    icon: GraduationCap,
    groups: [
      { label: 'Training Operations', items: [
        ['Trainer Center', 'TrainerCenter', GraduationCap],
        ['Training Documents', 'AdminDocuments', FileText],
        ['Students & Approvals','ManageStudents',Users],
        ['Certification Reviews','AdminTrainingCompliance',ShieldCheck],
        ['Build & Assign Training','AdminTraining',BookOpen],
        ['Classes & Certificates','TrainingRecords',ClipboardCheck],
      ]},
    ],
  },
  hr: {
    label: 'Human Resources',
    icon: Users,
    groups: [
      { label: 'Employees', items: [
        ['Company Employees', 'HRManageCompanyEmployees', Briefcase],
        ['Time Entries', 'ManageTimeEntries', Clock3],
        ['Support Clock','AdminSupportStaffClock',Clock3],
        ['Divisions', 'AdminDivisions', Layers],
      ]},
      { label: 'Leave & Performance', items: [
        ['Manual PTO', 'AdminManualPTO', CalendarClock],
        ['PTO Loss Report', 'AdminPTOLossReport', AlertTriangle],

      ]},
    ],
  },
  support: {
    label: 'Support',
    icon: Clock3,
    groups: [
      { label: 'Support Operations', items: [
        ['Support Staff Clock', 'AdminSupportStaffClock', Clock3],
      ]},
    ],
  },
  accounting: {
    label: 'Accounting',
    icon: DollarSign,
    groups: [
      { label: 'Payroll', items: [
        ['Payroll Center', 'AccountingPayroll', DollarSign],
        ['Payroll Dates', 'PayrollDates', CalendarClock],
      ]},
      { label: 'Billing & Expenses', items: [
        ['Client Invoices', 'AccountingInvoices', FileText],
        ['Bills, Expenses & Approvals', 'AccountingExpenses', DollarSign],
      ]},
      { label: 'Financial Overview', items: [
        ['Company Profit', 'AccountingProfit', BarChart3],
      ]},
    ],
  },
  student: {
    label: 'Student Portal',
    icon: GraduationCap,
    groups: [
      { label: 'Training Portal', items: [
        ['My Training', 'StudentPortal', GraduationCap],
      ]},
    ],
  },
  client: {
    label: 'Client Services',
    icon: Building2,
    groups: [
      { label: 'Overview', items: [
        ['Dashboard', 'ClientDashboard', Gauge],
        ['Security Alerts', 'ClientAlerts', AlertTriangle],
        ['Calls for Service', 'ClientCallHistory', Radio],
      ]},
      { label: 'Site Operations', items: [
        ['Site Schedule', 'ClientSchedule', Calendar],
        ['Site Supervisors', 'ClientSupervisors', UserCheck],
        ['Location Info', 'ClientLocation', MapPin],
        ['Trespass Management', 'ClientTrespass', UserX],
        ['Parking & Residents', 'ClientParkingRecords', Car],
      ]},
      { label: 'Reports & Documents', items: [
        ['All Reports', 'ClientReports', FileText],
        ['QR Patrol Reports', 'ClientQRReports', MapPin],
        ['Training Documents', 'ClientDocuments', BookOpen],
      ]},
      { label: 'Requests & Billing', items: [
        ['Special Requests', 'ClientSpecialRequests', CalendarClock],
        ['Payroll & Invoicing', 'ClientPayrollReport', DollarSign],
        ['Feedback', 'ClientFeedback', Award],
      ]},
    ],
  },
};

// Personnel investigations have one home: the authorized IA workspace.
const IA_MOVED_PAGES = new Set(['AdminSupervisorReports','AdminComplaints','AdminCommendations','AdminConfidentialReports','AdminPerformanceReviews']);
Object.entries(CENTER_CONFIG).forEach(([key,config])=>{if(key!=='standards')config.groups.forEach(group=>{group.items=group.items.filter(([,page])=>!IA_MOVED_PAGES.has(page));});});

export const PAGE_TO_CENTERS = Object.entries(CENTER_CONFIG).reduce((map, [center, config]) => {
  config.groups.forEach(group => group.items.forEach(([, page]) => {
    map[page] = [...new Set([...(map[page] || []), center])];
  }));
  return map;
}, {});

export const DESKTOP_CENTER_PAGE = {
  standards:'ProfessionalStandards', visitor:'VisitorPortal',
  dispatch:'DispatchCenter',
  cad: 'CADCenter',
  officer: 'OfficerCenter',
  admin: 'AdminCenter',
  hr: 'HRCenter',
  support: 'AdminSupportStaffClock',
  supervisor: 'SupervisorCenter',
  client: 'ClientCenter',
  training: 'TrainerCenter',
  accounting: 'AccountingCenter',
};
Object.entries(DESKTOP_CENTER_PAGE).forEach(([center, page]) => {
  PAGE_TO_CENTERS[page] = [...new Set([...(PAGE_TO_CENTERS[page] || []), center])];
});


export function pageLabel(pageName) {
  if(pageName==='PersonnelCenter')return 'Personnel & organization';
 if(pageName==='Home')return 'Workspace';
 for(const config of Object.values(CENTER_CONFIG))for(const group of config.groups){
  const match=group.items.find(([,page])=>page===pageName);
  if(match)return match[0];
 }
 return pageName?.replace(/([a-z])([A-Z])/g,'$1 $2')||'Pathfinder';
}

const SHARED = [['Teams Messages','OfficerInbox',MessageCircle],['Outlook Mail','OutlookMail',FileText],['Announcements','Announcements',Bell]];
const ORDER = ['officer','supervisor','dispatch','hr','training','accounting','support','standards','admin','client','student','visitor'];
export function workspaceSections(user){
 const allowed=allowedCenters(user), seen=new Set();
 const sections=ORDER.filter(key=>allowed.includes(key)).map(key=>{
  const config=CENTER_CONFIG[key];
  const home=DESKTOP_CENTER_PAGE[key]||config.groups[0]?.items[0]?.[1];
  const links=[];
  if(home&&canAccessPage(user,home)&&!seen.has(home)){links.push([key==='dispatch'?'Dispatch Queue':key==='standards'?'Professional Standards':key==='student'?'My Training':key==='visitor'?'Visitor Services':'Overview',home,config.icon]);seen.add(home);}
  for(const group of config.groups)for(const item of group.items){
   if(!canAccessPage(user,item[1])||seen.has(item[1])||SHARED.some(x=>x[1]===item[1]))continue;
   seen.add(item[1]);links.push(item);
  }
  return {key,label:config.label,Icon:config.icon,links};
 }).filter(section=>section.links.length);
 const shared=SHARED.filter(([,page])=>canAccessPage(user,page)&&!seen.has(page));
 if(shared.length)sections.push({key:'communications',label:'Communications',Icon:MessageCircle,links:shared});
 return sections;
}
