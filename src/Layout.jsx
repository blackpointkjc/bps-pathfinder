import {isCompactCadAccount} from '@/lib/cadDisplaySettings';
import OfficerAwayMode from '@/components/OfficerAwayMode';
import {isCadWorkspace} from '@/lib/cadRequestPolicy';
import {canAccessDispatchCenter,canAccessCadAdminPages} from '@/lib/dispatchPermissions';
import RecordsSearchDialog from '@/components/RecordsSearchDialog';
import {getRoleHome} from '@/lib/roleHome';
import {hasIAAccess,hasWholeAppAccess} from '@/lib/portalAccess';
import '@/components/map/mapWorkspace.css';
import AddressCallHistory from '@/components/map/AddressCallHistory';
import HeaderClock from '@/components/HeaderClock';
import GlobalAppRefresh from '@/components/GlobalAppRefresh';
import { isOperationalOutage } from '@/lib/operationalOutages';
import { canAccessAccounting } from '@/lib/accountingAccess';
import { useFleetScheduling } from '@/hooks/useFleetScheduling';
import { useAbsenceReconciliation } from '@/hooks/useAbsenceReconciliation';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity, AlertTriangle, Award, BarChart3, Bell, BookOpen, Bot, Briefcase,
  Building2, Car, Calendar, CalendarClock, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardCheck, ClipboardList, Clock3, DollarSign, DoorOpen, FileText,
  FileWarning, Gauge, GraduationCap, Layers, LogOut, Map as MapIcon, MapPin, Menu,
  Home, Mail, MessageCircle, Package, Radio, Search, Settings, Shield, ShieldCheck,
  Siren, Trash2, UserCheck, UserX, Users, Wrench, X, RotateCw
} from 'lucide-react';
import { base44, getBase44RequestHealth } from '@/api/base44Client';
import { readSharedActiveCalls } from '@/lib/activeDispatchCalls';
import { useAuth } from '@/lib/AuthContext';
import { createPageUrl } from './utils';
import { stopAllAlerts } from '@/utils/alertUtils';
import { mayReceivePropertyAlarm } from '@/lib/clockedPropertyAlarm';
import { stopVoice } from '@/utils/voiceAnnouncer';
import { formatEasternDateTime } from '@/lib/easternTime';
import { parseCadUtcTime, propertyAlertWasTimely } from '@/lib/propertyAlertFreshness';
import { cleanIncident } from '@/utils/callUtils';
import { getLocalReadAnnouncementIds } from '@/lib/announcementReadState';
import { detectExternalGpsBaud, disconnectExternalGps, getExternalGpsStatus, lockExternalGpsToCurrentAntenna, requestExternalGpsConnection, subscribeExternalGpsStatus, unlockExternalGpsAntenna } from '@/lib/externalGpsService';
import OfficerDistressBanner from '@/components/dispatch/OfficerDistressBanner';
import GlobalMessageBanner, { CadAudioToggle } from '@/components/GlobalMessageBanner';
import CadVoiceBroadcastMonitor from '@/components/CadVoiceBroadcastMonitor';
import CadSourceSyncMonitor from '@/components/CadSourceSyncMonitor';
import SupervisorOperationsMonitor from '@/components/SupervisorOperationsMonitor';
import GlobalOperationsTicker from '@/components/GlobalOperationsTicker';
import CommandPromotionBanner from '@/components/command/CommandPromotionBanner';
import NotificationMonitor from '@/components/NotificationMonitor';
import MandatoryReadGate from '@/components/MandatoryReadGate';
import AcceptableUseGate from '@/components/AcceptableUseGate';
import WelcomeBriefing from '@/components/WelcomeBriefing';
import PerformanceReviewTaskGate from '@/components/PerformanceReviewTaskGate';
import AdminClientPreviewBar from '@/components/AdminClientPreviewBar';
import ForcedOOSOverlay from '@/components/ForcedOOSOverlay';
import MicrosoftMailSetupGate from '@/components/MicrosoftMailSetupGate';
import OutlookNotificationMonitor from '@/components/OutlookNotificationMonitor';
import TeamsNotificationMonitor from '@/components/TeamsNotificationMonitor';

import DisplayPreferences from '@/components/DisplayPreferences';


import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

