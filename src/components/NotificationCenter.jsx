import {noticePage,useWorkspaceUnread} from '@/lib/workspaceUnread.js';
import {canAccessPage} from '@/lib/workspaceAccess';
import {createPageUrl} from '@/utils';
import {Link} from 'react-router-dom';
import { useState } from "react";
import { DEPARTMENT_NOTICE_PAGE_SIZE, historicalDepartmentNotices, historyDepartmentNoticeQuery, applyDepartmentNoticeChange, deletableDepartmentNotice, requiresNoticeAcknowledgment, dismissDepartmentInbox, dismissOneWithFallback, deleteAllDepartmentNotices, canRetryDismissal, automaticDispatchReceipt, excludeConfirmedDismissals } from "@/lib/departmentNotificationInbox";
import { withRequestTimeout } from "@/lib/requestTimeout";
import "./notification-inbox.css";
import { base44, clearBase44ReadCacheMatching } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Bell, X, Calendar, GraduationCap, AlertTriangle, CheckCircle, FileText, Trash2, RefreshCw, ChevronDown, ChevronLeft, ChevronRight, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export default function NotificationCenter({ user, inbox }) {
  const [open, setOpen] = useState(false);
  const [historyPage,setHistoryPage]=useState(0);
  const [recentLimit,setRecentLimit]=useState(DEPARTMENT_NOTICE_PAGE_SIZE);
  const [deleteProgress,setDeleteProgress]=useState(null);
  const [confirmDeleteAll,setConfirmDeleteAll]=useState(false);
  const [expanded,setExpanded]=useState(null);
  const [actionMessage,setActionMessage]=useState(null);
  const queryClient = useQueryClient();
  const {visit}=useWorkspaceUnread();
  const historyKey=['department-notification-history',inbox.userId,inbox.email,historyPage,inbox.cutoff];
  const history=useQuery({
    queryKey:historyKey,
    queryFn:()=>base44.entities.Notification.filter(historyDepartmentNoticeQuery(inbox.email,inbox.now),'-created_date',DEPARTMENT_NOTICE_PAGE_SIZE+1,(historyPage-1)*DEPARTMENT_NOTICE_PAGE_SIZE),
    enabled:open&&historyPage>0&&!!inbox.email,
    staleTime:30000,
    retry:false,
  });
  // The bell and the "new" label always derive from the same recent inbox.
  const unreadCount=inbox.unreadCount;
  const visible=historyPage>0?historicalDepartmentNotices(excludeConfirmedDismissals((history.data||[]).slice(0,DEPARTMENT_NOTICE_PAGE_SIZE),inbox.dismissedIds),inbox.email,inbox.now):inbox.recent.slice(0,recentLimit);
  const hasOlderPage=Array.isArray(history.data)&&history.data.length>DEPARTMENT_NOTICE_PAGE_SIZE;
  const isLoading=historyPage>0?history.isLoading:!inbox.loaded&&inbox.loading;
  const loadError=historyPage>0?history.error:inbox.error;
  const refresh=()=>historyPage>0?history.refetch():inbox.refresh();
  const cancelReads=()=>Promise.all([
    queryClient.cancelQueries({queryKey:inbox.queryKey,exact:true}),
    queryClient.cancelQueries({queryKey:['department-notification-history',inbox.userId,inbox.email]}),
  ]);
  const updateConfirmed=(ids,options={})=>{
    if(options.deleted){inbox.rememberDismissals(ids);clearBase44ReadCacheMatching('entity:Notification:');queryClient.invalidateQueries({queryKey:['myNotifications']});window.dispatchEvent(new CustomEvent('bps-notification-dismissed',{detail:{ids,recipientEmail:inbox.email}}));}
    // Only confirmed writes change read state. The top badge and current list
    // update together, including when a single item is read, deleted or opened.
    queryClient.setQueryData(inbox.queryKey,rows=>rows?applyDepartmentNoticeChange(rows,ids,options):rows);
    queryClient.setQueriesData({queryKey:['department-notification-history',inbox.userId,inbox.email]},rows=>rows?applyDepartmentNoticeChange(rows,ids,options):rows);
    window.dispatchEvent(new Event('bps-unread-refresh'));
  };
  const onWriteError=error=>{setActionMessage({error:true,text:error?.response?.data?.error||error?.message||'Unable to update notification. Try again.'});window.dispatchEvent(new Event('bps-unread-refresh'));};
  const invokeDismiss=payload=>withRequestTimeout(base44.functions.invoke('manageDepartmentInbox',payload),25000,'Notification deletion');
  const invalidateNoticeReads=()=>clearBase44ReadCacheMatching('entity:Notification:');
  const markAsReadMutation = useMutation({
    mutationFn: (id) => base44.entities.Notification.update(id, { is_read: true }),
    onMutate:cancelReads,
    onSuccess: (_result,id) => updateConfirmed([id]),
    onError:onWriteError,
  });

  const markAllAsReadMutation = useMutation({
    mutationFn: async () => {
      const unread = inbox.recent.filter(n=>n.is_read!==true&&!requiresNoticeAcknowledgment(n));
      const success=[];let failed=0;
      // Bound concurrent writes to avoid a request spike on a large inbox.
      for(let offset=0;offset<unread.length;offset+=5){
        const batch=unread.slice(offset,offset+5);
        const results=await Promise.allSettled(batch.map(n=>base44.entities.Notification.update(n.id,{is_read:true})));
        results.forEach((result,index)=>{if(result.status==='fulfilled')success.push(batch[index].id);else failed++;});
      }
      return {success,failed};
    },
    onMutate:cancelReads,
    onSuccess: ({success,failed}) => {updateConfirmed(success);if(failed)setActionMessage({error:true,text:'Some notifications could not be marked read. Please retry.'});},
    onError:onWriteError,
  });

  const deleteNotificationMutation = useMutation({
    mutationFn: async notice=>{
      if(!deletableDepartmentNotice(notice,inbox.email))throw Error('Acknowledge the notice before deleting it.');
      return dismissOneWithFallback(invokeDismiss,base44.entities.Notification,inbox.email,notice,{invalidateReads:invalidateNoticeReads});
    },
    onMutate:async notice=>{setActionMessage(null);if(deletableDepartmentNotice(notice,inbox.email))inbox.beginDismissals([notice.id]);await cancelReads();},
    onSuccess:ids=>{updateConfirmed(ids,{deleted:true});setExpanded(null);void queryClient.invalidateQueries({queryKey:['department-notification-history',inbox.userId,inbox.email]});setActionMessage({text:'Notification deleted.'});},
    onError:onWriteError,
    onSettled:()=>inbox.finishDismissals(),
  });

  const acknowledgeNoticeMutation=useMutation({
    mutationFn:async notice=>{
      if(!requiresNoticeAcknowledgment(notice)||String(notice.recipient_email||'').trim().toLowerCase()!==inbox.email)throw Error('This notification cannot be acknowledged.');
      // A receipt acknowledges the message, not the dispatch assignment,
      // welfare check, training requirement or underlying operational task.
      const at=new Date().toISOString();
      if(['shift_posted','schedule_changed'].includes(notice.type)){
        const response=await base44.functions.invoke('acknowledgeScheduleNotification',{notification_id:notice.id});
        const data=response?.data||response;
        if(!data?.success)throw Error(data?.error||'Acknowledgment could not be confirmed.');
        return {ids:data.cleared_ids||[notice.id],at:data.acknowledged_at||at};
      }
      await base44.entities.Notification.update(notice.id,{is_read:true,acknowledged_at:at,requires_acknowledgment:false});
      return {ids:[notice.id],at};
    },
    onMutate:cancelReads,
    onSuccess:result=>{updateConfirmed(result.ids,{acknowledgedAt:result.at});setActionMessage({text:'Receipt acknowledged.'});},
    onError:onWriteError,
  });

  const deleteAllMutation=useMutation({
    mutationFn:async({snapshot,knownEligible})=>{
      const confirmed=new Set();
      const onBatch=(ids,total)=>{
        ids.forEach(id=>confirmed.add(String(id)));
        updateConfirmed(ids,{deleted:true});setDeleteProgress({completed:confirmed.size});
      };
      let remaining=true;
      try{
        const result=await dismissDepartmentInbox(invokeDismiss,{onBatch:(ids,total)=>onBatch(ids,total)});
        remaining=result.remaining;
        // If a legacy server returned an empty success, retry with the
        // signed-in recipient's own authenticated entity writes.
        if(!result.deleted&&knownEligible)remaining=true;
      }catch(error){
        if(!canRetryDismissal(error))throw error;
      }
      if(remaining){
        const result=await deleteAllDepartmentNotices(base44.entities.Notification,inbox.email,{now:snapshot,onBatch,invalidateReads:invalidateNoticeReads});
        remaining=result.failed>0;
      }
      return {confirmed:[...confirmed],deleted:confirmed.size,remaining};
    },
    onMutate:async({eligibleIds})=>{
      setActionMessage(null);setDeleteProgress({completed:0});
      inbox.beginDismissals(eligibleIds);
      await cancelReads();
    },
    onSuccess:async result=>{
      await cancelReads();
      if(result.confirmed.length)updateConfirmed(result.confirmed,{deleted:true});
      setHistoryPage(0);setExpanded(null);
      queryClient.removeQueries({queryKey:['department-notification-history',inbox.userId,inbox.email]});
      clearBase44ReadCacheMatching('entity:Notification:');
      void inbox.refresh();
      const retained=' Other required receipts and future reminders are retained.';
      setActionMessage(result.remaining?{error:true,text:result.deleted+' deleted. More notifications remain; select Delete all again to continue.'}:{text:result.deleted?result.deleted+' notification'+(result.deleted===1?'':'s')+' deleted.'+retained:'No eligible notifications remain.'+retained});
    },
    onError:onWriteError,
    onSettled:()=>{inbox.finishDismissals();setDeleteProgress(null);},
  });
  const requestDeleteAll=()=>{
    if(!inbox.email||deleteAllMutation.isPending)return;
    setConfirmDeleteAll(true);
  };

  const toggleOpen=next=>{setOpen(next);setConfirmDeleteAll(false);if(next){setExpanded(null);setActionMessage(null);setHistoryPage(0);setRecentLimit(DEPARTMENT_NOTICE_PAGE_SIZE);inbox.refresh();}};
  const busy=markAsReadMutation.isPending||markAllAsReadMutation.isPending||deleteNotificationMutation.isPending||deleteAllMutation.isPending||acknowledgeNoticeMutation.isPending;
  const getNotificationIcon=type=>({
    training_assigned:GraduationCap,training_deadline:Calendar,policy_update:FileText,alert:AlertTriangle,success:CheckCircle
  })[type]||Bell;
  const displayTime=value=>{
    const d=new Date(value);return isNaN(d.getTime())?'':d.toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true});
  };
  const changeTab=page=>{setHistoryPage(page);setExpanded(null);setConfirmDeleteAll(false);};
  return <Popover open={open} onOpenChange={toggleOpen}>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="icon" className="relative h-9 w-9 shrink-0 border border-slate-700 text-slate-200" aria-label={unreadCount?`Department notifications: ${unreadCount} new`:"Department notifications"}>
        <Bell className="w-5 h-5"/>{unreadCount>0&&<Badge className="absolute -top-1 -right-1 h-5 min-w-5 w-auto flex items-center justify-center px-1 bg-red-600 text-white text-xs">{unreadCount}</Badge>}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="pf-notice-panel" align="end" sideOffset={5} aria-label="Notification inbox">
      <header className="pf-notice-head"><div><Bell size={16}/><h3>Notifications</h3>{unreadCount>0&&<span className="pf-notice-count">{unreadCount} new</span>}</div><button type="button" className="pf-notice-icon" aria-label="Close notifications" onClick={()=>toggleOpen(false)}><X size={16}/></button></header>
      <nav className="pf-notice-tabs" aria-label="Notification folders"><button type="button" aria-pressed={historyPage===0} onClick={()=>changeTab(0)}>Recent <small>7 days</small></button><button type="button" aria-pressed={historyPage>0} onClick={()=>changeTab(1)}>History</button><span className="pf-notice-spacer"/><button type="button" className="pf-notice-icon" title="Refresh notifications" aria-label="Refresh notifications" disabled={busy} onClick={refresh}><RefreshCw size={14}/></button></nav>
      <div className="pf-notice-toolbar"><span>{historyPage===0?'Today + previous 6 days':'7 days old or older'}</span><div>{historyPage===0&&inbox.recent.some(n=>!n.is_read&&!requiresNoticeAcknowledgment(n))&&<button type="button" onClick={()=>markAllAsReadMutation.mutate()} disabled={busy}><Check size={14}/>Read all</button>}<button type="button" className="pf-notice-destructive" onClick={requestDeleteAll} disabled={busy||!inbox.email}><Trash2 size={14}/>{deleteAllMutation.isPending?'Deleting…':'Delete all'}</button></div></div>
      {confirmDeleteAll&&<div role="alert" className="pf-notice-confirm"><strong>Delete all notifications?</strong><p>Removes Recent and History and acknowledges automatic-dispatch message receipts. Active calls, schedule and other required receipts, and future reminders stay.</p><div><button type="button" onClick={()=>setConfirmDeleteAll(false)}>Cancel</button><button type="button" className="pf-notice-destructive" disabled={busy} onClick={()=>{setConfirmDeleteAll(false);const snapshot=Date.now(),eligibleIds=[...inbox.recent,...visible].filter(n=>deletableDepartmentNotice(n,inbox.email,snapshot)).map(n=>n.id);deleteAllMutation.mutate({snapshot,eligibleIds,knownEligible:eligibleIds.length>0});}}>Confirm deletion</button></div></div>}
      {deleteAllMutation.isPending&&<div role="status" className="pf-notice-status">{deleteProgress?.completed?deleteProgress.completed+' deleted · clearing remaining notifications…':'Saving deletion…'}</div>}
      {actionMessage&&<div role={actionMessage.error?'alert':'status'} data-error={!!actionMessage.error} className="pf-notice-status">{actionMessage.text}<button type="button" aria-label="Dismiss status" onClick={()=>setActionMessage(null)}><X size={13}/></button></div>}
      {loadError&&<div role="alert" data-error="true" className="pf-notice-status">Notifications could not refresh.<button type="button" onClick={refresh}>Retry</button></div>}
      <div className="pf-notice-list">
       {visible.length>0?visible.map(notification=>{
        const Icon=getNotificationIcon(notification.type),required=requiresNoticeAcknowledgment(notification),autoReceipt=automaticDispatchReceipt(notification),isExpanded=expanded===notification.id,unread=notification.is_read!==true;
        return <article className="pf-notice-row" key={notification.id} data-unread={unread} data-priority={notification.priority||'normal'} data-expanded={isExpanded}>
          <div className="pf-notice-row-main"><Icon size={16} className="pf-notice-row-icon"/><button type="button" className="pf-notice-content" aria-expanded={isExpanded} onClick={()=>{setExpanded(isExpanded?null:notification.id);if(!busy&&unread&&!required)markAsReadMutation.mutate(notification.id);}}>
           <span className="pf-notice-title">{unread&&<i aria-label="Unread"/>}{notification.title}</span><time>{displayTime(notification.created_date)}</time>
           {notification.message&&<span className="pf-notice-message">{notification.message}</span>}
          </button><div className="pf-notice-row-actions"><button type="button" className="pf-notice-icon" title={autoReceipt?'Acknowledge and delete notification':required?'Acknowledge before deleting':'Delete notification'} aria-label={autoReceipt?'Acknowledge and delete notification':required?'Acknowledgment required before deletion':'Delete notification'} disabled={busy||!deletableDepartmentNotice(notification,inbox.email,inbox.now)} onClick={()=>deleteNotificationMutation.mutate(notification)}><Trash2 size={14}/></button><button type="button" className="pf-notice-icon" title={isExpanded?'Collapse':'Expand'} aria-label={isExpanded?'Collapse notification':'Expand notification'} onClick={()=>setExpanded(isExpanded?null:notification.id)}><ChevronDown size={14} className={isExpanded?'pf-notice-rotated':''}/></button></div></div>
          {(required||isExpanded)&&<div className="pf-notice-row-links">{required&&<><span>Receipt required</span><button type="button" disabled={busy} onClick={()=>acknowledgeNoticeMutation.mutate(notification)}>Acknowledge receipt</button></>}{isExpanded&&canAccessPage(user,noticePage(notification))&&<Link to={createPageUrl(noticePage(notification))} onClick={()=>{if(!busy&&unread&&!required)markAsReadMutation.mutate(notification.id);visit(noticePage(notification));setOpen(false);}}>Open tool</Link>}{isExpanded&&notification.action_url&&<a href={notification.action_url}>View related item</a>}</div>}
        </article>;
       }):<div className="pf-notice-empty"><Bell size={22}/><p>{isLoading||(!inbox.loaded&&!loadError&&historyPage===0)?'Loading notifications…':historyPage>0?'No older notifications':'No recent notifications'}</p></div>}
      </div>
      <footer className="pf-notice-footer">{historyPage>0?<><button type="button" disabled={historyPage<=1} onClick={()=>changeTab(historyPage-1)}><ChevronLeft size={14}/>Previous</button><span>Page {historyPage}</span><button type="button" disabled={!hasOlderPage||history.isFetching} onClick={()=>changeTab(historyPage+1)}>Next<ChevronRight size={14}/></button></>:<><span>{visible.length} of {inbox.recent.length} notifications</span>{inbox.recent.length>recentLimit&&<button type="button" onClick={()=>setRecentLimit(limit=>limit+DEPARTMENT_NOTICE_PAGE_SIZE)}>Load more</button>}</>}</footer>
    </PopoverContent>
  </Popover>;
}
