import {CAD_MANUAL_RECOVERY,isCadWorkspace,cadConnectionProblem} from '@/lib/cadRequestPolicy';
import {getConfirmedCadRead,getCadReadFailure} from '@/lib/cadSourceHealth';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getBase44RequestHealth, clearBase44ReadCacheMatching } from '@/api/base44Client';

// Observe the existing request/query state; this monitor makes no API reads.
export default function DataConnectionStatus() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(null);
  const [recovery, setRecovery] = useState('');
  const retryTimer = useRef();
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  const retryCad = () => {
    window.clearTimeout(retryTimer.current);
    const attempt = async () => {
      const wait = Math.max(0, (Date.parse(getBase44RequestHealth().criticalRetryAt || '') || 0) - Date.now());
      if (wait > 0) {
        setRecovery('Retry scheduled');
        retryTimer.current = window.setTimeout(attempt, Math.min(wait + 250, 30_000));
        return;
      }
      if (!navigator.onLine) {
        setRecovery('Reconnect to retry');
        return;
      }
      setRecovery('Refreshing CAD…');
      const officerQueue = queryClient.getQueryCache().find({ queryKey: ['myDispatchQueue'], exact: true });
      if (officerQueue?.isActive()) {
        clearBase44ReadCacheMatching('function:getMyDispatchQueue:');
        await queryClient.refetchQueries({ queryKey: ['myDispatchQueue'], exact: true }, { cancelRefetch: false });
      } else {
        const jobs = [];
        window.dispatchEvent(new CustomEvent(CAD_MANUAL_RECOVERY, { detail: { add: job => jobs.push(job) } }));
        await Promise.allSettled(jobs);
      }
      setRecovery('');
    };
    void attempt();
  };
  useEffect(() => {
    let stopped = false;
    const inspect = () => {
      if (stopped) return;
      const health = getBase44RequestHealth();
      const now=Date.now();
      const until=health.rateLimitedUntil?Date.parse(health.rateLimitedUntil):0;
      const retry=health.readRetryAt?Date.parse(health.readRetryAt):0;
      const recentThrottle=health.recentRateLimitAt?Date.parse(health.recentRateLimitAt):0;
      const throttled=Math.max(until,retry)>now;
      const queueAge=Number(health.oldestQueuedReadMs||0);
      // Transient 429s are already handled by the request scheduler. A global
      // banner for ordinary recovered query errors is misleading, especially
      // when CAD and the rest of the app are still processing fresh data.
      // Show only an unresolved queue blockage or multiple *current* failures
      // while the provider is actively rejecting requests.
      const failed=queryClient.getQueryCache().getAll().filter(query =>
        query.isActive() && query.state.status==='error'
        && now-Number(query.state.errorUpdatedAt||0)<30_000
        && (!query.state.dataUpdatedAt || query.state.dataUpdatedAt<query.state.errorUpdatedAt));
      const waiting=health.queuedReads>0 && queueAge>=60_000;
      const liveThrottle=throttled && recentThrottle>0 && now-recentThrottle<45_000;
      const page=document.querySelector('main[data-page]')?.dataset?.page;
      const cad=isCadWorkspace(page);
      const officerFailure=failed.some(q=>q.queryKey?.[0]==='myDispatchQueue');
      const cadProblem=cadConnectionProblem({now,confirmedAt:getConfirmedCadRead(),failure:getCadReadFailure(),criticalQueued:health.criticalQueuedReads||0,criticalWait:health.oldestCriticalQueuedReadMs||0,criticalRetryAt:Date.parse(health.criticalRetryAt||'')||0,officerError:officerFailure});
      const persistent=cad?cadProblem:waiting || (liveThrottle && failed.length>=3);
      setStatus(persistent ? {cad,rateLimited:cad?Date.parse(health.criticalRetryAt||"")>now||/429|throttl|rate limit/i.test(getCadReadFailure()):throttled,failed:failed.length,waiting,queue:cad?health.criticalQueuedReads:health.queuedReads,retryAt:health.criticalRetryAt} : null);
      // Individual query owners handle background retries without a global refetch.
    };
    const timer = window.setInterval(inspect, 5_000);
    window.addEventListener('online', inspect);
    inspect();
    return () => { stopped = true; window.clearInterval(timer); window.removeEventListener('online', inspect); };
  }, [queryClient]);
  if (!status) return null;
  return <div role="status" aria-live="polite" className="fixed bottom-2 right-2 z-[70] flex max-w-xs flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-slate-950/95 p-2 text-xs text-amber-100 shadow-sm">
    <div><div className="font-bold">{status.cad?'CAD data delayed':status.waiting ? 'Data is taking longer than expected' : 'Some data is reconnecting'}</div><div className="mt-1 text-[11px]">{status.cad?(status.rateLimited?'CAD requests are temporarily throttled. Showing last confirmed records; retrying when permitted.':'Live CAD read is delayed. Check the feed timestamp.'):status.rateLimited ? 'The server is limiting requests. Pathfinder will retry when it is ready.' : status.waiting ? `${status.queue} request${status.queue === 1 ? '' : 's'} awaiting the data service. You can retry when the queue clears.` : 'Some data could not load. Open the affected screen or retry once the service recovers.'}</div></div>
    {status.cad && <button type="button" onClick={retryCad}
      disabled={recovery === 'Retry scheduled' || recovery === 'Refreshing CAD…'}
      className="rounded-md border border-amber-600/60 bg-amber-950 px-2 py-1 text-xs font-semibold text-amber-100 disabled:opacity-70">
      {recovery || 'Retry CAD'}
    </button>}
  </div>;
}
