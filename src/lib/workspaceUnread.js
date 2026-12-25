import {createContext,useContext,createElement} from 'react';
export const WorkspaceUnreadContext=createContext({counts:{},visit:()=>{}});
export const useWorkspaceUnread=()=>useContext(WorkspaceUnreadContext);
export const CAD_NOTICE_PAGES={overview:'CADCenter',command:'CommandDashboard',officerqueue:'OfficerDispatchQueue',map:'Navigation',units:'UnitStatus',bolo:'BOLOAlerts',history:'CallHistory',response:'CadResponseAnalytics',dispatch:'DispatchCenter'};
export function noticePage(n){
 const type=String(n?.type||'');
 if(type==='call_assignment'||type==='call_unassignment')return 'OfficerDispatchQueue';
 if(type==='supervisor_task')return 'SupervisorOverview';
 if(type.startsWith('training_'))return 'OfficerTraining';
 if(type==='open_shifts_alert'||type==='shift_posted')return 'OpenShifts';
 if(['bid_accepted','bid_rejected','schedule_conflict','upcoming_shift','schedule_changed'].includes(type))return 'Schedule';
 if(type==='missed_qr_checkpoints'||type==='qr_patrol_report')return 'AdminQRReports';
 if(type==='invoice_due')return 'AccountingInvoices';
 if(type==='system_issue'&&n.source_name==='Dispatch Duty')return 'DispatchCenter';
 return 'NotificationCenter';
}
export function UnreadBadge({page,pages,count}){
 const {counts}=useWorkspaceUnread();
 const number=count??[...new Set(pages||[page])].reduce((total,key)=>total+Math.max(0,Number(counts[key])||0),0);
 if(!number)return null;
 return createElement('span',{className:'pf-tool-unread','aria-label':number+' unread notifications',title:number+' unread notifications'},number>99?'99+':number);
}
