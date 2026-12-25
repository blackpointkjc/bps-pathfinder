import {isDispatchDuty} from '@/lib/dispatchDuty';
import { comparePersonnel } from '@/utils/rankPolicy';
import { getAppDirectory } from '@/lib/appDirectory';
import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { normalizeRank } from '@/utils/rankDisplay';
import { applyOfficerLocationEvent, getOfficerLocationSnapshot, subscribeOfficerLocationChanges } from '@/lib/officerLocationHub';

const STATUS_ORDER = ['All','Available','Dispatched','Enroute','On Scene','Busy','Distress','Out of Service'];
const STATUS_META = {
  Available: { short: 'AVAIL', dot: 'bg-green-400', badge: 'bg-green-900/40 text-green-300 border-green-700/50' },
  Dispatched: { short: 'DISP', dot: 'bg-cyan-400', badge: 'bg-cyan-900/40 text-cyan-300 border-cyan-700/50' },
  Enroute: { short: 'ENRT', dot: 'bg-yellow-400', badge: 'bg-yellow-900/40 text-yellow-300 border-yellow-700/50' },
  'On Scene': { short: 'SCNE', dot: 'bg-blue-400', badge: 'bg-blue-900/40 text-blue-300 border-blue-700/50' },
  Busy: { short: 'BUSY', dot: 'bg-orange-400', badge: 'bg-orange-900/40 text-orange-300 border-orange-700/50' },
  Distress: { short: 'DSTR', dot: 'bg-red-500', badge: 'bg-red-900/60 text-red-200 border-red-600/60' },
  'Out of Service': { short: 'OOS', dot: 'bg-slate-500', badge: 'bg-slate-800 text-slate-300 border-slate-600' },
};

const displayName = (unit) => {
  const rank = normalizeRank(unit?.rank);
  const last = String(unit?.last_name || '').trim();
  if (rank && last) return `${rank} ${last}`.toUpperCase();
  if (last) return last.toUpperCase();
  if (unit?.unit_number) return `UNIT-${unit.unit_number}`;
  const lastFromName=String(unit?.full_name||'').trim().split(/\s+/).pop();
  return lastFromName?`${rank||'Officer'} ${lastFromName}`.toUpperCase():'OFFICER';
};

function isDispatchOrAdmin(user) {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'dispatch') return true;
  // dispatch_role / is_supervisor are the actual fields Dispatch Center and
  // Command Dashboard use to grant CAD/dispatch access (see hasDispatchAccess
  // in DispatchCenter.jsx and isDispatchOrAdmin in CommandDashboard.jsx). This
  // check previously omitted them, so a dispatcher granted access only via
  // dispatch_role could open Dispatch Center but never saw the distress
  // controls here.
  if (user.dispatch_role === true || user.is_supervisor === true) return true;
  return (user.additional_roles || []).some(r => ['full_access', 'dispatch', 'supervisor', 'cad_access'].includes(String(r).toLowerCase()));
}