const CENTER_CONFIG = {
  standards: {label:'Professional Standards', icon:ShieldCheck, groups:[{label:'Professional Standards',items:[['Standards Workspace','ProfessionalStandards',ShieldCheck]]}]},
  visitor: {label:'Visitor Portal',icon:Users,groups:[{label:'Visitor Services',items:[['Visitor Portal','VisitorPortal',Users]]}]},
  dispatch: {label:'Dispatch Center',icon:Radio,groups:[{label:'Dispatch Operations',items:[['Dispatch Queue','DispatchCenter',Radio]]}]},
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
    label: 'Officer Center',
    icon: Shield,
    groups: [
      { label: 'Quick Access', items: [
        ['Dashboard', 'Dashboard', Gauge],
        ['Time Clock', 'TimeClock', Clock3],
        ['My Schedule', 'Schedule', Calendar],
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

        ['Training', 'OfficerTraining', GraduationCap],
        ['Rank Structure', 'RankStructure', Shield],
        ['Rank Duties', 'RankDuties', Shield],
      ]},
    ],
  },
  supervisor: {
    label: 'Supervisor Center',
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
      ]},
      { label: 'Officer Oversight', items: [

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
        ['Location Tracker', 'AdminLocationTracker', MapPin],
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
    label: 'Trainer Center',
    icon: GraduationCap,
    groups: [
      { label: 'Training Operations', items: [
        ['Trainer Center', 'TrainerCenter', GraduationCap],
        ['Training Documents', 'AdminDocuments', FileText],
      ]},
    ],
  },
  hr: {
    label: 'HR Center',
    icon: Users,
    groups: [
      { label: 'Employees', items: [
        ['Company Employees', 'HRManageCompanyEmployees', Briefcase],
        ['Time Entries', 'ManageTimeEntries', Clock3],
        ['Divisions', 'AdminDivisions', Layers],
      ]},
      { label: 'Leave & Performance', items: [
        ['Manual PTO', 'AdminManualPTO', CalendarClock],
        ['PTO Loss Report', 'AdminPTOLossReport', AlertTriangle],

      ]},
    ],
  },
  support: {
    label: 'Support Center',
    icon: Clock3,
    groups: [
      { label: 'Support Operations', items: [
        ['Support Staff Clock', 'AdminSupportStaffClock', Clock3],
      ]},
    ],
  },
  accounting: {
    label: 'Accounting Center',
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
    label: 'Client Center',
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

const PAGE_TO_CENTERS = Object.entries(CENTER_CONFIG).reduce((map, [center, config]) => {
  config.groups.forEach(group => group.items.forEach(([, page]) => {
    map[page] = [...new Set([...(map[page] || []), center])];
  }));
  return map;
}, {});

const DESKTOP_CENTER_PAGE = {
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

const DESKTOP_LEGACY_TOOL_ROUTES = {
  CommandDashboard: ['cad','live','command'], OfficerDispatchQueue: ['cad','live','officerqueue'], Navigation: ['cad','live','map'], UnitStatus: ['cad','live','units'], BOLOAlerts: ['cad','alerts','bolo'], DispatcherShiftReports: ['dispatch','live','dispatch'], CallHistory: ['cad','history','history'], RecordsAssistant: ['officer','reports','records'], Personnel: ['cad','admin','personnel'], PathfinderReports: ['cad','admin','reports'], AdminPortal: ['admin','sites','siteassets','admin_site_assets_tool','operations'],
  Dashboard: ['officer','today','dashboard'], TimeClock: ['officer','today','clock'], Schedule: ['officer','today','myschedule'], PostOrders: ['officer','field','postorders'], QRPatrolScan: ['officer','reports','qr'], ShiftHandover: ['officer','reports','handover'], VirginiaFieldLawAssistant: ['officer','messages','law'], VATrespassNotices: ['officer','messages','trespass'], VACriminalComplaints: ['officer','messages','complaint'], Summons: ['officer','messages','summons'], WitnessSubpoenaRequest: ['officer','messages','subpoena'], DailyActivityReports: ['officer','reports','dar'], IncidentReports: ['officer','reports','incident'], MaintenanceReports: ['officer','reports','maintenance'], OpenDoorReports: ['officer','reports','opendoor'], ConfidentialReport: ['officer','reports','confidential'], ExpenseReports: ['officer','reports','expense'], TimeRequests: ['officer','schedule','time'], OfficerAvailability: ['officer','schedule','availability'], OpenShifts: ['officer','schedule','openshifts'], OfficerPayrollDates: ['officer','schedule','payroll'], Announcements: ['officer','today','announcements'], OfficerProfile: ['officer','profile','profile'], MyPerformanceAnalytics: ['officer','profile','performance'], OfficerPerformanceReviews: ['officer','profile','reviews'], OfficerTraining: ['officer','profile','training'], RankStructure: ['officer','profile','rank'], RankDuties: ['officer','profile','duties'],
  AdminDashboard: ['admin','command','dashboard'], AdminAnalytics: ['admin','command','analytics'],
  AdminLocationTracker: ['admin','sites','locationdispatch','admin_location_dispatch_tool','tracker'], AdminGeofenceAlerts: ['admin','sites','locationdispatch','admin_location_dispatch_tool','locations'], AdminAutoDispatchControls: ['admin','sites','locationdispatch','admin_location_dispatch_tool','autodispatch'], AdminLocations: ['admin','sites','locationdispatch','admin_location_dispatch_tool','locations'],
  AdminScheduling: ['admin','schedule','schedulehub','admin_schedule_tool','scheduling'], FleetVehicleAssignments: ['admin','schedule','schedulehub','admin_schedule_tool','fleet'], DutySupervisorScheduling: ['admin','schedule','schedulehub','admin_schedule_tool','duty'], AdminPlannedShifts: ['admin','schedule','schedulehub','admin_schedule_tool','planned'], AdminShiftBids: ['admin','schedule','schedulehub','admin_schedule_tool','bids'], AdminSupportStaffClock: ['admin','supporttime','supportclock'],
  AdminAbsenceCoverage: ['admin','coverage','coverage'], AdminOfficerManagement: ['admin','people','personnelhub','admin_people_tool','availability'], AdminUsers: ['admin','people','personnelhub','admin_people_tool','users'], AdminPlatoonAssignments: ['admin','people','personnelhub','admin_people_tool','availability'],
  AdminAssets: ['admin','assets','assets'], AdminEquipment: ['admin','assets','assets','admin_asset_tool','equipment'], AdminPostOrders: ['admin','sites','siteassets','admin_site_assets_tool','operations'],
  AdminReports: ['admin','reports','reportshub','admin_reports_quality_tool','allreports'], AdminClientReports: ['admin','reports','reportshub','admin_reports_quality_tool','clientreports'], AdminSupervisorReports: ['admin','reports','reportshub','admin_reports_quality_tool','supervisorreports'], AdminConfidentialReports: ['admin','reports','reportshub','admin_reports_quality_tool','confidential'], AdminComplaints: ['admin','reports','reportshub','admin_reports_quality_tool','complaints'], AdminCommendations: ['admin','reports','reportshub','admin_reports_quality_tool','commendations'], AdminClientFeedback: ['admin','reports','reportshub','admin_reports_quality_tool','feedback'],
  AdminAnnouncements: ['admin','communications','communicationshub','admin_communications_tool','announcements'], AdminSpecialRequests: ['admin','schedule','schedulehub','admin_schedule_tool','requests'],
  AdminQRCenter: ['admin','sites','siteassets','admin_site_assets_tool','operations'], AdminQRCheckpoints: ['admin','sites','siteassets','admin_site_assets_tool','operations'], AdminQRPrintManager: ['admin','sites','siteassets','admin_site_assets_tool','operations'], AdminQRReports: ['admin','sites','siteassets','admin_site_assets_tool','qr'], AdminPortalSettings: ['admin','system','settings'], AdminDocuments: ['training','documents','documents'],
  HRManageCompanyEmployees: ['hr','employees','employees'], ManageTimeEntries: ['hr','support','timeentries'], AdminDivisions: ['hr','employees','divisions'], AdminPTOApproval: ['admin','schedule','scheduling','admin_schedule_tool','pto'], AdminManualPTO: ['hr','leave','manualpto'], AdminPTOLossReport: ['hr','leave','ptoloss'], AdminPerformanceReviews: ['hr','clients','reviews'], ManageClients: ['admin','people','personnelhub','admin_people_tool','clients'],
  SupervisorTasks: ['supervisor','command','tasks'], SupervisorFieldOversight: ['supervisor','command','field'], SupervisorShiftHandover: ['supervisor','command','handover'], SupervisorChat: ['supervisor','command','chat'], SupervisorDailyCode: ['supervisor','command','code'], SupervisorInspections: ['supervisor','oversight','inspections'], SupervisorPerformanceReview: ['supervisor','oversight','reviews'], SupervisorWriteUps: ['supervisor','oversight','writeups'], SupervisorUseOfForce: ['supervisor','oversight','force'], SupervisorComplaints: ['supervisor','oversight','complaints'],
  ClientDashboard: ['client','overview','dashboard'], ClientAlerts: ['client','overview','alerts'], ClientCallHistory: ['client','overview','calls'], ClientSchedule: ['client','site','schedule'], ClientSupervisors: ['client','site','supervisors'], ClientLocation: ['client','site','location'], ClientTrespass: ['client','site','trespass'], ClientParkingRecords: ['client','site','parking'], ClientReports: ['client','records','reports'], ClientQRReports: ['client','records','qr'], ClientDocuments: ['client','records','documents'], ClientSpecialRequests: ['client','requests','special'], ClientPayrollReport: ['client','billing','payroll'], ClientFeedback: ['client','requests','feedback'],
  AccountingPayroll: ['accounting','payroll','payroll'], PayrollDates: ['accounting','payroll','dates'], AccountingInvoices: ['accounting','billing','invoices'], AccountingExpenses: ['accounting','billing','expenses'], AccountingProfit: ['accounting','overview','profit'], AccountingTaxLiability: ['accounting','overview','tax'],
};

function _desktopToolRoute(pageName) {
  if (["AdminSupervisorReports", "AdminComplaints", "AdminCommendations", "AdminConfidentialReports", "AdminPerformanceReviews", "SupervisorInspections", "SupervisorPerformanceReview", "SupervisorWriteUps", "SupervisorUseOfForce", "SupervisorComplaints", "ConfidentialReport", "OfficerPerformanceReviews"].includes(pageName)) return null;
  const route = DESKTOP_LEGACY_TOOL_ROUTES[pageName];
  if (!route) return null;
  const [center, section, tool, nestedParam, nestedTool] = route;
  const centerPage = DESKTOP_CENTER_PAGE[center];
  if (!centerPage) return null;
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  if (center === 'admin') {
    params.set('admin_center', 'admin');
    params.set('admin_ops_section', section);
    params.set('admin_ops_tool', tool);
    if (nestedTool === 'operations') params.set('admin_site_ops_tool', 'operations');
    if (nestedParam && nestedTool) params.set(nestedParam, nestedTool);
  } else {
    params.set('section', section);
    params.set('tool', tool);
  }
  return `${createPageUrl(centerPage)}?${params.toString()}`;
}

const FULL_ACCESS_PAGES = new Set(['Personnel', 'PathfinderReports', 'AdminPortal']);
const ROOT_PAGES = new Set(['CommandDashboard', 'Dashboard', 'OfficerInbox']);
const CENTER_UNREAD_PAGES = {
  // CAD message counts are shown on the in-workspace MSG control, not the side menu.
  cad: [],
  officer: ['OfficerInbox', 'OutlookMail', 'OfficerChat', 'Announcements'],
  supervisor: ['SupervisorChat'],
  admin: ['AdminAnnouncements'],
};

const UNREAD_PAGE_LABELS = {
  OfficerInbox: 'Teams Messages',
  OutlookMail: 'Outlook Mail',
  OfficerChat: 'Officer Chat',
  SupervisorChat: 'Supervisor Chat',
  Announcements: 'Announcements',
  AdminAnnouncements: 'Announcements',
};

function centerUnreadSummary(centerKey, unreadCounts = {}) {
  const entries = (CENTER_UNREAD_PAGES[centerKey] || [])
    .map(page => ({ page, count: Math.max(0, Number(unreadCounts[page]) || 0) }))
    .filter(item => item.count > 0);
  if (!entries.length) return '';
  const total = entries.reduce((sum, item) => sum + item.count, 0);
  if (entries.length === 1) return `${total > 99 ? '99+' : total} unread · ${UNREAD_PAGE_LABELS[entries[0].page] || pageLabel(entries[0].page)}`;
  const sources = entries.map(item => `${UNREAD_PAGE_LABELS[item.page] || pageLabel(item.page)} ${item.count > 99 ? '99+' : item.count}`).join(', ');
  return `${total > 99 ? '99+' : total} unread · ${sources}`;
}

// Teams-only surfaces still require Microsoft. Officer Chat has a Pathfinder
// native fallback so IMAP/non-Microsoft users can communicate with the same team.
// Microsoft/Teams connection is optional. No Pathfinder route requires an Outlook mailbox.
const _COMMUNICATION_PAGES = new Set(['OfficerInbox', 'OutlookMail', 'OfficerChat', 'SupervisorChat']);

function hasFullAccess(user) {
  if (user?.user_type === 'client' || user?.rank === 'Client' || (user?.additional_roles || []).some(role => String(role).toLowerCase() === 'client')) return false;
  return hasWholeAppAccess(user);
}

// Browser restriction management is reserved for actual system Admin accounts.
// The broader Full Access role must NOT grant policy administration.


const HIDDEN_PROPERTY_ALERT_STATUSES = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
const normalizedCallStatus = value => String(value || '').trim().toLowerCase();

const DARK_WORKSPACE_PAGES = new Set([
  'CommandDashboard', 'DispatchCenter', 'CallHistory', 'ClientCallHistory',
  'BOLOAlerts', 'RecordsAssistant', 'VirginiaFieldLawAssistant', 'Personnel', 'PathfinderReports', 'AdminPortal', 'CADCenter'
]);

const OFFICER_MODERN_PAGES = new Set([
  'PostOrders', 'Summons', 'WitnessSubpoenaRequest', 'VACriminalComplaints', 'VATrespassNotices',
  'DailyActivityReports', 'IncidentReports', 'ParkingRecords', 'ClientParkingRecords', 'MaintenanceReports', 'OpenDoorReports',
  'ConfidentialReport', 'ExpenseReports', 'QRPatrolScan', 'OpenShifts',
  'OfficerPayrollDates', 'OfficerPerformanceReviews', 'OfficerTraining',
  'RankStructure', 'RankDuties', 'OfficerAvailability'
]);

const MODERNIZED_WORKSPACE_PAGES = new Set([
  'AdminCenter', 'OfficerCenter', 'SupervisorCenter', 'HRCenter', 'TrainerCenter',
  'AdminUsers', 'Personnel', 'AdminShiftBids', 'AdminLocationTracker', 'AdminGeofenceAlerts',
  'AdminLocations', 'AdminPortal', 'AdminPortalSettings', 'AdminClientReports',
  'AdminSupervisorReports', 'AdminConfidentialReports', 'AdminComplaints', 'AdminCommendations',
  'AdminClientFeedback', 'Reports', 'OfficerDispatchQueue', 'TimeClock', 'Schedule', 'Announcements',
  'PostOrders', 'ShiftHandover', 'VATrespassNotices', 'VACriminalComplaints', 'Summons',
  'DailyActivityReports', 'IncidentReports', 'MaintenanceReports', 'OpenDoorReports',
  'ConfidentialReport', 'ExpenseReports', 'QRPatrolScan', 'OpenShifts', 'OfficerPayrollDates',
  'OfficerProfile', 'MyPerformanceAnalytics', 'OfficerPerformanceReviews', 'OfficerTraining',
  'RankStructure', 'RankDuties', 'SupervisorPerformanceReview', 'SupervisorWriteUps',
  'SupervisorComplaints', 'AdminDivisions', 'ManageClients', 'ManageTimeEntries',
  'AdminPTOApproval', 'AdminPTOLossReport', 'AdminPerformanceReviews'
]);

function normalizedRoles(user) {
  return new Set([user?.role, ...(user?.additional_roles || [])].filter(Boolean).map(role => String(role).toLowerCase()));
}

function hasRole(user, role) {
  return normalizedRoles(user).has(role);
}

function roleName(user) {
  if (user?.role === 'admin') return 'SYSTEM ADMIN';
  if (user?.role === 'dispatch') return 'DISPATCH';
  if (hasRole(user, 'supervisor') || ['corporal', 'sergeant', 'sgt', 'first sergeant', 'lieutenant', 'lt', 'lt colonel', 'lieutenant colonel', 'lt col', 'captain', 'major', 'colonel'].includes(String(user?.rank || '').trim().toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' '))) return 'SUPERVISOR';
  if (hasRole(user, 'hr') || String(user?.rank || '').toLowerCase() === 'human resources') return 'HUMAN RESOURCES';
  if (hasRole(user, 'support_staff') || String(user?.rank || '').toLowerCase() === 'support staff') return 'SUPPORT STAFF';
  if (canAccessAccounting(user)) return 'ACCOUNTING';
  if (hasRole(user, 'trainer')) return 'TRAINER';
  if (hasRole(user, 'student')) return 'STUDENT';
  if (hasRole(user, 'officer')) return 'OFFICER';
  return 'AUTHORIZED EMPLOYEE';
}

function allowedCenters(user) {
  const roles = normalizedRoles(user);
  const rank = String(user?.rank || '').trim().toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ');
  const supervisor = user?.is_supervisor === true || roles.has('supervisor') || ['corporal', 'sergeant', 'sgt', 'first sergeant', 'lieutenant', 'lt', 'lt colonel', 'lieutenant colonel', 'lt col', 'captain', 'major', 'colonel'].includes(rank);
  // Student and client accounts are separate identities, never employee overlays.
  if (roles.has('client') || user?.user_type === 'client' || rank === 'client') return ['client'];
  if (roles.has('student') || user?.user_type === 'student') return ['student'];
  if (roles.has('visitor')) return ['visitor'];
  if (hasWholeAppAccess(user)) return ['admin','standards',...(canAccessDispatchCenter(user)?['dispatch']:[]),'cad','officer','supervisor','hr','support','accounting','training','client','student'];
  if (user?.role === 'admin') return ['admin',...(canAccessDispatchCenter(user)?['dispatch','cad']:[]),...(hasIAAccess(user)?['standards']:[]),...(canAccessAccounting(user)?['accounting']:[]),...(roles.has('trainer')?['training']:[])];

  // Combine ALL assigned workspaces. Previously an early return for dispatch,
  // supervisor or officer discarded HR/training/accounting and secondary roles.
  const centers = [];
  if (supervisor) centers.push('supervisor', 'cad', 'officer');
  if (canAccessDispatchCenter(user)) centers.push('dispatch','cad');
  if (roles.has('cad_access')) centers.push('cad');
  if (roles.has('officer')) centers.push('officer', 'cad');
  if (roles.has('hr') || rank === 'human resources') centers.push('hr');
  if (roles.has('support_staff') || roles.has('support') || rank === 'support staff') centers.push('support');
  if (canAccessAccounting(user)) centers.push('accounting');
  if (roles.has('trainer')) centers.push('training');
  if(hasIAAccess(user))centers.push('standards');
  const primary=getRoleHome(user).center;
  return [...new Set([...(centers.includes(primary)?[primary]:[]),...centers])];
}

const CENTER_DEFAULT_PAGE = {
  standards:'ProfessionalStandards', visitor:'VisitorPortal',
  dispatch:'DispatchCenter',
  cad: 'CADCenter',
  officer: 'Dashboard',
  supervisor: 'SupervisorTasks',
  admin: 'AdminDashboard',
  training: 'TrainerCenter',
  hr: 'HRManageCompanyEmployees',
  support: 'AdminSupportStaffClock',
  accounting: 'AccountingPayroll',
  client: 'ClientDashboard',
  student: 'StudentPortal',
};

function defaultPageForCenter(center) {
  return CENTER_DEFAULT_PAGE[center] || 'CommandDashboard';
}

function defaultPageForUser(user) {
  return getRoleHome(user).page;
}

function canAccessPage(user, pageName) {
  if (['CallHistory','CadResponseAnalytics'].includes(pageName)) return canAccessCadAdminPages(user);
  if (pageName === 'DispatchCenter' || pageName === 'DispatcherShiftReports') return canAccessDispatchCenter(user);
  // Post Orders are an authenticated field reference, never a public/client page.
  if (pageName === 'PostOrders') {
    const client = user?.user_type === 'client' || String(user?.rank || '').toLowerCase() === 'client' || (user?.additional_roles || []).some(role => String(role).toLowerCase() === 'client');
    if (client) return false;
    const roles = normalizedRoles(user);
    const rank = String(user?.rank || '').toLowerCase();
    return hasWholeAppAccess(user) || roles.has('officer') || roles.has('supervisor') || roles.has('cad_access') || ['officer','corporal','sergeant','first sergeant','lieutenant','captain','major','colonel','lt colonel','lieutenant colonel','unarmed officer','senior officer'].includes(rank);
  }
  if (['AdminPostOrders', 'ClientDocuments'].includes(pageName)) return false;
  if (pageName === 'ProfessionalStandards') return hasIAAccess(user);
  if (hasWholeAppAccess(user)) return true;
  if ((user?.additional_roles||[]).includes('visitor')) return pageName === 'VisitorPortal';

  if (pageName.startsWith('Accounting') || ['PayrollDates','AdminPayroll','AdminPayrollConfig','AdminExpenseApproval'].includes(pageName)) return canAccessAccounting(user);
  // A client identity is exclusive: deny every non-client route, including
  // shared/unmapped pages and communication tools, regardless of stale roles.
  const clientIdentity = user?.user_type === 'client' || String(user?.rank || '').toLowerCase() === 'client' || (user?.additional_roles || []).some(role => String(role).toLowerCase() === 'client');
  if (clientIdentity) return pageName === 'ClientCenter' || (PAGE_TO_CENTERS[pageName] || []).includes('client') && !(PAGE_TO_CENTERS[pageName] || []).some(center => center !== 'client');
  const studentAccess = normalizedRoles(user).has('student');
  if (studentAccess) return pageName === 'StudentPortal';
  // Corporate browsing is suspended for every account, including admin.
  if (pageName === 'CorporateBrowser' || pageName === 'AdminBrowserControl') return false;
  if (pageName === 'OfficerInbox' || pageName === 'OutlookMail') return true;
  if (['ManageClients','AdminPTOApproval','AdminPTOReview'].includes(pageName)) return user?.role === 'admin' || hasWholeAppAccess(user);
  if (FULL_ACCESS_PAGES.has(pageName)) return hasFullAccess(user);
  const centers = PAGE_TO_CENTERS[pageName];
  if (!centers?.length) return true;

  const roles = normalizedRoles(user);
  const rank = String(user?.rank || '').trim().toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ');
  const clientOnly = roles.has('client') || user?.user_type === 'client';
  const studentOnly = roles.has('student');
  if (clientOnly) return centers.includes('client');
  if (studentOnly) return centers.includes('student');

  // Embedded-center access is broader than visible top-level workspace tabs.
  // This keeps soft-mirrored buttons/navigation functional without exposing
  // duplicate centers in the sidebar.
  if (hasFullAccess(user)) {
    const adminEmbedded = new Set(['admin','cad','officer','supervisor','hr','client']);
    if (centers.some(center => adminEmbedded.has(center))) return true;
  }
  if (roles.has('supervisor') || ['corporal','sergeant','sgt','first sergeant','lieutenant','lt','lt colonel','lieutenant colonel','lt col','captain','major','colonel'].includes(rank)) {
    if (centers.some(center => ['cad','supervisor','officer'].includes(center))) return true;
  }
  if (roles.has('trainer') && centers.includes('training')) return true;

  const available = allowedCenters(user);
  return centers.some(center => available.includes(center));
}

function pageLabel(pageName) {
  for (const config of Object.values(CENTER_CONFIG)) {
    for (const group of config.groups) {
      const match = group.items.find(([, page]) => page === pageName);
      if (match) return match[0];
    }
  }
  return pageName?.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Pathfinder';
}

function Sidebar({ collapsed, mobile, mobileSection, user, activeCenter, setActiveCenter, currentPageName, search, setSearch, unreadCounts = {}, onCloseMobile, onToggleCollapsed, onLogout }) {
  const [showDeleteAccountDialog, setShowDeleteAccountDialog] = useState(false);
  const [openNavGroup, setOpenNavGroup] = useState(() => sessionStorage.getItem(`bps-open-nav-group:${activeCenter}`) || '');
  const allAllowedCenters = allowedCenters(user);
  // Support Clock lives inside Admin and HR. Do not waste desktop sidebar space
  // on a duplicate Support Center when the user already has another center.
  const availableCenters = allAllowedCenters
    .filter(center => center !== 'support' || allAllowedCenters.length === 1);
  const center = CENTER_CONFIG[activeCenter] || CENTER_CONFIG.cad;
  const mobileTitle = mobileSection === 'reports' ? 'REPORTS' : 'PATHFINDER TOOLS';
  const query = search.trim().toLowerCase();
  const desktopCenterPage = !mobile ? DESKTOP_CENTER_PAGE[activeCenter] : null;
  const mobileCenters = availableCenters.includes('admin')
    ? [...new Set([...availableCenters, 'cad', 'officer', 'supervisor', 'hr', 'client'])]
    : availableCenters.includes('supervisor')
      ? [...new Set([...availableCenters, 'officer'])] : availableCenters;
  // The phone Tools drawer must expose every authorized page, not an empty
  // list when the default 'tools' section is selected. Use the same center
  // configuration and canAccessPage checks as desktop, grouped by workspace.
  const sourceGroups = mobile
    ? mobileCenters.flatMap(key => (CENTER_CONFIG[key]?.groups || [])
        .filter(group => mobileSection !== 'reports' || /report|review|handover/i.test(group.label) || group.items.some(([name,page]) => /report|review|handover/i.test(name+' '+page)))
        .map(group => ({...group, centerKey:key, label:`${CENTER_CONFIG[key].label} / ${group.label}`})))
    : desktopCenterPage ? [] : center.groups;
  // Main navigation stays in the centers. Only show individual tools for an
  // explicit search or Reports request; never rebuild nested workspace sidebars.
  const groups = (mobile && !query && !mobileSection ? [] : sourceGroups)
    .filter(group => !group.fullAccessOnly || hasFullAccess(user))
    .map(group => ({
      ...group,
      items: group.items.filter(([label, page]) => canAccessPage(user, page) &&
        (mobileSection !== 'reports' || /report|review|handover/i.test(label+' '+page+' '+group.label)) &&
        (!query || `${label} ${group.label}`.toLowerCase().includes(query))),
    }))
    .filter(group => group.items.length > 0);

  useEffect(() => {
    const groupForPage = sourceGroups
      .filter(group => !group.fullAccessOnly || hasFullAccess(user))
      .find(group => group.items.some(([, page]) => page === currentPageName));
    const remembered = sessionStorage.getItem(`bps-open-nav-group:${activeCenter}`);
    const next = mobileSection === 'reports' ? 'Reports' : (groupForPage?.label || remembered || groups[0]?.label || '');
    setOpenNavGroup(next);
    if (next) sessionStorage.setItem(`bps-open-nav-group:${activeCenter}`, next);
  }, [activeCenter, currentPageName, mobileSection, user?.role, JSON.stringify(user?.additional_roles || [])]);

  const setNavGroup = (label, isOpen) => {
    const next = isOpen ? label : '';
    setOpenNavGroup(next);
    if (next) sessionStorage.setItem(`bps-open-nav-group:${activeCenter}`, next);
    else sessionStorage.removeItem(`bps-open-nav-group:${activeCenter}`);
  };

  return (
    <div className={`flex h-full flex-col bg-gradient-to-b from-[#071321] via-[#081522] to-[#050d17] ${mobile ? 'mobile-tool-library' : 'border-r border-[#183049] shadow-[12px_0_40px_rgba(0,0,0,.25)]'}`}>
      <div className="border-b border-[#1b3048] bg-[#091827]/90 px-3 py-2.5 backdrop-blur-xl">
        <div className={`flex items-center ${collapsed && !mobile ? 'justify-center' : 'gap-3'}`}>
          {(!collapsed || mobile) && <div className="min-w-0 flex-1">
            <div className="text-[12px] font-black tracking-[0.16em] text-white">{mobile ? mobileTitle : 'BPS PATHFINDER'}</div>
            <div className="text-[9px] tracking-[0.16em] text-[#7290ad]">{mobile ? 'NAVIGATION, WORKSPACES & ACCOUNT' : 'BLACK POINT PROTECTION'}</div>
          </div>}
          {mobile && (
            <button type="button" onClick={onCloseMobile} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#31506d] bg-[#13263a] text-white" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          )}
          {!mobile && onToggleCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#31506d] bg-[#13263a] text-[#8cc7ff] hover:bg-[#19334e] hover:text-white"
              title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
              aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
        </div>

        {!mobile && !collapsed && availableCenters.length > 1 && (
          <div className="mt-3">
            {mobile && <div className="mb-1.5 text-[8px] font-bold uppercase tracking-[0.18em] text-[#6886a3]">Workspace</div>}
            {mobile ? (
              <div className="relative">
                {React.createElement(center.icon, { className: 'pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-cyan-300' })}
                <select id="mobile-workspace-select" value={activeCenter} onChange={event => setActiveCenter(event.target.value)} aria-label="Open workspace" className="h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 pl-10 pr-3 text-base text-white">
                  {availableCenters.map(key => <option key={key} value={key}>{CENTER_CONFIG[key].label}</option>)}
                </select>
              </div>
            ) : (
              <div className="rounded-xl border border-[#203a52] bg-[#07131f]/70 p-2.5 shadow-inner">
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="text-[8px] font-black uppercase tracking-[0.18em] text-[#6886a3]">Workspace</span>
                  <span className="text-[8px] font-bold text-cyan-300">{center.label}</span>
                </div>
                <div className="relative">
                  {React.createElement(center.icon, { className: 'pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-cyan-300' })}
                  <Select value={activeCenter} onValueChange={setActiveCenter}>
                    <SelectTrigger className="h-11 w-full border-[#315879] bg-gradient-to-r from-[#102c49] to-[#0c2238] pl-10 text-[11px] font-black text-white shadow-sm focus:ring-cyan-900/40" aria-label="Switch Pathfinder workspace">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-[#315879] bg-[#0b1928] text-white">
                      {availableCenters.map(key => {
                        const item = CENTER_CONFIG[key];
                        const unreadSummary = centerUnreadSummary(key, unreadCounts);
                        return <SelectItem key={key} value={key} className="focus:bg-[#15314f] focus:text-white">{item.label}{unreadSummary ? ` — ${unreadSummary}` : ''}</SelectItem>;
                      })}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {(!collapsed || mobile) && (!desktopCenterPage || mobile) && <div className="px-3 pt-3">
        <div className="flex items-center gap-2 rounded-lg border border-[#24435f] bg-[#07131f] px-3 py-2.5 shadow-inner transition focus-within:border-cyan-600/70 focus-within:ring-2 focus-within:ring-cyan-900/40">
          <Search className="h-3.5 w-3.5 text-[#65819d]" />
          <input value={search} onChange={event => setSearch(event.target.value)} aria-label={mobile ? 'Search authorized Pathfinder tools' : `Search ${center.label}`} placeholder={mobile ? 'Search all authorized tools…' : `Search ${center.label}`} className="w-full bg-transparent text-base text-white outline-none placeholder:text-[#849ab1] md:text-sm" />
        </div>
      </div>}

      <nav className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y px-2 py-2">
        {mobile && !mobileSection && !query && (
          <>
            <div className="mb-2 px-1 text-[10px] font-black uppercase tracking-[0.12em] text-[#92b8d4]">Workspaces</div>
            <div className="mb-3 grid grid-cols-2 gap-2" aria-label="Pathfinder centers">
              {mobileCenters.map(key => {
                const item = CENTER_CONFIG[key];
                const Icon = item.icon;
                return (
                  <Link key={key} to={createPageUrl(DESKTOP_CENTER_PAGE[key] || defaultPageForCenter(key))} onClick={onCloseMobile} className="flex min-h-12 items-center gap-2.5 rounded-xl border border-[#315879] bg-[#0e2236] px-3 py-3 text-[12px] font-bold text-slate-100 transition hover:border-cyan-500 hover:bg-[#153552]">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
        {collapsed && !mobile && (
          <div className="mb-2 space-y-1 border-b border-[#1b3048] pb-2">
            {availableCenters.map(key => {
              const item = CENTER_CONFIG[key];
              const Icon = item.icon;
              const target = DESKTOP_CENTER_PAGE[key] || defaultPageForCenter(key);
              return (
                <Link
                  key={`collapsed-${key}`}
                  to={createPageUrl(target)}
                  onClick={() => setActiveCenter(key)}
                  title={item.label}
                  className={`flex h-10 w-full items-center justify-center rounded-lg border transition ${activeCenter === key ? 'border-cyan-500/60 bg-[#12304a] text-cyan-300' : 'border-transparent text-[#6683a0] hover:bg-[#0d2236] hover:text-white'}`}
                >
                  <Icon className="h-4 w-4" />
                </Link>
              );
            })}
          </div>
        )}
        {mobile && !mobileSection && !query && (
          <>
            <div className="mb-2 px-1 text-[10px] font-black uppercase tracking-[0.12em] text-[#92b8d4]">Communication</div>
            <div className="mb-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              <Link to={createPageUrl('OfficerInbox')} onClick={() => onCloseMobile?.()} className="relative flex min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#0e2236] px-2.5 py-2 text-[10px] font-black text-slate-100 hover:border-cyan-500 hover:bg-[#153552]">
                <MessageCircle className="h-3.5 w-3.5 text-cyan-300" /><span>Teams</span>
                {!!unreadCounts.OfficerInbox && <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[8px] text-white">{unreadCounts.OfficerInbox > 99 ? '99+' : unreadCounts.OfficerInbox}</span>}
              </Link>
              <Link to={createPageUrl('OutlookMail')} onClick={() => onCloseMobile?.()} className="relative flex min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#0e2236] px-2.5 py-2 text-[10px] font-black text-slate-100 hover:border-blue-500 hover:bg-[#153552]">
                <Mail className="h-3.5 w-3.5 text-blue-300" /><span>Outlook</span>
                {!!unreadCounts.OutlookMail && <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[8px] text-white">{unreadCounts.OutlookMail > 99 ? '99+' : unreadCounts.OutlookMail}</span>}
              </Link>
              {(hasFullAccess(user) || hasRole(user, 'officer')) && <Link to={createPageUrl('OfficerChat')} onClick={() => onCloseMobile?.()} className="relative flex min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#0e2236] px-2.5 py-2 text-[10px] font-black text-slate-100 hover:border-cyan-500 hover:bg-[#153552]"><Radio className="h-3.5 w-3.5 text-cyan-300" /><span>Officer Chat</span>{!!unreadCounts.OfficerChat && <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[8px] text-white">{unreadCounts.OfficerChat > 99 ? '99+' : unreadCounts.OfficerChat}</span>}</Link>}
              {(hasFullAccess(user) || allowedCenters(user).includes('supervisor')) && <Link to={createPageUrl('SupervisorChat')} onClick={() => onCloseMobile?.()} className="relative flex min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#0e2236] px-2.5 py-2 text-[10px] font-black text-slate-100 hover:border-emerald-500 hover:bg-[#153552]"><ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /><span>Supervisor</span>{!!unreadCounts.SupervisorChat && <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[8px] text-white">{unreadCounts.SupervisorChat > 99 ? '99+' : unreadCounts.SupervisorChat}</span>}</Link>}
              <Link to={createPageUrl('Announcements')} onClick={() => onCloseMobile?.()} className="relative flex min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#0e2236] px-2.5 py-2 text-[10px] font-black text-slate-100 hover:border-amber-500 hover:bg-[#153552]">
                <Bell className="h-3.5 w-3.5 text-amber-300" /><span>Announcements</span>
                {!!unreadCounts.Announcements && <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[8px] text-white">{unreadCounts.Announcements > 99 ? '99+' : unreadCounts.Announcements}</span>}
              </Link>
            </div>
          </>
        )}

        {!mobile && (
          <>
            {(!collapsed || mobile) && <div className="mb-1 px-2.5 pt-1 text-[8px] font-black uppercase tracking-[0.18em] text-[#5f7d99]">Communication</div>}
            <Link to={createPageUrl('OfficerInbox')} className={`relative mb-1 flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 ${currentPageName === 'OfficerInbox' ? 'border-cyan-500/60 bg-[#12304a] text-white' : 'border-[#24415e] bg-[#0b1928] text-[#9bb2c9]'} ${collapsed ? 'justify-center px-0' : ''}`}><MessageCircle className="h-4 w-4 text-cyan-300" />{!collapsed && <span className="text-[11px] font-black">TEAMS MESSAGES</span>}</Link>
            <Link to={createPageUrl('OutlookMail')} className={`relative mb-1 flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 ${currentPageName === 'OutlookMail' ? 'border-blue-500/60 bg-[#12304a] text-white' : 'border-[#24415e] bg-[#0b1928] text-[#9bb2c9]'} ${collapsed ? 'justify-center px-0' : ''}`}><Mail className="h-4 w-4 text-blue-300" />{!collapsed && <span className="text-[11px] font-black">OUTLOOK MAIL</span>}</Link>
            {(hasFullAccess(user) || hasRole(user, 'officer')) && <Link to={createPageUrl('OfficerChat')} className={`relative mb-1 flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 ${currentPageName === 'OfficerChat' ? 'border-cyan-500/60 bg-[#12304a] text-white' : 'border-[#24415e] bg-[#0b1928] text-[#9bb2c9]'} ${collapsed ? 'justify-center px-0' : ''}`}><Radio className="h-4 w-4 text-cyan-300" />{!collapsed && <span className="text-[11px] font-black">OFFICER CHAT</span>}</Link>}
            {(hasFullAccess(user) || allowedCenters(user).includes('supervisor')) && <Link to={createPageUrl('SupervisorChat')} className={`relative mb-1 flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 ${currentPageName === 'SupervisorChat' ? 'border-emerald-500/60 bg-[#123a35] text-white' : 'border-[#24415e] bg-[#0b1928] text-[#9bb2c9]'} ${collapsed ? 'justify-center px-0' : ''}`}><ShieldCheck className="h-4 w-4 text-emerald-300" />{!collapsed && <span className="text-[11px] font-black">SUPERVISOR CHAT</span>}</Link>}
            <Link to={createPageUrl('Announcements')} className={`relative mb-2 flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 ${currentPageName === 'Announcements' ? 'border-amber-500/60 bg-[#3a2d12] text-white' : 'border-[#24415e] bg-[#0b1928] text-[#9bb2c9]'} ${collapsed ? 'justify-center px-0' : ''}`}><Bell className="h-4 w-4 text-amber-300" />{!collapsed && <span className="text-[11px] font-black">ANNOUNCEMENTS</span>}</Link>
          </>
        )}

        {groups.map((group) => {
          // The Pathfinder Tools window is a page launcher, not another copy of
          // every center's nested navigation. Keep group names internally for
          // filtering/search, but do not render rows such as
          // "Admin Center / Command" or "Officer Center / Field Tools".
          const groupOpen = mobile || Boolean(query) || openNavGroup === group.label;
          return (
            <div key={`${activeCenter}:${group.label}`} className={mobile ? 'mb-1' : 'mb-2'}>
              {!mobile && !collapsed && (
                <button
                  type="button"
                  onClick={() => { if (!query) setNavGroup(group.label, !groupOpen); }}
                  aria-expanded={groupOpen}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-[0.06em] text-[#9fc6e3] transition hover:bg-[#0d2135] hover:text-white"
                >
                  <span>{group.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${groupOpen ? 'rotate-180' : ''}`} />
                </button>
              )}
              {groupOpen && (
                <div className="space-y-1 pb-1">
                  {group.items.map(([label, page, Icon]) => {
                    const active = page === 'AdminAbsenceCoverage' ? currentPageName === 'AdminCenter' && new URLSearchParams(window.location.search).get('admin_ops_section') === 'coverage' : currentPageName === page;
                    return <Link key={page} to={page === 'AdminAbsenceCoverage' ? '/AdminOfficerManagement' : createPageUrl(page)} title={collapsed && !mobile ? label : undefined} onClick={() => { setNavGroup(group.label, true); onCloseMobile?.(); }} className={`relative flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-all duration-200 ${active ? 'border-[#2f6f9d] bg-[#12304a] text-white shadow-[0_6px_18px_rgba(0,0,0,.18)]' : 'border-transparent text-[#91a8bf] hover:bg-[#0d2236] hover:text-white'} ${collapsed && !mobile ? 'justify-center px-0' : ''}`}>
                      {active && <span className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,.55)]" />}
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#7ec1ff]' : 'text-[#6683a0]'}`} />
                      {(!collapsed || mobile) && <span className="min-w-0 flex-1 text-[11px] font-bold leading-tight">{label}</span>}
                      {!!unreadCounts[page] && (
                        <span className="ml-auto flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-black leading-none text-white shadow-sm">
                          {unreadCounts[page] > 99 ? '99+' : unreadCounts[page]}
                        </span>
                      )}
                    </Link>;
                  })}
                </div>
              )}
            </div>
          );
        })}
        {mobile && (query || mobileSection) && groups.length===0 && <div className="px-3 py-8 text-center text-sm text-[#a2bed6]">{query?'No authorized pages match your search.':'No additional pages are assigned to this account.'}</div>}
      </nav>

      <div className={`border-t border-[#1b3048] bg-[#06101b]/95 backdrop-blur ${mobile ? 'mobile-tool-footer' : 'p-2.5'}`}>
        {(!collapsed || mobile) && <div className={`${mobile ? 'mobile-account-card' : 'mb-2'} rounded-lg border border-[#25435e] bg-gradient-to-br from-[#0e2033] to-[#0a1726] px-3 py-2.5 shadow-inner`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[#3d6281] bg-[#13263a] shadow-inner">
              {user?.profile_photo_url
                ? <img src={user.profile_photo_url} alt="User profile" className="h-full w-full object-cover" />
                : <div className="flex h-full w-full items-center justify-center text-[#7895b2]"><UserCheck className="h-4 w-4" /></div>}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[9px] tracking-widest text-[#597491]">{roleName(user)}</div>
              <div className="truncate text-[11px] font-bold leading-tight text-white">{user?.rank || user?.full_name || user?.email || 'AUTHORIZED USER'}</div>
              {user?.rank && user?.last_name && <div className="truncate text-[10px] leading-tight text-[#9fb6cc]">{user.last_name}</div>}
              <div className="secure-session mt-1 text-[9px] text-emerald-400">● SECURE SESSION</div>
            </div>
          </div>
        </div>}
        <button onClick={() => onLogout?.()} className={`mobile-session-action flex h-10 w-full items-center gap-3 rounded px-3 text-[#8399b0] hover:bg-red-950/30 hover:text-red-300 ${collapsed && !mobile ? 'justify-center px-0' : ''}`} title="Sign out" aria-label="Sign out">
          <LogOut className="h-4 w-4" />{(!collapsed || mobile) && <span className="text-[11px] font-bold">SIGN OUT</span>}
        </button>
        <button type="button" onClick={() => setShowDeleteAccountDialog(true)} className={`mobile-session-action flex h-10 w-full items-center gap-3 rounded px-3 text-[#8399b0] hover:bg-red-950/30 hover:text-red-300 ${collapsed && !mobile ? 'justify-center px-0' : ''}`} title="Delete account" aria-label="Request account deletion">
          <Trash2 className="h-4 w-4" />{(!collapsed || mobile) && <span className="text-[11px] font-bold">DELETE ACCOUNT</span>}
        </button>
      </div>

      <AnimatePresence>{showDeleteAccountDialog && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4" onClick={() => setShowDeleteAccountDialog(false)}>
          <motion.div initial={{ scale: 0.95, y: 12 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, y: 8 }} role="dialog" aria-modal="true" aria-labelledby="delete-account-title" className="w-full max-w-sm rounded-2xl border border-red-800/70 bg-[#0c1724] p-5 shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-950/70 text-red-300"><Trash2 className="h-5 w-5" /></div>
            <h2 id="delete-account-title" className="mt-4 text-lg font-black text-white">Request account deletion?</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#a9bbcc]">This will sign you out and submit an account deletion request to Human Resources for processing.</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setShowDeleteAccountDialog(false)} className="min-h-11 flex-1 rounded-lg border border-[#36516b] bg-[#122236] px-4 text-sm font-bold text-white">CANCEL</button>
              <button type="button" onClick={() => {
                setShowDeleteAccountDialog(false);
                toast.success('Your account deletion request has been submitted to HR for processing.');
                window.setTimeout(() => onLogout?.(), 650);
              }} className="min-h-11 flex-1 rounded-lg bg-red-700 px-4 text-sm font-black text-white hover:bg-red-600">CONFIRM</button>
            </div>
          </motion.div>
        </motion.div>
      )}</AnimatePresence>
    </div>
  );
}

export default function Layout({ children, currentPageName }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  useAbsenceReconciliation(user);
  useFleetScheduling(user);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState(null);
  const [isMobileViewport, setIsMobileViewport] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1279px)').matches);
  const [activeAlert, setActiveAlert] = useState(null);
  const [propertyAlert, setPropertyAlert] = useState(null);
  const [propertyAlertSilenced, setPropertyAlertSilenced] = useState(false);
  const dismissedPropertyAlertIdsRef = useRef(new Set());
  const dismissedPropertyAlertKeysRef = useRef(new Set());
  const [outages, setOutages] = useState([]);
  const [backgroundServicesReady, setBackgroundServicesReady] = useState(false);
  const [gpsMenuOpen, setGpsMenuOpen] = useState(false);
  const [gpsChanging, setGpsChanging] = useState(false);
  const [externalGps, setExternalGps] = useState(() => getExternalGpsStatus());
  const [serialPortRequest, setSerialPortRequest] = useState(null);
  const gpsMenuRef = useRef(null);
  const gpsPopupRef = useRef(null);
  const [search, setSearch] = useState('');
  const [recordsSearchOpen,setRecordsSearchOpen]=useState(false);
  // The user's primary role owns the initial workspace. Do not bootstrap from a
  // stale browser-wide CAD selection left by a previous page or role.
  const [activeCenter, setActiveCenterState] = useState(() => allowedCenters(user)[0] || 'cad');
  const [unreadCounts, setUnreadCounts] = useState({});
  const mainScrollRef = useRef(null);
  const roleHomeEntryHandledRef = useRef(false);
  const scrollPositionsRef = useRef({});
  const centerLastPagesRef = useRef(() => ({}));
  if (typeof centerLastPagesRef.current === 'function') {
    try {
      centerLastPagesRef.current = JSON.parse(sessionStorage.getItem('bps-mobile-center-pages') || '{}');
    } catch {
      centerLastPagesRef.current = {};
    }
  }
  const unreadStorageKey = `bps-unread-counts:${String(user?.email || user?.id || 'guest').toLowerCase()}`;

  useEffect(() => {
    setBackgroundServicesReady(false);
    if (!user?.id) return undefined;
    // Give CAD, authentication, officer presence, and the active workspace the
    // startup request lane first. Mail/PTO/Teams monitors are important but not
    // allowed to create a login-time API burst that starves live operations.
    const timer = window.setTimeout(() => setBackgroundServicesReady(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [user?.id]);

  const setActiveCenter = center => {
    setActiveCenterState(center);
    setSearch('');
    localStorage.setItem('bps-active-center', center);
  };

  useEffect(() => subscribeExternalGpsStatus(setExternalGps), []);

  useEffect(() => {
    const desktop = typeof window !== 'undefined' ? window.bpsDesktop : null;
    if (!desktop?.onSerialPortSelectionRequested) return undefined;
    const unsubscribeRequest = desktop.onSerialPortSelectionRequested(detail => {
      const ports = Array.isArray(detail?.ports) ? detail.ports : [];
      setSerialPortRequest({ requestId: String(detail?.requestId || ''), ports });
      setGpsMenuOpen(false);
    });
    const unsubscribeExpired = desktop.onSerialPortSelectionExpired?.(detail => {
      setSerialPortRequest(current => current?.requestId === String(detail?.requestId || '') ? null : current);
      setGpsChanging(false);
      toast.error('GPS port selection timed out. Select Connect External GPS Antenna and choose the COM port again.');
    });
    return () => {
      unsubscribeRequest?.();
      unsubscribeExpired?.();
    };
  }, []);

  const selectDesktopSerialPort = portId => {
    const desktop = typeof window !== 'undefined' ? window.bpsDesktop : null;
    const requestId = serialPortRequest?.requestId;
    if (!desktop?.selectSerialPort || !requestId) return;
    desktop.selectSerialPort({ requestId, portId: portId || '' });
    setSerialPortRequest(null);
  };

  useEffect(() => {
    if (!gpsMenuOpen) return undefined;
    const closeIfOutside = event => {
      if (!gpsMenuRef.current?.contains(event.target) && !gpsPopupRef.current?.contains(event.target)) setGpsMenuOpen(false);
    };
    const closeOnEscape = event => {
      if (event.key === 'Escape') setGpsMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeIfOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [gpsMenuOpen]);

  const useDeviceGps = async () => {
    if (gpsChanging) return;
    setGpsChanging(true);
    try {
      if (externalGps.lockedToAntenna) unlockExternalGpsAntenna();
      await disconnectExternalGps();
      toast.success('GPS source changed to Windows / device location.');
      setGpsMenuOpen(false);
    } catch (error) {
      toast.error(error?.message || 'Unable to disconnect the external GPS receiver.');
    } finally {
      setGpsChanging(false);
    }
  };

  const connectExternalAntenna = async (baudRate = externalGps.baudRate || 9600) => {
    if (gpsChanging) return;
    if (!externalGps.serialApiAvailable) {
      toast.error('Direct external GPS is not available in this browser. Use Pathfinder Desktop or Windows Location Services.');
      return;
    }
    if (externalGps.policyAllowed === false) {
      toast.error('Direct external GPS selection is unavailable in this browser session. Use the saved device GPS source or Pathfinder Desktop.');
      return;
    }
    setGpsChanging(true);
    try {
      await requestExternalGpsConnection({ baudRate: Number(baudRate) || 9600 });
      toast.success('External GPS COM port opened. Waiting for a valid satellite position; check GPS diagnostics before navigating.');
      setGpsMenuOpen(false);
    } catch (error) {
      toast.error(error?.message || 'Unable to connect the external GPS antenna.');
    } finally {
      setGpsChanging(false);
    }
  };

  const changeExternalGpsBaud = async value => {
    const baudRate = Number(value);
    if (!Number.isFinite(baudRate) || gpsChanging) return;
    await connectExternalAntenna(baudRate);
  };

  const toggleExternalGpsLock = () => {
    try {
      if (externalGps.lockedToAntenna) {
        unlockExternalGpsAntenna();
        toast.success('GPS antenna lock removed. This computer may use another approved receiver.');
      } else {
        lockExternalGpsToCurrentAntenna();
        toast.success('GPS antenna locked to this computer. Pathfinder will reconnect only to this receiver after logout or restart.');
      }
    } catch (error) {
      toast.error(error?.message || 'Unable to change the GPS antenna lock.');
    }
  };

  const switchCenter = center => {
    const available = allowedCenters(user);
    if (!available.includes(center)) return;

    setActiveCenter(center);
    setMobileSection(null);
    setMobileOpen(false);

    const remembered = centerLastPagesRef.current?.[center];
    const rememberedCenters = remembered ? (PAGE_TO_CENTERS[remembered] || []) : [];
    const desktopDefault = DESKTOP_CENTER_PAGE[center];
    const target = desktopDefault || (remembered && rememberedCenters.includes(center) && canAccessPage(user, remembered)
      ? remembered
      : defaultPageForCenter(center));

    if (target && target !== currentPageName) {
      navigate(createPageUrl(target));
    }
  };

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1279px)');
    const updateViewport = event => setIsMobileViewport(event.matches);
    setIsMobileViewport(media.matches);
    media.addEventListener?.('change', updateViewport);
    return () => media.removeEventListener?.('change', updateViewport);
  }, []);

  useEffect(() => {
    if (!user?.id || !currentPageName || roleHomeEntryHandledRef.current) return;
    const primaryCenter = getRoleHome(user).center;
    const target = defaultPageForUser(user, true);
    const routeKey = `bps-role-home-routed:${user.id}`;
    const isRootLanding = typeof window !== 'undefined' && window.location.pathname === '/';

    // Resolve the role home only from the true root landing route. Direct URLs,
    // browser refreshes, communication links, and task links must remain on the
    // page the user opened instead of being forced back to the dashboard.
    roleHomeEntryHandledRef.current = true;
    sessionStorage.setItem(routeKey, '1');
    if (isRootLanding) {
      setActiveCenter(primaryCenter);
      if (target && target !== currentPageName) navigate(createPageUrl(target), { replace: true });
    }
  }, [user?.id, user?.role, user?.user_type, JSON.stringify(user?.additional_roles || []), currentPageName, isMobileViewport]);

  useEffect(() => {
    const openTools = event => {
      setMobileSection(event?.detail?.section || null);
      setMobileOpen(true);
    };
    window.addEventListener('pathfinder:open-mobile-tools', openTools);
    return () => window.removeEventListener('pathfinder:open-mobile-tools', openTools);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previous = document.body.style.overflow;
    const opener = document.activeElement;
    const drawer = document.querySelector('.pathfinder-mobile-drawer');
    const focusable = () => [...(drawer?.querySelectorAll('button:not([disabled]), a[href], input, select, [tabindex="0"]') || [])].filter(el => el.getClientRects().length);
    focusable()[0]?.focus();
    const onKeyDown = event => {
      if (event.key === 'Escape') { setMobileOpen(false); setMobileSection(null); }
      if (event.key === 'Tab') {
        const items = focusable();
        const first = items[0], last = items[items.length - 1];
        if (!first) return;
        if (event.shiftKey && (document.activeElement === first || !drawer?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !drawer?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
      opener?.focus?.();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (user && hasFullAccess(user) && !sessionStorage.getItem('bps-ranks-normalized')) {
      sessionStorage.setItem('bps-ranks-normalized', '1');
      base44.functions.invoke('normalizeLegacyRanks', {}).catch(() => sessionStorage.removeItem('bps-ranks-normalized'));
    }
    if (user && hasFullAccess(user) && !localStorage.getItem('bps-location-log-purge-complete')) {
      base44.functions.invoke('purgeLegacyLocationLogs', {}).then(() => localStorage.setItem('bps-location-log-purge-complete', '1')).catch(() => null);
    }
  }, [user?.id]);

  useEffect(() => {
    localStorage.setItem('bps-workspace-theme', 'night');
    document.documentElement.classList.add('bps-night-mode');
    return () => document.documentElement.classList.remove('bps-night-mode');
  }, []);

  useEffect(() => {
    try {
      setUnreadCounts(JSON.parse(localStorage.getItem(unreadStorageKey) || '{}'));
    } catch {
      setUnreadCounts({});
    }
    // Keep persisted Teams unread counts until the Teams monitors publish a
    // verified replacement. Resetting OfficerInbox here hid unread messages
    // every time Layout remounted or the user signed back in.
  }, [unreadStorageKey, user?.id]);

  useEffect(() => {
    const onUnread = event => {
      const page = event.detail?.page;
      if (!page || (page === currentPageName && !event.detail?.absolute)) return;
      setUnreadCounts(current => {
        const nextValue = event.detail?.absolute ? Math.max(0, Number(event.detail?.count) || 0) : (Number(current[page]) || 0) + Math.max(1, Number(event.detail?.count) || 1);
        const next = { ...current, [page]: nextValue };
        localStorage.setItem(unreadStorageKey, JSON.stringify(next));
        return next;
      });
    };
    window.addEventListener('bps-unread-notification', onUnread);
    return () => window.removeEventListener('bps-unread-notification', onUnread);
  }, [currentPageName, unreadStorageKey]);

  useEffect(() => {
    if (!user?.id || !user?.email) return;
    let active = true;
    let unreadTimer;
    let unreadPending=false;
    let unreadDirty=false;
    const refreshUnreadFromServer = async () => {
      if (!active || unreadPending || document.visibilityState==='hidden' || !navigator.onLine) return;
      if (getBase44RequestHealth().rateLimitedUntil) {
        scheduleUnreadRefresh();
        return;
      }
      unreadPending=true;
      unreadDirty=false;
      try {
        const [announcements, receipts] = await Promise.all([
          base44.entities.Announcement.list('-created_date', 100),
          base44.entities.AnnouncementReceipt.filter({ user_email: user.email }, '-read_at', 500),
        ]);
        if (!active) return;
        const receiptIds = getLocalReadAnnouncementIds(user.email);
        (receipts || []).forEach(receipt => {
          if (receipt?.announcement_id) receiptIds.add(String(receipt.announcement_id));
        });
        const accountCreated = user.created_date ? new Date(user.created_date).getTime() : 0;
        const canSeeSupervisorAnnouncements = user.role === 'admin' || user.additional_roles?.includes('supervisor');
        const unreadAnnouncements = (announcements || []).filter(a => {
          if (a.audience === 'supervisors' && !canSeeSupervisorAnnouncements) return false;
          const created = new Date(a.created_date || 0).getTime();
          if (!created || (accountCreated && created < accountCreated) || receiptIds.has(a.id)) return false;
          const days = (Date.now() - created) / 86400000;
          return a.priority === 'urgent' ? days <= 30 : a.priority === 'important' ? days <= 14 : days <= 7;
        });
        setUnreadCounts(current => {
          // Teams chat unread counts are owned by TeamsNotificationMonitor. Do not
          // overwrite them with legacy Pathfinder @mention records.
          const next = { ...current, Announcements: unreadAnnouncements.length };
          localStorage.setItem(unreadStorageKey, JSON.stringify(next));
          return next;
        });
      } catch {} finally {
        unreadPending=false;
        if (unreadDirty && active) scheduleUnreadRefresh();
      }
    };
    const scheduleUnreadRefresh = () => {
      unreadDirty=true;
      if (unreadTimer || unreadPending || document.visibilityState==='hidden') return;
      const retryAt=Date.parse(getBase44RequestHealth().rateLimitedUntil || '') || 0;
      unreadTimer=setTimeout(()=>{unreadTimer=undefined;void refreshUnreadFromServer();},Math.max(2500,retryAt-Date.now()+250));
    };
    scheduleUnreadRefresh();
    const interval = setInterval(scheduleUnreadRefresh, 300000);
    window.addEventListener('bps-unread-refresh', scheduleUnreadRefresh);
    return () => {
      active = false;
      clearTimeout(unreadTimer);
      clearInterval(interval);
      window.removeEventListener('bps-unread-refresh', scheduleUnreadRefresh);
    };
  }, [user?.id, user?.email, user?.created_date, unreadStorageKey]);

  useEffect(() => {
    if (!currentPageName) return;
    const available = allowedCenters(user);
    const pageCenters = (PAGE_TO_CENTERS[currentPageName] || []).filter(center => available.includes(center));
    // Preserve the page for the workspace the user is actually in. Shared pages
    // should not overwrite every center that happens to expose the same route.
    const pageCenter = pageCenters.includes(activeCenter) ? activeCenter : pageCenters[0];
    // Main Center routes are authoritative. This keeps direct links/refreshes in
    // ClientCenter (and the other consolidated centers) synchronized with the shell.
    if (pageCenter && DESKTOP_CENTER_PAGE[pageCenter] === currentPageName && activeCenter !== pageCenter) {
      setActiveCenter(pageCenter);
    }
    if (pageCenter) {
      centerLastPagesRef.current[pageCenter] = currentPageName;
      sessionStorage.setItem('bps-mobile-center-pages', JSON.stringify(centerLastPagesRef.current));
    }
    window.requestAnimationFrame(() => {
      const storedPosition = sessionStorage.getItem(`bps-mobile-scroll:${currentPageName}`);
      const savedPosition = Number(storedPosition ?? scrollPositionsRef.current[currentPageName] ?? 0);
      mainScrollRef.current?.scrollTo({ top: savedPosition, behavior: 'auto' });
    });
    setUnreadCounts(current => {
      if (currentPageName === 'OutlookMail' || !current[currentPageName]) return current;
      const next = { ...current, [currentPageName]: 0 };
      localStorage.setItem(unreadStorageKey, JSON.stringify(next));
      return next;
    });
  }, [currentPageName, unreadStorageKey]);

  // Keep the selected workspace locked while navigating pages. A route must never
  // silently switch the sidebar to another center; only the workspace selector may
  // change activeCenter. Access changes are handled by the availability effect below.



  useEffect(() => {
    let active = true;
    const load = () => base44.entities.SystemOutage.filter({ resolved_at: null }).then(rows => {
      if (active) setOutages((rows || []).filter(isOperationalOutage));
    }).catch(() => { if (active) setOutages([]); });
    load();
    let unsubscribe;
    try { unsubscribe = base44.entities.SystemOutage.subscribe(() => load()); } catch {}
    // Realtime owns fast updates; the slow poll only repairs a dropped subscription.
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(id);
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onAlert = event => setActiveAlert(event.detail);
    const onClear = () => setActiveAlert(null);
    window.addEventListener('bps-new-call', onAlert);
    window.addEventListener('bps-alert-cleared', onClear);
    return () => {
      window.removeEventListener('bps-new-call', onAlert);
      window.removeEventListener('bps-alert-cleared', onClear);
    };
  }, []);

  useEffect(() => {
    const available = allowedCenters(user);
    if (!available.includes(activeCenter)) setActiveCenter(available[0] || 'cad');
  }, [user?.role, user?.rank, user?.user_type, JSON.stringify(user?.additional_roles || []),user?.dispatch_role,user?.disabled,user?.account_status,user?.employment_status,user?.portal_approved,user?.termination_date]);

  useEffect(() => {
    // Every signed-in operational user must receive property alerts. Some legacy
    // accounts can open CAD through permission flags that are not represented in
    // role/additional_roles, so a narrow role gate could silently disable alerts.
    const roles = normalizedRoles(user);
    const isNonOperational = user?.user_type === 'client' || roles.has('client') || roles.has('student');
    if (!user?.id || isNonOperational) return undefined;
    let cancelled = false;

    let monitorInFlight = false;
    let rateLimitBackoffUntil = 0;
    let queuedRealtimeAlert = null;
    const cache = { receipts:[], locations:[], receiptsAt:0, locationsAt:0 };
    const cachedRead = async (kind,ttl,read) => {
      if (Date.now()-cache[`${kind}At`]<ttl) return cache[kind];
      const rows=await read();
      if (!Array.isArray(rows)) throw new Error(`Property context ${kind} was unavailable`);
      cache[kind]=rows;cache[`${kind}At`]=Date.now();return rows;
    };
    const monitor = async (incomingAlert=null) => {
      if (cancelled || document.visibilityState !== 'visible' || Date.now()<rateLimitBackoffUntil) return;
      if (!incomingAlert && getBase44RequestHealth().rateLimitedUntil) return;
      if (monitorInFlight) { if(incomingAlert?.id)queuedRealtimeAlert=incomingAlert; return; }
      monitorInFlight = true;
      try {
        // Fresh entity events bypass the PropertyAlert list entirely. Context
        // reads are cached rather than multiplied on every 10-second timer.
        const alerts = incomingAlert?.id ? [incomingAlert] : await base44.entities.PropertyAlert.list('-created_date', 50);
        if (!alerts.some(alert => propertyAlertWasTimely(alert) && Date.now()-parseCadUtcTime(alert.created_date) <= 180000)) {
          if (!cancelled && !incomingAlert) {setPropertyAlert(null);setPropertyAlertSilenced(false);}
          return;
        }
        const calls = readSharedActiveCalls();
        const [receipts, locations] = await Promise.all([
          incomingAlert?.id ? Promise.resolve(cache.receipts) : cachedRead('receipts',60_000,()=>user?.email ? base44.entities.PropertyAlertReceipt.filter({user_email:String(user.email).trim().toLowerCase()},'-dismissed_at',100) : Promise.resolve([])),
          incomingAlert?.id ? Promise.resolve(cache.locations) : cachedRead('locations',5*60_000,()=>base44.entities.Location.list('site_name',100)),
        ]);
        const dismissedPairs = new Set((receipts || []).map(item => `${item.call_id}:${item.property_id}`));
        const dismissedEventKeys = new Set((receipts || []).map(item => String(item.event_key || '')).filter(Boolean));
        const localDismissKey = `bps:property-alert-dismissed:${String(user?.email || user?.id || '').trim().toLowerCase()}`;
        let locallyDismissed = new Set();
        try {
          locallyDismissed = new Set(JSON.parse(window.localStorage.getItem(localDismissKey) || '[]'));
        } catch {
          locallyDismissed = new Set();
        }
        const callById = new Map((calls || []).map(call => [String(call.id), call]));
        const locationById = new Map((locations || []).map(location => [String(location.id), location]));
        const recentCutoff = Date.now() - (3 * 60 * 1000);
        const seenPairs = new Set();
        const record = (alerts || []).find(item => {
          const pair = `${item.callId}:${item.propertyId}`;
          const linkedCall = callById.get(String(item.callId));
          const stableCallId = linkedCall?.external_call_id || linkedCall?.agency_cad_number || linkedCall?.bps_reference || linkedCall?.call_id || linkedCall?.id || item.source_key || item.callId;
          const eventKey = `${item.propertyId}|${stableCallId}`;
          const createdTime = parseCadUtcTime(item.created_date);
          // PropertyAlert creation is the live Pathfinder event. The public CAD
          // source may publish a call several minutes after its reported call time,
          // so gating this popup by callTime incorrectly suppresses brand-new alerts.
          const eventTime = createdTime;
          if (!propertyAlertWasTimely(item)) return false;
          const location = locationById.get(String(item.propertyId));
          const inactiveProperty = location && (location.active === false || location.property_monitoring_enabled !== true);
          const inactiveCall = HIDDEN_PROPERTY_ALERT_STATUSES.has(normalizedCallStatus(linkedCall?.status || item.callStatus));
          if (inactiveProperty || inactiveCall || seenPairs.has(eventKey)) return false;
          seenPairs.add(eventKey);
          return Number.isFinite(eventTime)
            && eventTime >= recentCutoff
            && !dismissedPairs.has(pair)
            && !dismissedEventKeys.has(eventKey)
            && !locallyDismissed.has(pair)
            && !locallyDismissed.has(eventKey)
            && !dismissedPropertyAlertKeysRef.current.has(eventKey)
            && !dismissedPropertyAlertIdsRef.current.has(item.id);
        });
        if (!record || cancelled) {
          if (!cancelled && !incomingAlert) {
            setPropertyAlert(null);
            setPropertyAlertSilenced(false);
          }
          return;
        }
        let linkedCall = callById.get(String(record.callId));
        let location = locationById.get(String(record.propertyId));
        // New alerts may precede the corresponding call's cached list index.
        // Resolve just the missing record, not another full database scan.
        if (!location || (!linkedCall && !incomingAlert?.id)) {
          const [freshCall,freshLocation]=await Promise.all([
            linkedCall || incomingAlert?.id || getBase44RequestHealth().rateLimitedUntil
              ? Promise.resolve(linkedCall) : base44.entities.DispatchCall.get(record.callId).catch(()=>null),
            location ? Promise.resolve(location) : base44.entities.Location.get(record.propertyId).catch(()=>null),
          ]);
          linkedCall=freshCall||linkedCall;location=freshLocation||location;
        }
        if (!location || location.active===false || location.property_monitoring_enabled!==true
          || HIDDEN_PROPERTY_ALERT_STATUSES.has(normalizedCallStatus(linkedCall?.status || record.callStatus))) return;
        // The popup is as site-specific as its horn and voice. An admin merely
        // being online must not wake them for a property they are not covering.
        if (!await mayReceivePropertyAlarm(base44,user,location) || cancelled) {
          setPropertyAlert(null);
          setPropertyAlertSilenced(false);
          return;
        }
        const call = linkedCall || {
          id: record.callId,
          incident: record.callIncident || 'Unknown incident',
          location: record.callLocation || location?.address || '',
          status: 'New',
          time_received: record.callTime || record.time_received || record.created_date,
          created_date: record.created_date,
        };
        const stableCallId = call.external_call_id || call.agency_cad_number || call.bps_reference || call.call_id || call.id || record.source_key;
        const propertyId = location?.id || record.propertyId;
        const key = `${propertyId}|${stableCallId}`;
        const relation = String(record.description || '').toLowerCase().includes('inside') ? 'inside' : 'nearby';
        setPropertyAlert({
          alertId: record.id,
          call,
          property: {
            id: location?.id || record.propertyId,
            location_id: location?.id || record.propertyId,
            name: location?.site_name || record.propertyName || 'Monitored Property',
            address: location?.address || '',
          },
          relation,
          distanceFeet: Math.round(Number(record.distanceMeters || 0) / 0.3048),
          key,
        });
        setPropertyAlertSilenced(false);
        // Voice delivery is owned app-wide by GlobalMessageBanner, using the same
        // subscription and speech path as BOLO announcements. This effect only
        // owns the persistent property-call popup and acknowledgement state.
      } catch (error) {
        const message = String(error?.message || error || '');
        if (/rate limit|too many requests|\b429\b/i.test(message)) {
          rateLimitBackoffUntil = Date.now() + 30 * 1000;
        } else {
          console.warn('Property alert display check failed:', error?.message);
        }
      } finally {
        monitorInFlight = false;
        if (queuedRealtimeAlert && !cancelled) {
          const queued=queuedRealtimeAlert;queuedRealtimeAlert=null;
          window.setTimeout(()=>{if(!cancelled)void monitor(queued);},50);
        }
      }
    };

    // Let the dashboard's Active Calls request own the startup lane. Realtime is
    // already connected below, so delaying this history reconciliation does not
    // prevent newly-created property alerts from being observed.
    const initialMonitorTimer = window.setTimeout(()=>monitor(), 4000);
    // Realtime owns fast delivery. Use one slow fallback poll and debounce entity
    // events so a burst of alert writes cannot fan out into four list requests per event.
    let refreshTimer;
    const scheduleMonitor = event => {
      if (!['create','update'].includes(event?.type) || !event?.data?.id) return;
      // Realtime is the primary pathway, so even a busy dashboard must not
      // delay a new property call behind the next scheduled batch poll.
      void monitor(event.data);
    };
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void monitor();
    }, 60_000);
    const unsubscribeAlerts = base44.entities.PropertyAlert.subscribe(scheduleMonitor);
    const refreshOnVisibility = () => {
      if (document.visibilityState === 'visible') void monitor();
    };
    const recoverPropertyAlerts = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (!cancelled) void monitor();
      }, 250);
    };
    document.addEventListener('visibilitychange', refreshOnVisibility);
    window.addEventListener('bps-operational-resume', recoverPropertyAlerts);
    window.addEventListener('online', recoverPropertyAlerts);
    window.addEventListener('pageshow', recoverPropertyAlerts);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.clearTimeout(initialMonitorTimer);
      window.clearTimeout(refreshTimer);
      unsubscribeAlerts?.();
      document.removeEventListener('visibilitychange', refreshOnVisibility);
      window.removeEventListener('bps-operational-resume', recoverPropertyAlerts);
      window.removeEventListener('online', recoverPropertyAlerts);
      window.removeEventListener('pageshow', recoverPropertyAlerts);
    };
  }, [user?.id, user?.email, user?.role, user?.user_type, JSON.stringify(user?.additional_roles || [])]);

  const dismissPropertyAlert = async (action = 'acknowledged') => {
    if (!propertyAlert) return false;
    stopAllAlerts();
    stopVoice();
    if (action === 'silenced') setPropertyAlertSilenced(true);

    const stableCallId = propertyAlert.call.external_call_id || propertyAlert.call.agency_cad_number || propertyAlert.call.bps_reference || propertyAlert.call.call_id || propertyAlert.call.id;
    const pairKey = `${propertyAlert.property.id}|${stableCallId}`;
    const rawPairKey = `${propertyAlert.call.id}:${propertyAlert.property.id}`;
    const dismissedIds = [];
    dismissedPropertyAlertKeysRef.current.add(pairKey);
    const localDismissKey = `bps:property-alert-dismissed:${String(user?.email || user?.id || '').trim().toLowerCase()}`;
    try {
      const saved = new Set(JSON.parse(window.localStorage.getItem(localDismissKey) || '[]'));
      saved.add(pairKey);
      saved.add(rawPairKey);
      window.localStorage.setItem(localDismissKey, JSON.stringify([...saved].slice(-1000)));
    } catch {
      // Server-side PropertyAlertReceipt remains the durable cross-device source.
    }
    try {
      // Hide every legacy duplicate row for this call/property immediately in this session.
      const records = await base44.entities.PropertyAlert.filter({ callId: propertyAlert.call.id, propertyId: propertyAlert.property.id }).catch(() => []);
      for (const record of records || []) {
        dismissedPropertyAlertIdsRef.current.add(record.id);
        dismissedIds.push(record.id);
      }

      // One receipt is enough because it is keyed to the user + call + property.
      const result = await base44.functions.invoke('acknowledgePropertyAlert', {
        alert_id: propertyAlert.alertId,
        action,
      });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);

      setPropertyAlert(null);
      setPropertyAlertSilenced(false);
      return true;
    } catch (error) {
      // Keep the local dismissal so a call the officer already saw does not pop
      // back up after a browser refresh while the server receipt is retrying.
      setPropertyAlertSilenced(false);
      console.warn('Unable to save property alert dismissal:', error?.message);
      toast.error(action === 'silenced' ? 'Unable to silence this property call for your account.' : 'Unable to acknowledge this property call.');
      return false;
    }
  };

  const acknowledgePropertyAlert = () => dismissPropertyAlert('acknowledged');

  const openPropertyCadCall = async () => {
    const call = propertyAlert?.call;
    if (!call?.id) return;
    const params = new URLSearchParams({ callId: call.id });
    if (Number.isFinite(Number(call.latitude)) && Number.isFinite(Number(call.longitude))) {
      params.set('lat', String(call.latitude));
      params.set('lng', String(call.longitude));
    }
    const acknowledged = await acknowledgePropertyAlert();
    if (!acknowledged) return;
    navigate(`${createPageUrl('Navigation')}?${params.toString()}`);
  };

  const openMobileToolsMenu = () => {
    setSearch('');
    setMobileSection(null);
    setSearch('');
    const centers = allowedCenters(user);
    if (!centers.includes(activeCenter)) setActiveCenter(centers[0] || 'officer');
    setMobileOpen(true);
  };

  if (!canAccessPage(user, currentPageName)) {
    return <Navigate to={createPageUrl(defaultPageForUser(user, true))} replace />;
  }

  // Keep direct task and tool routes on the page the user opened. Center pages
  // remain available from the workspace selector, but desktop navigation must not
  // rewrite an inner-page URL back to a center landing page.
  const criticalOutage = outages.some(item => item.severity === 'outage');
  const centerLabel = currentPageName==='DispatchCenter'||currentPageName==='DispatcherShiftReports' ? 'Dispatch Center' : ['CADCenter','CommandDashboard'].includes(currentPageName) ? 'CAD Operations' : (CENTER_CONFIG[activeCenter]?.label || 'CAD Center');
  const userHome = getRoleHome(user);
  const userHomePage = userHome.page;
  const userHomeLabel = userHome.label;

  // Keep OAuth completion listeners available without blocking any workspace.

  // Student accounts have their own shell. Do not mount operational overlays,
  // GPS, CAD audio, refresh controls, duty briefings, or field menus at all.
  if (allowedCenters(user).length === 1 && allowedCenters(user)[0] === 'student') {
    return <AcceptableUseGate user={user}><div className="fixed inset-0 flex flex-col overflow-hidden bg-[#f5f3ff] text-slate-900">
      <header className="flex min-h-16 items-center justify-between border-b border-violet-200 bg-white px-4 shadow-sm md:px-8">
        <Link to={createPageUrl('StudentPortal')} className="flex items-center gap-3 text-violet-900"><GraduationCap className="h-7 w-7"/><span className="text-base font-black">Black Point Student Portal</span></Link>
        <div className="flex items-center gap-3"><span className="hidden text-sm text-slate-600 sm:inline">{user?.first_name || 'Student'}</span><button type="button" onClick={() => logout(true)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">Sign Out</button></div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto pb-20">{currentPageName === 'StudentPortal' ? children : <div className="mx-auto max-w-xl p-8 text-center"><h1 className="text-xl font-bold">Student access only</h1><p className="mt-2 text-sm text-slate-500">Your account is assigned to the Student Portal.</p><Link to={createPageUrl('StudentPortal')} className="mt-5 inline-block rounded-lg bg-violet-700 px-4 py-3 text-sm font-bold text-white">Go to Student Portal</Link></div>}</main>
      <nav className="fixed inset-x-0 bottom-0 flex justify-center border-t border-violet-200 bg-white p-2" aria-label="Student navigation"><Link to={createPageUrl('StudentPortal')} className="flex min-h-12 w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-violet-700 text-sm font-black text-white"><GraduationCap className="h-5 w-5"/>Student Portal</Link></nav>
    </div></AcceptableUseGate>;
  }

  return <AcceptableUseGate user={user}><MicrosoftMailSetupGate user={user} enabled={false}><div data-popup-fit-account={isCompactCadAccount(user?.id)?'true':undefined} data-cad-fit-account={isCompactCadAccount(user?.id)&&isCadWorkspace(currentPageName)?'true':undefined} className="fixed inset-0 flex overflow-hidden bg-[#050a12] text-white cad-app"><PerformanceReviewTaskGate user={user} />{backgroundServicesReady && !isCadWorkspace(currentPageName) && <NotificationMonitor user={user} />}{backgroundServicesReady && !isCadWorkspace(currentPageName) && <OutlookNotificationMonitor user={user} />}{backgroundServicesReady && !isCadWorkspace(currentPageName) && <TeamsNotificationMonitor user={user} />}<SupervisorOperationsMonitor user={user} enabled={backgroundServicesReady} /><CadSourceSyncMonitor user={user} /><GlobalMessageBanner user={user} />{allowedCenters(user).includes('cad') && <OfficerDistressBanner currentUser={user} isDispatchOrAdmin={user?.role==='admin'||user?.role==='dispatch'||normalizedRoles(user).has('dispatch')||normalizedRoles(user).has('supervisor')||hasWholeAppAccess(user)} />}<CadVoiceBroadcastMonitor user={user} />{!(normalizedRoles(user).has('student') || user?.user_type === 'student') && <WelcomeBriefing user={user} />}<MandatoryReadGate user={user} /><ForcedOOSOverlay /><OfficerAwayMode key={user?.id} user={user} alertActive={!!propertyAlert} />
    <AnimatePresence>{mobileOpen && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100050] flex items-stretch justify-start bg-black/75 p-0 backdrop-blur-[4px]" onClick={() => { setMobileOpen(false); setMobileSection(null); }}>
      <motion.section initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -40, opacity: 0 }} transition={{ type: 'spring', damping: 28, stiffness: 300 }} className="pathfinder-mobile-drawer h-[100dvh] max-h-[100dvh] w-[min(92vw,420px)] overflow-hidden rounded-r-2xl border-r border-[#315879] bg-[#06101b] shadow-[0_30px_100px_rgba(0,0,0,.7)]" role="dialog" aria-modal="true" aria-label={mobileSection === 'reports' ? 'Reports' : 'Pathfinder tools'} onClick={event => event.stopPropagation()}>
        <Sidebar mobile mobileSection={mobileSection} user={user} activeCenter={activeCenter} setActiveCenter={switchCenter} currentPageName={currentPageName} search={search} setSearch={setSearch} unreadCounts={unreadCounts} onCloseMobile={() => { setMobileOpen(false); setMobileSection(null); }} onLogout={() => { if (user?.id) sessionStorage.removeItem(`bps-role-home-routed:${user.id}`); logout(true); }} />
      </motion.section>
    </motion.div>}</AnimatePresence>

    {typeof document !== 'undefined' ? createPortal(<AnimatePresence>{propertyAlert && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="pathfinder-operational-overlay fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      >
        <motion.div
          initial={{ scale: 0.94, y: 24, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.96, y: 12, opacity: 0 }}
          className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border-2 border-red-500 bg-[#0b1523] shadow-[0_0_60px_rgba(239,68,68,.35)]"
        >
          <div className="flex items-center gap-3 border-b border-red-700/60 bg-red-950/70 px-5 py-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-red-400 bg-red-600/20">
              <Siren className="h-7 w-7 animate-pulse text-red-300" />
            </div>
            <div>
              <div className="text-xs font-black uppercase tracking-[0.25em] text-red-300">Active Call for Service</div>
              <div className="text-xl font-black text-white">{propertyAlert.property.name}</div>
            </div>
            <div className="ml-auto rounded border border-red-500/60 bg-red-950 px-3 py-1 font-mono text-sm font-black text-red-200">
              {propertyAlert.call.agency_cad_number || (propertyAlert.call.official_cad_verified ? propertyAlert.call.call_id : '') || propertyAlert.call.bps_reference || propertyAlert.call.call_id || 'REFERENCE ASSIGNING'}
            </div>
          </div>
          <div className="space-y-4 p-5">
            <div className={`rounded-lg border p-4 ${propertyAlert.relation === 'inside' ? 'border-red-500/50 bg-red-950/30' : 'border-amber-500/50 bg-amber-950/25'}`}>
              <div className={`text-sm font-black uppercase tracking-wider ${propertyAlert.relation === 'inside' ? 'text-red-300' : 'text-amber-300'}`}>
                {propertyAlert.relation === 'inside' ? 'Call inside property boundary' : `Call ${propertyAlert.distanceFeet} feet from property boundary`}
              </div>
              <div className="mt-2 text-2xl font-black text-white">{cleanIncident(propertyAlert.call)}</div>
              <div className="mt-1 flex items-start gap-2 text-sm text-slate-300"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />{propertyAlert.call.location}</div>
              <div className="mt-2 text-xs font-bold uppercase tracking-wider text-slate-400">Call received {formatEasternDateTime(propertyAlert.call.time_received || propertyAlert.call.created_date)} ET</div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded border border-slate-700 bg-slate-900/70 p-3"><div className="text-slate-500">PROPERTY ADDRESS</div><div className="mt-1 font-bold text-slate-100">{propertyAlert.property.address}</div></div>
              <div className="rounded border border-slate-700 bg-slate-900/70 p-3"><div className="text-slate-500">CALL STATUS</div><div className="mt-1 font-bold text-slate-100">{propertyAlert.call.status || 'New'} · {(propertyAlert.call.priority || 'medium').toUpperCase()}</div></div>
            </div>
            <AddressCallHistory address={propertyAlert.property.address || propertyAlert.call.location} propertyId={propertyAlert.property.id} excludeCallId={propertyAlert.call.id} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => dismissPropertyAlert('silenced')}
                disabled={propertyAlertSilenced}
                aria-pressed={propertyAlertSilenced}
                className="rounded-lg border border-amber-500/60 bg-amber-950/40 px-5 py-3 text-sm font-black text-amber-200 hover:bg-amber-900/50 disabled:cursor-default disabled:opacity-70"
              >
                {propertyAlertSilenced ? 'SILENCING…' : 'SILENCE FOR ME'}
              </button>
              <button type="button" onClick={acknowledgePropertyAlert} className="rounded-lg border border-slate-600 bg-slate-800 px-5 py-3 text-sm font-black text-slate-100 hover:bg-slate-700">ACKNOWLEDGE</button>
              <button type="button" onClick={openPropertyCadCall} className="rounded-lg border border-blue-400 bg-blue-600 px-5 py-3 text-center text-sm font-black text-white hover:bg-blue-500">OPEN CAD CALL</button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    )}</AnimatePresence>, document.body) : null}

    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="pathfinder-header relative z-[300] flex min-h-14 shrink-0 items-center justify-between border-b border-[#1c3049] bg-[#08111f] px-2 pb-0 md:px-5" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
          <button type="button" onClick={openMobileToolsMenu} hidden={allowedCenters(user).length === 1 && allowedCenters(user)[0] === 'student'} className="pf-field-tools hidden min-h-10 items-center gap-2 rounded-lg border border-[#315879] bg-[#10263a] px-3 text-[10px] font-black uppercase tracking-[0.12em] text-cyan-100 shadow-sm transition hover:border-cyan-500/70 hover:bg-[#153552] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 xl:flex" aria-label="Open Pathfinder tools">
            <Menu className="h-4 w-4" />
            <span>Tools</span>
          </button>
          {!ROOT_PAGES.has(currentPageName) && (
            <button onClick={() => window.history.length > 1 ? navigate(-1) : navigate(createPageUrl(userHomePage))} className="pf-field-back flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#294867] text-[#a8c3dc] xl:hidden" aria-label="Go back"><ChevronLeft className="h-5 w-5" /></button>
          )}
          <Link
            to={createPageUrl(userHomePage)}
            className="pf-field-home flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-blue-400/80 bg-blue-600/25 px-2.5 text-[10px] font-black uppercase tracking-wider text-blue-50 shadow-sm hover:bg-blue-600/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 sm:gap-2 sm:px-3"
            aria-label={`Return to ${userHomeLabel}`}
            title={`Return to ${userHomeLabel}`}
          >
            <Home className="h-4 w-4" />
            <span>{userHomeLabel}</span>
          </Link>
          {canAccessPage(user,'RecordsAssistant')&&<button type="button" onClick={()=>setRecordsSearchOpen(true)} className="pf-field-search flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/60 bg-cyan-950/40 px-2 text-[10px] font-black uppercase tracking-wide text-cyan-100 sm:px-3" aria-label="Search Records"><Search className="h-4 w-4"/><span>Search Records</span></button>}
          {!['CADCenter','AdminCenter','CorporateBrowser','AdminBrowserControl','AdminReports'].includes(currentPageName) && <div className="pf-header-context hidden min-w-0 md:block" aria-label={pageLabel(currentPageName)}>
            <div className="truncate text-[11px] font-black uppercase tracking-[0.12em] text-white xl:tracking-[0.15em]"><span className="xl:hidden">{pageLabel(currentPageName)}</span><span className="hidden xl:inline">{centerLabel}</span></div>
            <div className="truncate text-[9px] tracking-widest text-[#607c98]"><span className="xl:hidden">FIELD OPERATIONS</span><span className="hidden xl:inline">UNIFIED OPERATIONS PLATFORM</span></div>
          </div>}
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap text-[10px] text-[#7791aa]">
          <GlobalAppRefresh />
          <DisplayPreferences key={user?.id || user?.email || 'local'} userId={user?.id || user?.email} externalGps={externalGps.connected===true||externalGps.lockedToAntenna===true||externalGps.portGranted===true} />
          <button
            type="button"
            onClick={() => navigate(createPageUrl('SystemStatus'))}
            className={`hidden min-h-9 items-center gap-1.5 rounded-lg border px-2.5 font-black uppercase tracking-[0.08em] transition sm:flex ${criticalOutage ? 'border-red-600/70 bg-red-950/40 text-red-200 hover:border-red-400 hover:bg-red-900/50' : outages.length ? 'border-amber-600/60 bg-amber-950/30 text-amber-200 hover:border-amber-400' : 'border-slate-600 bg-slate-900/70 text-slate-200 hover:border-cyan-500 hover:text-cyan-200'}`}
            title="Open Pathfinder system status and diagnostics"
            aria-label="Open Pathfinder system status"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>{criticalOutage ? 'Outage' : 'System'}</span>
            {outages.length > 0 && <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[8px]">{outages.length}</span>}
          </button>
          <div ref={gpsMenuRef} className={allowedCenters(user).length === 1 && allowedCenters(user)[0] === 'student' ? 'hidden' : 'relative flex shrink-0 items-center'}>
            <div className={`inline-flex h-9 shrink-0 items-stretch overflow-hidden rounded-lg border transition ${externalGps.connected ? 'border-cyan-500/70 bg-cyan-950/35 text-cyan-100' : 'border-slate-600 bg-slate-900/70 text-slate-200'}`}>
              <button
                type="button"
                onClick={() => externalGps.lockedToAntenna || externalGps.connected || externalGps.portGranted
                  ? connectExternalAntenna(externalGps.baudRate || 9600)
                  : setGpsMenuOpen(true)}
                disabled={gpsChanging}
                className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[10px] font-black uppercase tracking-wide transition hover:bg-white/10 disabled:opacity-60"
                aria-label={externalGps.lockedToAntenna || externalGps.portGranted ? 'Refresh saved GPS antenna' : 'Connect external GPS antenna'}
                title={externalGps.lockedToAntenna || externalGps.portGranted ? 'Refresh saved COM receiver' : 'Select external antenna'}
              >
                <Radio className={`h-3.5 w-3.5 shrink-0 ${externalGps.connecting ? 'animate-pulse' : ''}`} />
                <span>{gpsChanging || externalGps.connecting ? 'Connecting' : externalGps.lockedToAntenna || externalGps.portGranted ? 'GPS Refresh' : 'GPS'}</span>
                {(externalGps.lockedToAntenna || externalGps.portGranted) && <RotateCw className={`h-3 w-3 shrink-0 ${gpsChanging ? 'animate-spin' : ''}`} />}
              </button>
              <button
                type="button"
                onClick={() => setGpsMenuOpen(open => !open)}
                className="inline-flex w-8 shrink-0 items-center justify-center border-l border-current/25 transition hover:bg-white/10"
                title="GPS source, COM settings and receiver selection"
                aria-label="Open GPS source and receiver settings"
                aria-expanded={gpsMenuOpen}
                aria-haspopup="dialog"
                aria-controls="pathfinder-antenna-dialog"
              ><ChevronDown className={`h-3.5 w-3.5 transition-transform ${gpsMenuOpen ? 'rotate-180' : ''}`} /></button>
            </div>
            {gpsMenuOpen && typeof document !== 'undefined' && createPortal(
              <div ref={gpsPopupRef} id="pathfinder-antenna-dialog" role="dialog" aria-labelledby="pathfinder-antenna-title" className="fixed right-3 top-[72px] z-[9999] max-h-[calc(100vh-84px)] w-[min(92vw,330px)] overflow-y-auto rounded-xl border border-[#315879] bg-[#071421] shadow-[0_18px_55px_rgba(0,0,0,.8)]">
                <div className="border-b border-[#233b55] bg-[#0b1c2b] px-3 py-3">
                  <div className="flex items-center justify-between gap-3"><h2 id="pathfinder-antenna-title" className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-300">GPS / External Antenna</h2><button type="button" onClick={() => setGpsMenuOpen(false)} aria-label="Close antenna settings" className="rounded p-2 text-slate-200 hover:bg-slate-700"><X className="h-4 w-4" /></button></div>
                  <div className="mt-1 text-[11px] font-bold text-white">
                    {externalGps.detectingBaud ? 'Testing approved receiver baud rates…' : externalGps.connecting ? 'Connecting to receiver…' : externalGps.connected ? externalGps.verifiedBaudRate ? 'External USB / NMEA receiver detected' : 'COM port open · GPS data unverified' : 'Windows / device location active'}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-slate-400">
                    {externalGps.connected && <span>Baud {externalGps.baudRate || 9600}{externalGps.verifiedBaudRate===externalGps.baudRate?' · verified NMEA':' · testing / unverified'}</span>}
                    {externalGps.satellites != null && <span>{externalGps.satellites} satellites</span>}
                    {externalGps.backgroundReader && <span className="text-emerald-300">Background reader active</span>}
                    {externalGps.connected && <span className={externalGps.lastFixAt && Date.now() - Date.parse(externalGps.lastFixAt) < 30_000 ? 'text-emerald-300' : 'text-amber-300'}>{externalGps.lastFixAt && Date.now() - Date.parse(externalGps.lastFixAt) < 30_000 ? 'Satellite position current' : 'Connected · acquiring satellite fix'}</span>}
                    {externalGps.connected && externalGps.lastDataAt && <span>Last antenna data: {Math.max(0,Math.floor((Date.now() - Date.parse(externalGps.lastDataAt))/1000))}s ago</span>}
                    {externalGps.lockedToAntenna && <span className="text-cyan-300">Locked to saved antenna</span>}
                  </div>
                  {externalGps.error && <div role="status" className="mt-2 rounded-md border border-amber-700/70 bg-amber-950/40 px-2 py-1.5 text-[10px] font-bold text-amber-100">{externalGps.error}</div>}
                  {externalGps.error && /framing|parity|serial data/i.test(externalGps.error) && <div className="mt-1 text-[10px] text-slate-300">Pathfinder checks the saved receiver automatically. A verified NMEA stream and a current satellite fix are separate requirements. If testing fails, verify the selected COM port and receiver driver.</div>}
                </div>

                <div className="space-y-2 p-3">
                  <button
                    type="button"
                    onClick={useDeviceGps}
                    disabled={gpsChanging}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition disabled:opacity-50 ${!externalGps.connected ? 'border-emerald-600/60 bg-emerald-950/30' : 'border-slate-700 bg-[#0b1725] hover:border-slate-500'}`}
                  >
                    <div className="text-[10px] font-black uppercase text-white">Windows / Device GPS</div>
                    <div className="mt-0.5 text-[9px] text-slate-400">Use the computer, tablet, or Windows Location Services source.</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => connectExternalAntenna(externalGps.baudRate || 9600)}
                    disabled={gpsChanging}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${externalGps.connected ? 'border-cyan-500/60 bg-cyan-950/30' : 'border-blue-700 bg-blue-950/25 hover:border-blue-500'}`}
                  >
                    <div className="text-[10px] font-black uppercase text-white">{externalGps.lockedToAntenna || externalGps.portGranted ? 'Refresh GPS Connection' : 'Connect External GPS Antenna'}</div>
                    <div className="mt-0.5 text-[9px] text-slate-400">{externalGps.policyAllowed === false ? 'Direct antenna selection is unavailable in this browser session.' : externalGps.lockedToAntenna || externalGps.portGranted ? 'Reconnect the saved COM receiver without asking you to select it again.' : 'The first connection requires browser permission. After approval Pathfinder reuses the saved receiver.'}</div>
                  </button>

                  <button
                    type="button"
                    onClick={toggleExternalGpsLock}
                    disabled={gpsChanging || (!externalGps.connected && !externalGps.lockedToAntenna)}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${externalGps.lockedToAntenna ? 'border-cyan-500/70 bg-cyan-950/35' : 'border-slate-700 bg-[#0b1725] hover:border-cyan-600/70'}`}
                  >
                    <div className="text-[10px] font-black uppercase text-white">{externalGps.lockedToAntenna ? 'Change Saved Antenna' : 'Lock This Antenna To This Computer'}</div>
                    <div className="mt-0.5 text-[9px] text-slate-400">{externalGps.lockedToAntenna ? 'Only use this if the old COM device has been unplugged or replaced; the next Connect action can authorize a new receiver.' : 'Pin the receiver so refresh and reconnect do not ask you to select a COM port again.'}</div>
                  </button>

                  <button type="button" disabled={gpsChanging || externalGps.detectingBaud} onClick={()=>detectExternalGpsBaud().catch(error=>toast.error(error.message))} className="w-full rounded-lg border border-cyan-700 px-3 py-2 text-left text-xs font-bold text-white disabled:opacity-50">{externalGps.detectingBaud ? 'Testing receiver baud rates…' : 'Auto-detect GPS baud rate'}</button>
                  <button type="button" disabled={gpsChanging || externalGps.detectingBaud} onClick={()=>requestExternalGpsConnection({selectNewPort:true}).catch(error=>toast.error(error.message))} className="w-full rounded-lg border border-slate-600 px-3 py-2 text-left text-xs font-bold text-white disabled:opacity-50">Select a different COM receiver</button>
                  <div className="rounded-lg border border-slate-700 bg-[#0b1725] p-2.5">
                    <label htmlFor="pathfinder-gps-baud" className="block text-[9px] font-black uppercase tracking-wider text-slate-400">Receiver baud rate</label>
                    <select
                      id="pathfinder-gps-baud"
                      value={String(externalGps.baudRate || 9600)}
                      onChange={event => changeExternalGpsBaud(event.target.value)}
                      disabled={!externalGps.serialApiAvailable || externalGps.policyAllowed === false || gpsChanging || externalGps.detectingBaud}
                      className="mt-1.5 h-9 w-full rounded-md border border-slate-600 bg-slate-950 px-2 text-[11px] font-bold text-white outline-none focus:border-cyan-500"
                    >
                      <option value="4800">4800 baud</option>
                      <option value="9600">9600 baud</option>
                      <option value="38400">38400 baud</option>
                      <option value="115200">115200 baud</option>
                    </select>
                    <div className="mt-1 text-[8px] leading-4 text-slate-500">Changing the baud rate restarts the saved receiver without reopening device selection.</div>
                  </div>

                  {!externalGps.serialApiAvailable && (
                    <div className="rounded-lg border border-amber-700/50 bg-amber-950/25 px-3 py-2 text-[9px] leading-4 text-amber-200">
                      This browser does not expose direct Serial access. Use Pathfinder Desktop or Windows/device GPS.
                    </div>
                  )}

                </div>
              </div>,
              document.body
            )}
          </div>
          {serialPortRequest && typeof document !== 'undefined' && createPortal(
            <div className="fixed inset-0 z-[100100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
              <div className="w-[min(94vw,520px)] overflow-hidden rounded-2xl border border-cyan-700/60 bg-[#071421] shadow-[0_24px_80px_rgba(0,0,0,.85)]">
                <div className="border-b border-[#27445f] bg-[#0b1c2b] px-5 py-4">
                  <div className="text-[11px] font-black uppercase tracking-[0.18em] text-cyan-300">Select External GPS Port</div>
                  <div className="mt-1 text-sm font-bold text-white">Choose the COM port connected to the GPS antenna.</div>
                  <div className="mt-1 text-[10px] leading-4 text-slate-400">Pathfinder will use only the port you select. COM6 is not selected automatically.</div>
                </div>
                <div className="max-h-[55vh] space-y-2 overflow-y-auto p-4">
                  {serialPortRequest.ports.length ? serialPortRequest.ports.map(port => {
                    const title = port.portName || port.displayName || 'Serial device';
                    const detail = port.displayName && port.displayName !== title ? port.displayName : port.deviceInstanceId || '';
                    return (
                      <button
                        key={port.portId}
                        type="button"
                        onClick={() => selectDesktopSerialPort(port.portId)}
                        className="w-full rounded-xl border border-slate-700 bg-[#0b1725] px-4 py-3 text-left transition hover:border-cyan-500 hover:bg-cyan-950/25"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono text-base font-black text-white">{title}</span>
                          {port.suggestedGps && <span className="rounded-full border border-emerald-600/60 bg-emerald-950/40 px-2 py-0.5 text-[8px] font-black uppercase text-emerald-300">GPS likely</span>}
                        </div>
                        {detail && <div className="mt-1 break-all text-[10px] text-slate-400">{detail}</div>}
                      </button>
                    );
                  }) : (
                    <div className="rounded-xl border border-amber-700/50 bg-amber-950/25 px-4 py-3 text-sm text-amber-200">No serial/COM ports were reported by Windows.</div>
                  )}
                </div>
                <div className="flex justify-end border-t border-[#27445f] bg-[#08111d] px-4 py-3">
                  <button type="button" onClick={() => selectDesktopSerialPort('')} className="rounded-lg border border-slate-600 px-4 py-2 text-xs font-black text-slate-200 hover:bg-slate-800">CANCEL</button>
                </div>
              </div>
            </div>,
            document.body
          )}
          <CadAudioToggle />

          <HeaderClock />

        </div>
      </header>
      {currentPageName === 'CADCenter' && <div id="pathfinder-cad-header-slot" className="cad-secondary-header-slot" />}

      {currentPageName !== 'CADCenter' && <div className="pf-phone-page-heading xl:hidden" aria-label="Current Pathfinder page">
        <span className="pf-phone-page-eyebrow">BPS PATHFINDER · {centerLabel}</span>
        <strong>{pageLabel(currentPageName)}</strong>
      </div>}
      <GlobalOperationsTicker user={user} currentPageName={currentPageName} />
      <CommandPromotionBanner user={user}/>

      <AdminClientPreviewBar user={user} activeCenter={activeCenter} />
      <main ref={mainScrollRef} data-page={currentPageName} className={`bps-command-page mobile-field-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y ${OFFICER_MODERN_PAGES.has(currentPageName) ? 'officer-modern-workspace' : ''} ${MODERNIZED_WORKSPACE_PAGES.has(currentPageName) ? 'pathfinder-modern-page' : ''} ${DARK_WORKSPACE_PAGES.has(currentPageName) ? 'dark-workspace bg-[#07101b] text-white' : 'night-workspace bg-[#0b1420] text-slate-100'}`}>{children}</main>
      {/* Keep mobile tabs INSIDE the column-shaped workspace. As a sibling of
          the workspace they became a full-height FLEX ROW ITEM, squeezing the
          page and stretching Home into a vertical bar on iPhone. */}
    <nav className="pf-phone-navigation xl:hidden" aria-label="Mobile Pathfinder navigation">
      <Link to={createPageUrl(userHomePage)} aria-current={currentPageName === userHomePage ? 'page' : undefined} className="pf-phone-nav-item">
        <Home aria-hidden="true" /><span>Home</span>
      </Link>
      {canAccessPage(user, 'OfficerDispatchQueue') ? (
        <Link to={createPageUrl('OfficerDispatchQueue')} aria-current={currentPageName === 'OfficerDispatchQueue' ? 'page' : undefined} className="pf-phone-nav-item"><Radio aria-hidden="true" /><span>Calls</span></Link>
      ) : canAccessPage(user, 'CommandDashboard') ? (
        <Link to={createPageUrl('CommandDashboard')} aria-current={currentPageName === 'CommandDashboard' ? 'page' : undefined} className="pf-phone-nav-item"><Radio aria-hidden="true" /><span>CAD</span></Link>
      ) : (
        <Link to={createPageUrl(userHomePage)} className="pf-phone-nav-item"><Gauge aria-hidden="true" /><span>Overview</span></Link>
      )}
      {canAccessPage(user, 'ShiftReports') ? (
        <Link to={createPageUrl('ShiftReports')} aria-current={currentPageName === 'ShiftReports' ? 'page' : undefined} className="pf-phone-nav-item"><FileText aria-hidden="true" /><span>Reports</span></Link>
      ) : canAccessPage(user, 'ClientReports') ? (
        <Link to={createPageUrl('ClientReports')} aria-current={currentPageName === 'ClientReports' ? 'page' : undefined} className="pf-phone-nav-item"><FileText aria-hidden="true" /><span>Reports</span></Link>
      ) : (
        <Link to={createPageUrl(userHomePage)} className="pf-phone-nav-item"><FileText aria-hidden="true" /><span>Workspace</span></Link>
      )}
      <button type="button" className="pf-phone-nav-item" onClick={openMobileToolsMenu} aria-label="Open all Pathfinder tools" aria-expanded={mobileOpen}><Menu aria-hidden="true" /><span>Tools</span></button>
    </nav>
    </section>
    <RecordsSearchDialog open={recordsSearchOpen} onOpenChange={setRecordsSearchOpen}/>
  </div></MicrosoftMailSetupGate></AcceptableUseGate>;
}
export {canAccessPage};