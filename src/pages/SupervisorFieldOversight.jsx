import {callZoneLabel} from '@/utils/districtLookup';
import DispatchDutyManager from '@/components/dispatch/DispatchDutyManager';
import {isDispatchDuty} from '@/lib/dispatchDuty';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { getCurrentDirectoryUser } from '@/lib/appDirectory';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, MapPin, RefreshCw, ShieldCheck, Signal, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MapContainer } from 'react-leaflet';
import ActiveCallMarkers from '@/components/map/ActiveCallMarkers';
import OtherUnitsLayer from '@/components/map/OtherUnitsLayer';
import PathfinderTileLayer, { MapThemeToggle, usePathfinderMapTheme } from '@/components/map/PathfinderTileLayer';
import TomTomSdkMapPreview from '@/components/map/LazyTomTomMap';
import 'leaflet/dist/leaflet.css';
import { toast } from 'sonner';
import { createPageUrl } from '../utils';
import { getOfficerLocationSnapshot, subscribeOfficerLocationChanges } from '@/lib/officerLocationHub';

const lower = value => String(value || '').trim().toLowerCase();
const elapsed = seconds => {
  const total = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return minutes ? `${minutes}m ${secs}s` : `${secs}s`;
};
const gpsAge = value => {
  if (!value) return 'No GPS fix';
  const age = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (age < 60) return `${age}s ago`;
  if (age < 3600) return `${Math.floor(age / 60)}m ago`;
  return `${Math.floor(age / 3600)}h ago`;
};
const validCoordinate = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
const validPosition = item => validCoordinate(item?.latitude) && validCoordinate(item?.longitude) && Math.abs(Number(item.latitude)) <= 90 && Math.abs(Number(item.longitude)) <= 180 && !(Number(item.latitude) === 0 && Number(item.longitude) === 0);
const validCoordinatePair = (latitude, longitude) => validCoordinate(latitude) && validCoordinate(longitude) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180 && !(Number(latitude) === 0 && Number(longitude) === 0);
const hasUsablePosition = item => validPosition(item) || validCoordinatePair(item?.coarse_latitude, item?.coarse_longitude) || validCoordinatePair(item?.last_known_latitude, item?.last_known_longitude);
const effectiveGpsTimestamp = item => [item?.gps_updated_at, item?.coarse_gps_updated_at, item?.last_gps_updated_at].filter(Boolean).sort((a,b) => new Date(b).getTime() - new Date(a).getTime())[0];
const effectiveLocationLabel = item => item?.current_location || item?.assigned_location || item?.location || (hasUsablePosition(item) ? 'GPS position available' : 'Location unavailable');
export default function SupervisorFieldOversight() {
  const navigate = useNavigate();
  const { data: supervisorUser } = useQuery({queryKey:['currentUser'],queryFn:()=>getCurrentDirectoryUser()});
  const [workingId, setWorkingId] = useState('');
  const [mapTheme, setMapTheme] = usePathfinderMapTheme();
  const [useTomTom,setUseTomTom]=useState(true);
  const [tomTomFailed,setTomTomFailed]=useState(false);
  const { data: welfarePayload = {}, isLoading: welfareLoading, error: welfareError, refetch: refetchWelfare, isFetching } = useQuery({
    queryKey: ['supervisorFieldOversight', supervisorUser?.id],
    queryFn: async () => {
      const response = await base44.functions.invoke('getSupervisorWelfareBoard', {});
      const data = response?.data || response || {};
      if (data.error) throw new Error(data.error);
      return data;
    },
    // One supervisor snapshot replaces three competing polling loops. Keep the
    // last good snapshot on screen while a refresh is in flight.
    refetchInterval: 60000,
    refetchOnWindowFocus: false,
    staleTime: 30000,
    retry: (failureCount, error) => failureCount < 1 && !/rate limit|too many requests|\b429\b/i.test(String(error?.message || error || '')),
    retryDelay: 3000,
  });

  const { data: locationPayload = {}, refetch: refetchLocations } = useQuery({
    queryKey: ['supervisorCanonicalLocations',supervisorUser?.id],
    queryFn: () => getOfficerLocationSnapshot(),
    refetchInterval: 60000,
    refetchOnWindowFocus: false,
    staleTime: 15000,
  });

  const board = welfarePayload.board || [];
  const welfareChecks = welfarePayload.welfare_checks || [];
  const supervisorRequests = welfarePayload.supervisor_requests || [];
  const displayByEmail = welfarePayload.display_by_email || {};
  const allowedOfficerEmails = useMemo(() => new Set(welfarePayload.visible_officer_emails || []), [welfarePayload.visible_officer_emails]);
  const onlineUnits = useMemo(() => {
    const byOfficer = new Map();
    for (const unit of (locationPayload.users || []).filter(item => !isDispatchDuty(item)&&item?.session_active === true && allowedOfficerEmails.has(lower(item.officer_email || item.email)))) {
      const key = lower(unit?.officer_email || unit?.email || unit?.id);
      if (!key) continue;
      const current = byOfficer.get(key);
      if (!current || new Date(unit?.last_update || unit?.last_updated || 0).getTime() >= new Date(current?.last_update || current?.last_updated || 0).getTime()) {
        byOfficer.set(key, unit);
      }
    }
    return [...byOfficer.values()];
  }, [locationPayload.users, allowedOfficerEmails]);
  // Reconcile the Unit Status panel against the current CAD assignment board.
  // A browser GPS heartbeat or yesterday's current_call_info never proves that
  // an officer is currently dispatched. Preserve a manually selected Busy state
  // when it is not linked to a stale call.
  const liveUnits = useMemo(() => onlineUnits.map(unit => {
    const assigned=(welfarePayload.board||[]).filter(row=>lower(row.officer_email)===lower(unit.officer_email||unit.email)).sort((a,b)=>Date.parse(b.assigned_at||0)-Date.parse(a.assigned_at||0))[0];
    const raw=lower(unit.status);
    const stale= ['dispatched','enroute','en route','on scene'].includes(raw);
    const status=assigned ? ['enroute','en_route'].includes(lower(assigned.assignment_status))?'Enroute':lower(assigned.assignment_status)==='on_scene'?'On Scene':'Dispatched'
      : stale?'Available':unit.status||'Signed In';
    return {...unit,status,current_call_id:assigned?.call_id||'',current_call_info:assigned?[assigned.incident,assigned.location].filter(Boolean).join(' · '):''};
  }).filter(unit=>lower(unit.status)!=='out of service'),[onlineUnits,welfarePayload.board]);
  const activeCalls = welfarePayload.active_calls || [];
  const officerLabel = unit => displayByEmail[lower(unit?.officer_email || unit?.email)] || [unit?.rank, unit?.last_name].filter(Boolean).join(' ') || 'Officer';
  const mappedUnits = useMemo(() => onlineUnits.filter(unit => unit?.show_on_map !== false && hasUsablePosition(unit)), [onlineUnits]);
  const attention = useMemo(() => board.filter(row => row.overdue), [board]);
  const attentionCount = attention.length + supervisorRequests.length + welfareChecks.filter(check => lower(check.status) === 'pending').length;
  const pendingWelfare = useMemo(() => welfareChecks.filter(check => lower(check.status) === 'pending'), [welfareChecks]);
  const pendingAck = useMemo(() => board.filter(row => lower(row.assignment_status) === 'pending'), [board]);
  const missingGps = useMemo(() => onlineUnits.filter(row => !hasUsablePosition(row)), [onlineUnits]);
  const uniqueOfficers = useMemo(() => new Set(board.map(row => row.unit_id)).size, [board]);

  useEffect(() => {
    let timer;
    const scheduleRefresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => refetchWelfare(), 600);
    };
    const onLocationChanged = () => {
      scheduleRefresh();
      refetchLocations();
    };
    const recoverOversight = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        refetchWelfare();
        refetchLocations();
      }, 200);
    };
    const unsubscribers = [subscribeOfficerLocationChanges(onLocationChanged)];
    for (const entity of ['CallAssignment','OfficerWelfareCheck','CallStatusLog','DispatchCall']) {
      try {
        const unsub = base44.entities[entity].subscribe(scheduleRefresh);
        if (typeof unsub === 'function') unsubscribers.push(unsub);
      } catch {}
    }
    window.addEventListener('bps-operational-resume', recoverOversight);
    window.addEventListener('online', recoverOversight);
    window.addEventListener('pageshow', recoverOversight);
    return () => {
      window.clearTimeout(timer);
      unsubscribers.forEach(fn => fn());
      window.removeEventListener('bps-operational-resume', recoverOversight);
      window.removeEventListener('online', recoverOversight);
      window.removeEventListener('pageshow', recoverOversight);
    };
  }, [refetchWelfare, refetchLocations]);

  const refreshAll = async () => Promise.all([refetchWelfare(), refetchLocations()]);
  const openCad = callOrRow => {
    const callId = callOrRow?.call_id || callOrRow?.id;
    navigate(`${createPageUrl('CADCenter')}?section=live&tool=command${callId ? `&call_id=${encodeURIComponent(callId)}` : ''}`);
  };
  const escalateWelfareCheck = async check => {
    if (!check?.id || workingId) return;
    setWorkingId(check.id);
    try {
      const response = await base44.functions.invoke('manageOfficerWelfare', { action:'escalate', check_id:check.id, note:'Supervisor escalated pending welfare check.' });
      const data = response?.data || response || {};
      if (data.error) throw new Error(data.error);
      toast.success('Welfare check escalated to emergency traffic.');
      await refetchWelfare();
    } catch (e) { toast.error(e?.response?.data?.error || e?.message || 'Unable to escalate welfare check'); }
    finally { setWorkingId(''); }
  };

  const escalate = async row => {
    if (!row.overdue || workingId) return;
    setWorkingId(row.assignment_id);
    try {
      const reason = lower(row.assignment_status) === 'pending' ? `Assignment acknowledgement overdue after ${elapsed(row.elapsed_seconds)}` : `Officer welfare timer overdue after ${elapsed(row.elapsed_seconds)}`;
      const response = await base44.functions.invoke('escalateCadWelfare', { call_id: row.call_id, unit_id: row.unit_id, reason });
      const data = response?.data || response || {};
      if (data.error) throw new Error(data.error);
      toast.success(data.duplicate ? 'This welfare escalation was already sent.' : 'Welfare escalation sent to command staff and added to the CAD timeline.');
      await refetchWelfare();
    } catch (e) { toast.error(e?.message || 'Unable to escalate welfare condition'); }
    finally { setWorkingId(''); }
  };

  return <div className="min-h-screen bg-[#07111d] text-slate-100">
    <div className="border-b border-slate-800 bg-[#0a1421] px-4 py-5 md:px-7">
      <div className="mx-auto max-w-[1700px]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><div className="text-[10px] font-black uppercase tracking-[0.22em] text-cyan-400">Supervisor Operations</div><h1 className="mt-1 flex items-center gap-2 text-2xl font-black md:text-3xl"><ShieldCheck className="h-7 w-7 text-cyan-300"/>Supervisor Operations Overview</h1><p className="mt-2 max-w-3xl text-sm text-slate-400">See where officers are, what calls are active, who is assigned, unit status, GPS freshness, acknowledgement timing, and welfare conditions from one supervisor-only page.</p></div>
          <div className="flex flex-wrap gap-2"><MapThemeToggle theme={mapTheme} onChange={setMapTheme}/><Button variant="outline" onClick={refreshAll} disabled={isFetching}><RefreshCw className={`mr-2 h-4 w-4 ${isFetching?'animate-spin':''}`}/>Refresh</Button><Button onClick={()=>openCad({})} className="bg-blue-700 hover:bg-blue-600"><ExternalLink className="mr-2 h-4 w-4"/>Open CAD Center</Button></div>
        </div>
        <nav aria-label="Supervisor operations tabs" className="mt-5 flex flex-wrap gap-2 border-t border-slate-800 pt-4">
          <button type="button" aria-current="page" className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-black text-slate-950">Live Field Oversight</button>
          <button type="button" onClick={()=>navigate(`${createPageUrl('SupervisorCenter')}?section=dutytimeline`)} className="rounded-lg border border-slate-600 bg-slate-900 px-4 py-2 text-sm font-bold text-slate-100 hover:border-cyan-400 hover:text-cyan-300">Daily Duty Timeline</button>
        </nav>
      </div>
    </div>

    <main className="mx-auto max-w-[1700px] space-y-5 p-4 md:p-6">
      <DispatchDutyManager user={supervisorUser} onChange={refreshAll}/>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Metric icon={Users} label="Signed-In Units" value={onlineUnits.length}/><Metric icon={MapPin} label="Units on Map" value={mappedUnits.length}/><Metric icon={Clock3} label="Active Calls" value={activeCalls.length}/><Metric icon={Users} label="Officers Assigned" value={uniqueOfficers}/><Metric icon={AlertTriangle} label="Needs Attention" value={attentionCount} tone={attentionCount?'red':''}/><Metric icon={Signal} label="GPS Missing" value={missingGps.length} tone={missingGps.length?'amber':''}/>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.65fr_.9fr]">
        <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#0b1725]"><div className="flex items-center justify-between border-b border-slate-700 px-4 py-3"><div><h2 className="font-black">TomTom Live Operational Map</h2><p className="text-xs text-slate-500">Live, low-accuracy and last-known officer positions from the same CAD location feed</p></div><div className="flex gap-3 text-[10px] font-bold"><span className="text-cyan-300">● OFFICER</span><span className="text-red-300">● ACTIVE CALL</span></div></div><div className="relative h-[480px] min-h-[360px] w-full">{useTomTom&&!tomTomFailed&&navigator.onLine ? <TomTomSdkMapPreview embedded allowBlankMapFallback mapTheme={mapTheme} activeCalls={activeCalls} otherUnits={mappedUnits} onCallClick={openCad} onMapUnavailable={()=>setTomTomFailed(true)}/> : <MapContainer center={[37.5407,-77.4360]} zoom={11} className="h-full w-full" zoomControl><PathfinderTileLayer theme={mapTheme}/><ActiveCallMarkers calls={activeCalls} onCallClick={openCad}/><OtherUnitsLayer units={mappedUnits} currentUserId={null}/></MapContainer>}{(tomTomFailed||!useTomTom)&&<button type="button" className="absolute bottom-3 left-3 z-[600] rounded-lg border border-cyan-500 bg-slate-950/95 px-3 py-2 text-xs text-white" onClick={()=>{setUseTomTom(true);setTomTomFailed(false)}}>Retry TomTom live map</button>}</div></div>

        <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#0b1725]"><div className="border-b border-slate-700 px-4 py-3"><h2 className="font-black">Unit Status</h2><p className="text-xs text-slate-500">Dispatch-ready signed-in officers; signed-in OOS units remain visible on the map</p></div><div className="max-h-[480px] divide-y divide-slate-800 overflow-y-auto">{liveUnits.length===0?<div className="p-8 text-center text-sm text-slate-500">No signed-in units.</div>:liveUnits.map(unit=><div key={unit.id || unit.officer_email} className="p-3"><div className="flex items-start justify-between gap-2"><div><div className="font-bold">{unit.unit_number?`Unit ${unit.unit_number} · `:''}{officerLabel(unit)}</div><div className="mt-1 text-xs text-slate-400">{effectiveLocationLabel(unit)}</div></div><Badge variant="outline" className="border-slate-600 text-slate-200">{String(unit.status||'Signed In').toUpperCase()}</Badge></div><div className="mt-2 flex flex-wrap gap-2 text-[10px]"><span className={hasUsablePosition(unit)?'text-emerald-300':'text-amber-300'}>{hasUsablePosition(unit)?`GPS ${gpsAge(effectiveGpsTimestamp(unit))}`:'GPS unavailable'}</span>{unit.current_call_info&&<span className="text-cyan-300">{unit.current_call_info}</span>}</div></div>)}</div></div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#0b1725]"><div className="border-b border-slate-700 px-4 py-3"><h2 className="font-black">Current Calls</h2><p className="text-xs text-slate-500">Supervisor read-only call overview — open CAD for dispatch actions</p></div><div className="max-h-[520px] divide-y divide-slate-800 overflow-y-auto">{activeCalls.length===0?<div className="p-8 text-center text-sm text-slate-500">No active calls.</div>:activeCalls.map(call=>{const assigned=board.filter(row=>String(row.call_id)===String(call.id));return <button key={call.id} type="button" onClick={()=>openCad(call)} className="block w-full p-4 text-left hover:bg-slate-900/60"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-black text-cyan-300">CAD {call.agency_cad_number||call.bps_reference||call.call_id||call.id}</div><div className="mt-1 font-black">{call.incident||'Call for Service'}</div></div><Badge variant="outline" className="border-slate-600 text-slate-200">{String(call.status||'ACTIVE').toUpperCase()}</Badge></div><div className="mt-2 flex items-start gap-2 text-xs text-slate-400"><MapPin className="mt-0.5 h-3.5 w-3.5"/>{call.location||'Location not listed'} · {callZoneLabel(call)}</div><div className="mt-2 text-xs text-slate-300">Assigned: {assigned.length?assigned.map(row=>row.unit_number?`Unit ${row.unit_number}`:row.officer_name).join(', '):'No active assignment shown'}</div></button>})}</div></div>

        <div className="overflow-hidden rounded-2xl border border-slate-700 bg-[#0b1725]"><div className="border-b border-slate-700 px-4 py-3"><h2 className="font-black">Supervisor Attention</h2><p className="text-xs text-slate-500">Supervisor requests, acknowledgements, and active officer welfare checks</p></div>{welfareLoading && !welfarePayload.success?<div className="p-8 text-center text-sm text-slate-500">Loading supervisor operations…</div>:welfareError && !welfarePayload.success?<div className="p-4 text-sm text-red-300">Supervisor data is reconnecting. The last successful view will remain available after the next refresh.</div>:<div className="divide-y divide-slate-800">{supervisorRequests.map(request=><div key={`supervisor-${request.id}`} className="bg-purple-950/20 p-4"><div className="flex flex-wrap items-center gap-2"><Badge className="bg-purple-700">SUPERVISOR REQUESTED</Badge><span className="text-xs font-black text-cyan-300">CAD {request.cad_number}</span></div><div className="mt-2 font-black">{request.requested_by || 'Officer'} needs a supervisor</div><div className="mt-1 text-xs text-slate-400">{request.incident} · {request.location || 'Location not listed'}</div><div className="mt-2 grid grid-cols-2 gap-2"><Info label="Waiting" value={elapsed(request.elapsed_seconds)} alert/><Info label="Status" value="AWAITING SUPERVISOR" alert/></div><div className="mt-3"><Button size="sm" onClick={()=>openCad({call_id:request.call_id})} className="w-full bg-purple-700 hover:bg-purple-600">Open CAD / Respond</Button></div></div>)}{pendingWelfare.map(check=><div key={check.id} className="bg-red-950/15 p-4"><div className="flex flex-wrap items-center gap-2"><Badge className="bg-red-700">WELFARE PENDING</Badge><span className="text-xs font-black text-cyan-300">CAD {check.cad_number}</span></div><div className="mt-2 font-black">{check.officer_display_name || 'Officer'}</div><div className="mt-2 grid grid-cols-2 gap-2"><Info label="Waiting" value={elapsed(check.elapsed_seconds)} alert/><Info label="Status" value="AWAITING RESPONSE" alert/></div><div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={()=>openCad({call_id:check.call_id})} className="flex-1">View CAD</Button><Button size="sm" onClick={()=>escalateWelfareCheck(check)} disabled={!!workingId} className="flex-1 bg-red-700 hover:bg-red-600">Emergency Escalate</Button></div></div>)}{attention.map(row=><div key={row.assignment_id} className="bg-red-950/15 p-4"><div className="flex flex-wrap items-center gap-2"><Badge className="bg-red-700">ATTENTION</Badge><span className="text-xs font-black text-cyan-300">CAD {row.cad_number}</span></div><div className="mt-2 font-black">{row.unit_number?`Unit ${row.unit_number} · `:''}{row.officer_name}</div><div className="mt-1 text-xs text-slate-400">{row.incident} · {row.location}</div><div className="mt-2 grid grid-cols-2 gap-2"><Info label="Timer" value={elapsed(row.elapsed_seconds)} alert/><Info label="GPS" value={gpsAge(row.gps_updated_at)} alert={!row.gps_updated_at}/></div><div className="mt-3 flex gap-2"><Button size="sm" variant="outline" onClick={()=>openCad(row)} className="flex-1">View CAD</Button><Button size="sm" onClick={()=>escalate(row)} disabled={!!workingId} className="flex-1 bg-red-700 hover:bg-red-600">Escalate Welfare</Button></div></div>)}{supervisorRequests.length===0&&pendingWelfare.length===0&&attention.length===0&&pendingAck.length===0&&<div className="p-8 text-center"><CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-emerald-400"/><div className="font-bold text-emerald-300">No supervisor attention items</div><div className="mt-1 text-xs text-slate-500">No supervisor requests, welfare checks, or acknowledgement issues are pending.</div></div>}{supervisorRequests.length===0&&pendingWelfare.length===0&&attention.length===0&&pendingAck.length>0&&<div className="p-5 text-sm text-amber-300">{pendingAck.length} assignment{pendingAck.length===1?' is':'s are'} currently awaiting officer acknowledgement.</div>}</div>}</div>
      </section>
    </main>
  </div>;
}

function Metric({icon:Icon,label,value,tone=''}){const classes=tone==='red'?'border-red-700/70 bg-red-950/25 text-red-300':tone==='amber'?'border-amber-700/60 bg-amber-950/20 text-amber-300':'border-slate-700 bg-[#0b1725] text-white';return <div className={`rounded-xl border p-4 ${classes}`}><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500"><Icon className="h-4 w-4"/>{label}</div><div className="mt-2 text-3xl font-black">{value}</div></div>}
function Info({label,value,alert=false}){return <div className={`rounded-lg border p-3 ${alert?'border-red-700/60 bg-red-950/20':'border-slate-700 bg-slate-950/40'}`}><div className="text-[9px] font-bold uppercase text-slate-500">{label}</div><div className={`mt-1 text-xs font-black ${alert?'text-red-300':'text-slate-200'}`}>{value}</div></div>}