export default function CADUnitStatusBoard({ units = [], compact = false, currentUser = null }) {
  const [filter, setFilter] = useState('All');
  const [pendingId, setPendingId] = useState(null);
  const [canonicalUnits, setCanonicalUnits] = useState([]);
  const [canonicalLoaded, setCanonicalLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const sync = async (force = false) => {
      try {
        const [payload, directorySnapshot] = await Promise.all([getOfficerLocationSnapshot({ force }), getAppDirectory().catch(() => null)]);
        if (!active) return;
        // The canonical `units` feed is built from Manage Users and includes
        // signed-out personnel resolved as Out of Service. `users` is live-only.
        const roster = [...(Array.isArray(payload.units) ? payload.units : [])];
        const ids = new Set(roster.map(row => String(row.user_id || row.id)));
        for (const person of directorySnapshot?.users || []) {
          if (!person.id || !person.email || !Array.isArray(person.additional_roles) || !person.additional_roles.includes('officer') || person.termination_date || ids.has(String(person.id)) || roster.some(row => String(row.email || row.officer_email || '').toLowerCase() === String(person.email).toLowerCase())) continue;
          roster.push({ ...person, status: person.status || 'Status unconfirmed', session_active: false, presence_online: false, connection_stale: true, roster_source: 'directory_fallback' });
        }
        setCanonicalUnits(roster);
        setCanonicalLoaded(true);
      } catch {
        // Keep rendering the parent feed if the canonical refresh is temporarily unavailable.
      }
    };
    sync();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') sync();
    }, 60000);
    let realtimeTimer;
    const unsubscribeLocations = subscribeOfficerLocationChanges((event) => {
      setCanonicalUnits(prev => applyOfficerLocationEvent(prev, event));
      setCanonicalLoaded(true);
      window.clearTimeout(realtimeTimer);
      realtimeTimer = window.setTimeout(() => sync(true), 1500);
    });
    const onOperationalResume = () => sync(true);
    const onStatusChanged = (event) => {
      const detail = event?.detail || {};
      window.clearTimeout(realtimeTimer);
      realtimeTimer = window.setTimeout(() => sync(true), 1500);
      if (detail.email && detail.status) {
        setCanonicalUnits(prev => prev.map(unit => String(unit.email || unit.officer_email || '').toLowerCase() === String(detail.email).toLowerCase()
          ? { ...unit, status: detail.status, last_updated: new Date().toISOString(), last_update: new Date().toISOString() }
          : unit));
      }
    };
    window.addEventListener('bps-officer-status-changed', onStatusChanged);
    window.addEventListener('bps-operational-resume', onOperationalResume);
    return () => {
      active = false;
      clearInterval(timer);
      window.clearTimeout(realtimeTimer);
      unsubscribeLocations?.();
      window.removeEventListener('bps-officer-status-changed', onStatusChanged);
      window.removeEventListener('bps-operational-resume', onOperationalResume);
    };
  }, []);

  // An empty canonical response means there are no active officers. It must not
  // fall back to the parent's stale roster and resurrect signed-out/OOS units.
  const sourceUnits = canonicalLoaded ? canonicalUnits : units;
  const rosterUnits = useMemo(() => (sourceUnits || []).filter(u =>
    u?.status && !isDispatchDuty(u)
  ).sort(comparePersonnel), [sourceUnits]);
  const activeUnits = useMemo(() => rosterUnits.filter(u =>
    u.status !== 'Out of Service'
  ), [rosterUnits]);
  const counts = useMemo(() => Object.fromEntries(STATUS_ORDER.slice(1).map(status => [
    status,
    status === 'Out of Service'
      ? rosterUnits.filter(u => u.status === 'Out of Service').length
      : activeUnits.filter(u => u.status === status).length,
  ])), [rosterUnits, activeUnits]);
  const filtered = filter === 'Out of Service'
    ? rosterUnits.filter(u => u.status === 'Out of Service')
    : filter === 'All' ? rosterUnits : activeUnits.filter(u => u.status === filter);
  const statusUnits = rosterUnits;
  const canManageDistress = isDispatchOrAdmin(currentUser);

  const triggerDistress = async (unit) => {
    const officerId = unit.user_id || unit.id;
    if (!officerId) return;
    setPendingId(officerId);
    try {
      const res = await base44.functions.invoke('manageOfficerDistress', { action: 'activate', officer_id: officerId });
      const payload = res?.data || res || {};
      if (payload.error) throw new Error(payload.error);
      toast.error(`🚨 DISTRESS ACTIVATED — UNIT ${unit.unit_number || unit.label || ''}`.trim(), { duration: 8000 });
      window.dispatchEvent(new CustomEvent('officer-distress-activated', { detail: { officer_id: officerId } }));
    } catch (e) {
      toast.error(e?.message || 'Unable to trigger distress');
    } finally {
      setPendingId(null);
    }
  };

  const clearDistress = async (unit) => {
    const officerId = unit.user_id || unit.id;
    if (!officerId) return;
    setPendingId(officerId);
    try {
      const res = await base44.functions.invoke('manageOfficerDistress', { action: 'clear', officer_id: officerId });
      const payload = res?.data || res || {};
      if (payload.error) throw new Error(payload.error);
      toast.success('Distress cleared — unit returned to Available');
      window.dispatchEvent(new CustomEvent('officer-distress-cleared', { detail: { officer_id: officerId } }));
    } catch (e) {
      toast.error(e?.message || 'Unable to clear distress');
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#08111b]">
      <div className="flex items-center gap-2 border-b border-[#1e2d4a] bg-gradient-to-r from-[#0e1726] to-[#0a1220] px-3 py-2.5">
        <span className="h-2 w-2 rounded-full bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,.8)]" />
        <div className="min-w-0">
          <div className="text-[10px] font-black tracking-[0.18em] text-blue-200">UNIT STATUS</div>
          <div className="text-[8px] text-slate-500">Live CAD roster</div>
        </div>
        <span className="ml-auto rounded-full border border-blue-700/50 bg-blue-950/50 px-2.5 py-1 text-[9px] font-black text-blue-200">{statusUnits.length}</span>
      </div>

      <div className="flex overflow-x-auto border-b border-[#1e2d4a] bg-[#080d18] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {STATUS_ORDER.slice(1).map(status => {
          const meta = STATUS_META[status];
          return (
            <button key={status} onClick={() => setFilter(filter === status ? 'All' : status)}
              className={`min-w-[58px] flex-1 border-r border-[#1e2d4a] px-1.5 py-2.5 last:border-r-0 ${filter === status ? 'bg-blue-950/40 ring-inset ring-1 ring-blue-700/40' : 'hover:bg-slate-900/70'}`}>
              <div className={`text-base font-black ${
                status === 'Available' ? 'text-green-400' :
                status === 'Enroute' ? 'text-yellow-400' :
                status === 'On Scene' ? 'text-blue-400' :
                status === 'Busy' ? 'text-orange-400' :
                status === 'Distress' ? 'text-red-400' : 'text-slate-400'
              }`}>{counts[status] || 0}</div>
              <div className="mt-0.5 text-[7px] font-black tracking-widest text-slate-500">{meta.short}</div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 border-b border-[#1e2d4a] bg-[#0b1320] px-2.5 py-2">
        <select value={filter} onChange={e => setFilter(e.target.value)} className="h-8 min-w-0 flex-1 rounded-lg border border-blue-700/50 bg-[#07101c] px-2 text-[9px] font-black tracking-wide text-blue-100 outline-none">
          {STATUS_ORDER.map(status => <option key={status} value={status}>{status.toUpperCase()}</option>)}
        </select>
        <span className="whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[8px] font-bold text-slate-500">{filtered.length}/{statusUnits.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="py-6 text-center text-[9px] font-mono tracking-widest text-slate-600">NO UNITS IN THIS STATUS</div>
        ) : filtered.map(unit => {
          const meta = STATUS_META[unit.status] || STATUS_META['Out of Service'];
          const officerId = unit.user_id || unit.id;
          const isDistress = unit.status === 'Distress';
          const busy = pendingId === officerId;
          return (
            <div key={unit.id || unit.email} className={`mx-2 my-1 flex items-center gap-2.5 rounded-xl border px-2.5 ${compact ? 'py-2' : 'py-2.5'} ${isDistress ? 'border-red-700/50 bg-red-950/30' : 'border-slate-800 bg-[#0d1623] hover:border-blue-800/50 hover:bg-[#111c2b]'}`}>
              {unit.profile_photo_url ? (
                <img src={unit.profile_photo_url} alt="" className="h-8 w-8 flex-none rounded-full border border-slate-700 object-cover" />
              ) : (
                <div className="flex h-8 w-8 flex-none items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-[9px] font-black text-slate-300">{String(unit.last_name || unit.full_name || '?').slice(0,1).toUpperCase()}</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5"><span className={`h-1.5 w-1.5 flex-none rounded-full ${meta.dot} ${isDistress ? 'animate-pulse' : ''}`} /><div className="truncate text-[10px] font-black text-white" title={displayName(unit)}>{displayName(unit)}</div></div>
                {(unit.unit_number || unit.current_call_info) && <div className="mt-0.5 truncate text-[8px] text-slate-500">{unit.unit_number ? `UNIT-${unit.unit_number}` : ''}{unit.unit_number && unit.current_call_info ? ' · ' : ''}{unit.current_call_info || ''}</div>}
                {unit.connection_stale && <div className="mt-0.5 flex items-center gap-1 text-[8px] font-black text-amber-300" title="The officer is still signed in, but the browser heartbeat is stale. Pathfinder will recover the session when the device wakes."><AlertTriangle className="h-2.5 w-2.5" /> CONNECTION STALE</div>}
              </div>
              <span className={`flex-none rounded border px-1.5 py-0.5 text-[8px] font-bold ${meta.badge}`}>{meta.short}</span>
              {canManageDistress && (
                isDistress ? (
                  <button
                    type="button"
                    onClick={() => clearDistress(unit)}
                    disabled={busy}
                    title="Clear officer distress"
                    className="flex-none rounded border border-green-600/60 bg-green-900/40 px-1.5 py-0.5 text-[8px] font-bold text-green-300 hover:bg-green-800/60 disabled:opacity-50"
                  >
                    {busy ? '…' : 'CLR'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => triggerDistress(unit)}
                    disabled={busy}
                    title="Trigger officer distress for this unit"
                    className="flex-none flex items-center gap-0.5 rounded border border-red-700/60 bg-red-950/50 px-1.5 py-0.5 text-[8px] font-bold text-red-300 hover:bg-red-900/60 disabled:opacity-50"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />{busy ? '…' : 'DSTR'}
                  </button>
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}