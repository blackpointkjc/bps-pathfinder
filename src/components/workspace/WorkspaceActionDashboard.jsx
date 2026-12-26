import {useQuery} from '@tanstack/react-query';
import {ArrowRight,CheckCircle2,ClipboardList,RefreshCw,Clock3} from 'lucide-react';
import {base44} from '@/api/base44Client';
import {allowedCenters,canAccessPage,hasFullHrWorkspace} from '@/lib/workspaceAccess';
import {isOperationalWorkspacePage} from '@/lib/departmentWorkspace';
import {UnreadBadge,useWorkspaceUnread} from '@/lib/workspaceUnread';
import {personnelAliasUrl} from '@/lib/personnelCenter';
import WorkspaceDestination from './WorkspaceDestination';
import './workspace-action-dashboard.css';
const quickByRole={
 admin:[['AdminUsers','Review access requests'],['AdminReports','Review submitted reports'],['PersonnelCenter','Manage personnel'],['AdminScheduling','Prepare schedules']],
 supervisor:[['SupervisorOverview','Review assigned supervisor tasks'],['SupervisorTasks','Open task list'],['SupervisorInspections','Conduct site inspection'],['OfficerRoster','Review personnel']],
 officer:[['Schedule','Check upcoming shifts'],['TimeClock','Manage shift time'],['OfficerTraining','Review training'],['IncidentReports','Complete incident reports']],
 hr:[['ManageTimeEntries','Review employee time'],['PersonnelCenter','Manage personnel'],['AdminManualPTO','Review leave balances'],['AdminCertificationAlerts','Review certification alerts']],
 training:[['TrainerOverview','Review training workload'],['TrainingComplianceTracker','Check compliance'],['ManageStudents','Manage students']],
 support:[['AdminSupportStaffClock','Review or record work time']],
 accounting:[['AccountingPayroll','Prepare payroll transfer'],['AccountingExpenses','Review expenses'],['AccountingInvoices','Review invoices'],['PayrollDates','Review pay dates']],
 standards:[['ProfessionalStandards','Review investigation workload']],
 client:[['ClientReports','Review reports'],['ClientSpecialRequests','Review service requests'],['ClientSchedule','Review coverage']],
 student:[['StudentPortal','Continue assigned learning']],
 visitor:[['VisitorPortal','Visit account portal']],
};
const valid=(user,page)=>!!page&&!isOperationalWorkspacePage(page)&&canAccessPage(user,page);
function taskHref(task){
 const p=new URLSearchParams();if(task.id)p.set('queue_task',task.id);if(task.kind)p.set('queue_kind',task.kind);if(task.source_id)p.set(task.page==='ManageTimeEntries'?'entry_id':'record_id',task.source_id);
 const search=p.toString();return personnelAliasUrl(task.page,search)||('/'+task.page+(search?'?'+search:''));
}
function Queue({user,role,preview,enabled=true}){
 const query=useQuery({queryKey:['workspaceActionQueue',user?.id,role],enabled:!preview&&enabled&&!!user,queryFn:async()=>{
  const result=await base44.functions.invoke('getRoleWorkQueue',{queue_role:role});const payload=result?.data||result||{};
  if(payload.error||payload.success!==true)throw new Error(payload.error||'Work queue unavailable');return payload;
 },staleTime:120000,refetchInterval:300000,refetchOnWindowFocus:false,retry:1});
 const title=role==='hr'?'HR operations':role==='admin'?'Administrative operations':'Supervisor operations';
 const fullPage=role==='hr'?'HROverview':role==='admin'?'AdminDashboard':'SupervisorOverview';
 const tasks=(query.data?.tasks||[]).filter(t=>valid(user,t.page));
 const partial=query.data?.load_errors?.length>0;
 return <section className="action-queue"><div className="action-queue-heading"><h3>{title}</h3><span>{preview?'Preview':query.isPending?'Loading…':query.isError?'Unavailable':partial?tasks.length+' confirmed':tasks.length+' to do'}</span></div>
 {preview?<p className="action-queue-note">Work items are shown to the signed-in role.</p>:query.isError||partial?<p className="action-queue-note" role="status">Some work items could not be loaded. <button type="button" onClick={()=>query.refetch()}><RefreshCw size={13}/> Retry</button></p>:null}
 {!preview&&query.isPending&&<p className="action-queue-note"><Clock3 size={15}/> Loading work items…</p>}
 {!preview&&query.isSuccess&&!partial&&!tasks.length&&<p className="action-queue-note"><CheckCircle2 size={15}/> No open items in this queue.</p>}
 {tasks.slice(0,5).map(task=><WorkspaceDestination key={task.id} tool={{page:task.page,label:task.title}} to={taskHref(task)} className="action-task"><span className="action-task-dot" data-priority={task.priority}/><span><strong>{task.title}</strong><small>{task.person||task.detail}</small></span><ArrowRight size={15}/></WorkspaceDestination>)}
 {valid(user,fullPage)&&<WorkspaceDestination className="action-queue-all" tool={{page:fullPage,label:title}} to={personnelAliasUrl(fullPage)||'/'+fullPage}>{tasks.length>5?'View all '+tasks.length+' tasks':'Open full dashboard'} <ArrowRight size={14}/></WorkspaceDestination>}
 </section>;
}
export default function WorkspaceActionDashboard({user,preview=false}){
 const centers=allowedCenters(user);const {counts}=useWorkspaceUnread();
 const roles=[];if(centers.includes('admin')&&valid(user,'AdminDashboard'))roles.push('admin');
 if(hasFullHrWorkspace(user)&&valid(user,'HROverview'))roles.push('hr');
 if(!roles.includes('admin')&&centers.includes('supervisor')&&valid(user,'SupervisorOverview'))roles.push('supervisor_reports');
 const quick=[...new Map(centers.flatMap(center=>quickByRole[center]||[]).filter(([page])=>valid(user,page)).map(pair=>[pair[0],pair])).values()].sort((a,b)=>(Number(counts[b[0]])||0)-(Number(counts[a[0]])||0)).slice(0,5);
 if(!roles.length&&!quick.length)return null;
 return <section className="workspace-action-dashboard" aria-label="Operations dashboard"><header><h2><ClipboardList size={18}/> Operations dashboard</h2></header><div className="action-dashboard-grid">{roles.map(role=><Queue key={role} user={user} role={role} preview={preview}/>)}{quick.length>0&&<section className="action-queue"><div className="action-queue-heading"><h3>Key actions</h3></div>{quick.map(([page,label])=><WorkspaceDestination key={page} tool={{page,label}} to={personnelAliasUrl(page)||'/'+page} className="action-task"><span><strong>{label}</strong></span><UnreadBadge page={page}/><ArrowRight size={15}/></WorkspaceDestination>)}</section>}</div></section>;
}
