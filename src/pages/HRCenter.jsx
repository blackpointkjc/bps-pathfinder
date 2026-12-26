import {Link} from 'react-router-dom';
import {useAuth} from '@/lib/AuthContext';
import {canAccessPage} from '@/lib/workspaceAccess';
import { Briefcase, CalendarClock, Building2, Clock3, LayoutDashboard } from 'lucide-react';
import UnifiedCenter from '@/components/UnifiedCenter';
import CenterToolSection from '@/components/CenterToolSection';
import ManageTimeEntries from './ManageTimeEntries';
import AdminManualPTO from './AdminManualPTO';
import AdminPTOLossReport from './AdminPTOLossReport';
import AdminSupportStaffClock from './AdminSupportStaffClock';
import HROverview from './HROverview';

const SECTIONS = [
  { id: 'overview', label: 'Overview & Work Queue', description: 'HR alerts, approvals and workforce status', icon: LayoutDashboard },
  { id: 'employees', label: 'Workforce & Structure', description: 'Employee records and operating divisions', icon: Building2 },
  { id: 'support', label: 'Time & Attendance', description: 'Employee time records and support clock-in', icon: Clock3 },
  { id: 'leave', label: 'PTO & Leave', description: 'Employee PTO balances, adjustments and loss history', icon: CalendarClock },

];

function PersonnelLaunch(){return <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-slate-100"><h2 className="mb-2 text-lg font-bold">Personnel &amp; organization</h2><p className="mb-3 text-sm text-slate-400">Employee records, regional structure and assignments are managed in one center.</p><Link to="/PersonnelCenter" className="inline-flex rounded-md bg-blue-200 px-4 py-2 font-semibold text-slate-950">Open personnel center</Link></div>;}
const TOOLS = {
  overview: [{ id: 'overview', label: 'HR Overview', component: HROverview, pageName: 'HROverview' }],
  employees: [
    { id: 'employees', label: 'Personnel & organization', component: PersonnelLaunch, pageName: 'PersonnelCenter' },
  ],
  support: [
    { id: 'timeentries', label: 'Employee Time Entries', component: ManageTimeEntries, pageName: 'ManageTimeEntries' },
    { id: 'supportclock', label: 'Support Staff Clock', component: AdminSupportStaffClock, pageName: 'AdminSupportStaffClock' },
  ],
  leave: [
    { id: 'manualpto', label: 'Manual PTO', component: AdminManualPTO, pageName: 'AdminManualPTO' },
    { id: 'ptoloss', label: 'PTO Loss Report', component: AdminPTOLossReport, pageName: 'AdminPTOLossReport' },
  ],
};

export default function HRCenter({ embedded = false }) {
  const {user,isLoadingAuth}=useAuth();
  const authorizedTools=Object.fromEntries(Object.entries(TOOLS).map(([section,tools])=>[section,tools.filter(tool=>canAccessPage(user,tool.pageName))]));
  const sections=SECTIONS.filter(section=>authorizedTools[section.id]?.length);
  if(isLoadingAuth)return <div className="p-8 text-center text-slate-400">Loading HR access…</div>;
  if(!canAccessPage(user,'HRCenter')||!sections.length)return <div className="p-8 text-center text-slate-300">Human Resources or administrator time-entry permission is required.</div>;
  return (
    <UnifiedCenter eyebrow="Human Resources" title="HR Center" description="Employee time and authorized HR functions." sections={sections} defaultSection={sections.some(section=>section.id==='overview')?'overview':'support'} queryParam={embedded ? 'hr_section' : 'section'} embedded={embedded}>
      {section => <CenterToolSection tools={authorizedTools[section]} queryParam={embedded ? 'hr_tool' : 'tool'} />}
    </UnifiedCenter>
  );
}
