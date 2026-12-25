import {noticePage,useWorkspaceUnread} from '@/lib/workspaceUnread.js';
import {canAccessPage} from '@/lib/workspaceAccess';
import {createPageUrl} from '@/utils';
import {Link} from 'react-router-dom';
import { useState } from "react";
import { DEPARTMENT_NOTICE_PAGE_SIZE, historicalDepartmentNotices, historyDepartmentNoticeQuery, applyDepartmentNoticeChange, deletableDepartmentNotice, requiresNoticeAcknowledgment, deleteAllDepartmentNotices, deleteDepartmentNotice, excludeConfirmedDismissals } from "@/lib/departmentNotificationInbox";
import { toast } from "sonner";
import { base44, clearBase44ReadCacheMatching } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Bell, X, Calendar, GraduationCap, AlertTriangle, CheckCircle, FileText, Trash2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Card } from "@/components/ui/card";

export default function NotificationCenter({ user, inbox }) {
  const [open, setOpen] = useState(false);
  const [historyPage,setHistoryPage]=useState(0);
  const [recentLimit,setRecentLimit]=useState(DEPARTMENT_NOTICE_PAGE_SIZE);
  const [deleteProgress,setDeleteProgress]=useState(null);
  const [confirmDeleteAll,setConfirmDeleteAll]=useState(false);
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
  const onWriteError=error=>{toast.error(error?.message||'Unable to update notification. Try again.');window.dispatchEvent(new Event('bps-unread-refresh'));};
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
    onSuccess: ({success,failed}) => {updateConfirmed(success);if(failed)toast.error('Some notifications could not be marked read. Please retry.');},
    onError:onWriteError,
  });

  const deleteNotificationMutation = useMutation({
    mutationFn: (notice) => deleteDepartmentNotice(base44.entities.Notification,inbox.email,notice),
    onMutate:cancelReads,
    onSuccess: ids => {updateConfirmed(ids,{deleted:true});void queryClient.invalidateQueries({queryKey:['department-notification-history',inbox.userId,inbox.email]});toast.success('Notification deleted.');},
    onError:onWriteError,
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
    onSuccess:result=>{updateConfirmed(result.ids,{acknowledgedAt:result.at});toast.success('Notification receipt acknowledged.');},
    onError:onWriteError,
  });

  const deleteAllMutation=useMutation({
    mutationFn:()=>deleteAllDepartmentNotices(base44.entities.Notification,inbox.email,{onProgress:setDeleteProgress}),
    onMutate:async()=>{setDeleteProgress({completed:0,total:0});await cancelReads();},
    onSuccess:async result=>{
      await cancelReads();
      updateConfirmed(result.confirmed,{deleted:true});
      setHistoryPage(0);
      queryClient.removeQueries({queryKey:['department-notification-history',inbox.userId,inbox.email]});
      clearBase44ReadCacheMatching('entity:Notification:');
      void inbox.refresh();
      const retained=result.protectedCount?' '+result.protectedCount+' requiring acknowledgment kept.':'';
      if(result.failed)toast.error(result.deleted+' deleted; '+result.failed+' could not be confirmed. Retry to clear the remainder.'+retained);
      else if(result.deleted)toast.success(result.deleted+' notification'+(result.deleted===1?'':'s')+' deleted.'+retained);
      else if(result.protectedCount)toast.info(result.protectedCount+' notification'+(result.protectedCount===1?' requires':'s require')+' acknowledgment before deletion.');
      else toast.info('No deletable notifications remain.');
    },
    onError:onWriteError,
    onSettled:()=>setDeleteProgress(null),
  });
  const requestDeleteAll=()=>{
    if(!inbox.email||deleteAllMutation.isPending)return;
    setConfirmDeleteAll(true);
  };

  const toggleOpen=next=>{setOpen(next);setConfirmDeleteAll(false);if(next){setHistoryPage(0);setRecentLimit(DEPARTMENT_NOTICE_PAGE_SIZE);inbox.refresh();}};
  const busy=markAsReadMutation.isPending||markAllAsReadMutation.isPending||deleteNotificationMutation.isPending||deleteAllMutation.isPending||acknowledgeNoticeMutation.isPending;
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'training_assigned': return <GraduationCap className="w-5 h-5 text-blue-600" />;
      case 'training_deadline': return <Calendar className="w-5 h-5 text-amber-600" />;
      case 'policy_update': return <FileText className="w-5 h-5 text-purple-600" />;
      case 'alert': return <AlertTriangle className="w-5 h-5 text-red-600" />;
      case 'success': return <CheckCircle className="w-5 h-5 text-green-600" />;
      default: return <Bell className="w-5 h-5 text-slate-600" />;
    }
  };

  const getPriorityColor = (priority) => {
    switch (priority) {
      case 'urgent': return 'border-l-4 border-red-500 bg-red-50';
      case 'high': return 'border-l-4 border-amber-500 bg-amber-50';
      case 'normal': return 'border-l-4 border-blue-500 bg-blue-50';
      default: return 'border-l-4 border-slate-300 bg-slate-50';
    }
  };

  return (
    <Popover open={open} onOpenChange={toggleOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-9 w-9 shrink-0 border border-slate-700 text-slate-200" aria-label={unreadCount?`Department notifications: ${unreadCount} new`:"Department notifications"}>
          <Bell className="w-5 h-5" />
          {unreadCount > 0 && (
            <Badge className="absolute -top-1 -right-1 h-5 min-w-5 w-auto flex items-center justify-center px-1 bg-red-600 text-white text-xs">
              {unreadCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(96vw,384px)] p-0" align="end">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5" />
            <h3 className="font-semibold">Notifications</h3>
            {unreadCount > 0 && (
              <Badge variant="secondary">{unreadCount} new</Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          {historyPage===0&&inbox.recent.some(n=>!n.is_read&&!requiresNoticeAcknowledgment(n)) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => markAllAsReadMutation.mutate()}
              disabled={busy}
            >
              Mark recent read
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="ml-auto min-h-10 border-red-300 text-red-700 hover:bg-red-50" onClick={requestDeleteAll} disabled={busy||!inbox.email}><Trash2 className="mr-1 h-4 w-4"/>{deleteAllMutation.isPending?'Deleting…':'Delete all'}</Button>
        </div>
        {confirmDeleteAll&&<div role="alert" className="border-b border-red-200 bg-red-50 p-3 text-sm text-slate-800">
          <p className="font-semibold">Delete all notifications?</p>
          <p className="mt-1 text-xs">Removes notifications from Recent and History. Future reminders and notices requiring acknowledgment are kept.</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2"><Button type="button" size="sm" variant="outline" onClick={()=>setConfirmDeleteAll(false)}>Cancel</Button><Button type="button" size="sm" variant="destructive" disabled={busy} onClick={()=>{setConfirmDeleteAll(false);deleteAllMutation.mutate();}}>Confirm deletion</Button></div>
        </div>}
        {deleteAllMutation.isPending&&<p role="status" className="border-b px-3 py-2 text-sm text-slate-600">{deleteProgress?.total?'Deleted '+deleteProgress.completed+' of '+deleteProgress.total+' notifications':'Checking all notification history…'}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <button type="button" className={historyPage===0?'font-bold text-blue-600':'text-slate-500'} onClick={()=>setHistoryPage(0)} aria-label="Recent notifications, less than seven days old">Recent (7 days)</button>
            <span className="text-slate-400">/</span>
            <button type="button" className={historyPage>0?'font-bold text-blue-600':'text-slate-500'} onClick={()=>setHistoryPage(1)} aria-label="Notification history, seven days old or older">History (7+ days)</button>
          </div>
          {historyPage>0&&<div className="flex items-center gap-2"><button type="button" disabled={historyPage<=1} className="disabled:opacity-40" onClick={()=>setHistoryPage(p=>p-1)}>Previous</button><span>Page {historyPage}</span><button type="button" disabled={!hasOlderPage||history.isFetching} className="disabled:opacity-40" onClick={()=>setHistoryPage(p=>p+1)}>Next</button></div>}
        </div>
        {loadError&&<div className="flex items-center justify-between gap-2 bg-red-50 px-4 py-2 text-xs text-red-700"><span>Notifications could not refresh.</span><button type="button" className="font-bold underline" onClick={refresh}>Retry</button></div>}
        <ScrollArea className="h-96">
          {visible.length > 0 ? (
            <div className="p-2 space-y-2">
              {visible.map((notification) => (
                <Card
                  key={notification.id}
                  className={`p-3 cursor-pointer transition-all hover:shadow-md ${
                    !notification.is_read ? getPriorityColor(notification.priority) : 'bg-white border-l-4 border-slate-200'
                  }`}
                  onClick={() => !busy && !notification.is_read && !requiresNoticeAcknowledgment(notification) && markAsReadMutation.mutate(notification.id)}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 mt-0.5">
                      {getNotificationIcon(notification.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-sm font-semibold ${!notification.is_read ? 'text-slate-900' : 'text-slate-600'}`}>
                          {notification.title}
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          className="h-8 w-8 p-0 flex-shrink-0"
                          disabled={busy||!deletableDepartmentNotice(notification,inbox.email)}
                          aria-label={requiresNoticeAcknowledgment(notification)?'Acknowledgment required before deletion':'Delete notification'}
                          title={requiresNoticeAcknowledgment(notification)?'Acknowledge this notice before deleting it':'Delete notification'}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            if(deletableDepartmentNotice(notification,inbox.email))deleteNotificationMutation.mutate(notification);
                          }}
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 break-words">{notification.message}</p>
                      {requiresNoticeAcknowledgment(notification)&&<div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-amber-700">Acknowledgment required</span><Button type="button" size="sm" variant="outline" className="min-h-9 text-xs" disabled={busy} title="Acknowledge receipt only; does not complete the associated task or update call status" onClick={e=>{e.stopPropagation();acknowledgeNoticeMutation.mutate(notification);}}>Acknowledge receipt</Button></div>}
                      <div className="flex items-center gap-2 mt-2">
                        <p className="text-xs text-slate-500">
                          {(() => {
                            const d = new Date(notification.created_date);
                            return isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
                          })()}
                        </p>
                        {canAccessPage(user,noticePage(notification))&&<Link to={createPageUrl(noticePage(notification))} className="text-xs font-bold text-blue-700 hover:underline" onClick={e=>{e.stopPropagation();if(!busy&&!notification.is_read&&!requiresNoticeAcknowledgment(notification))markAsReadMutation.mutate(notification.id);visit(noticePage(notification));setOpen(false);}}>Open tool</Link>}
                        {notification.action_url && (
                          <a
                            href={notification.action_url}
                            className="text-xs text-blue-600 hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            View →
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Bell className="w-12 h-12 text-slate-300 mb-3" />
              <p className="text-sm text-slate-500">{isLoading||(!inbox.loaded&&!loadError&&historyPage===0)?'Loading notifications…':historyPage>0?'No older notifications on this page':'No notifications in the last 7 days'}</p>
            </div>
          )}
          {historyPage===0&&inbox.recent.length>recentLimit&&<div className="p-3"><Button type="button" variant="outline" className="w-full min-h-10" onClick={()=>setRecentLimit(limit=>limit+DEPARTMENT_NOTICE_PAGE_SIZE)}>Load more · {visible.length} of {inbox.recent.length}</Button></div>}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}