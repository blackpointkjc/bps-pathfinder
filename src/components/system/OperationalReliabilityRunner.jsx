import { useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';

const DISPATCH_INTERVAL_MS = 2 * 60 * 1000;
const DISPATCH_CLAIM_MS = 90 * 1000;

const normalize = (value) => String(value || '').trim().toLowerCase();

function roleSet(user) {
  return new Set([
    normalize(user?.role),
    ...(Array.isArray(user?.additional_roles) ? user.additional_roles.map(normalize) : []),
  ].filter(Boolean));
}

function claimStorageKey(key, ttlMs) {
  try {
    const last = Number(localStorage.getItem(key) || 0);
    if (Number.isFinite(last) && Date.now() - last < ttlMs) return false;
    localStorage.setItem(key, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

async function withBrowserLock(name, callback) {
  if (navigator?.locks?.request) {
    return navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (!lock) return undefined;
      return callback();
    });
  }
  return callback();
}

export default function OperationalReliabilityRunner({ user }) {
  const dispatchRunning = useRef(false);
  const roles = roleSet(user);
  const canMonitorDispatch = roles.has('admin') || roles.has('dispatch') || roles.has('dispatcher')
    || roles.has('supervisor') || roles.has('cad_access') || roles.has('full_access')
    || Boolean(user?.dispatch_role);

  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;

    const runDispatchMonitor = async () => {
      if (!active || !canMonitorDispatch || dispatchRunning.current || document.hidden) return;
      if (!claimStorageKey('bps:auto-dispatch-monitor:last-run', DISPATCH_CLAIM_MS)) return;
      dispatchRunning.current = true;
      try {
        await withBrowserLock('bps-auto-dispatch-monitor', async () => {
          const response = await base44.functions.invoke('monitorAutoDispatchAssignments', {});
          const result = response?.data || response || {};
          if (result.error) throw new Error(result.error);
          window.dispatchEvent(new CustomEvent('bps-auto-dispatch-monitor-complete', { detail: result }));
        });
      } catch (error) {
        console.error('Automatic dispatch monitor failed:', error?.response?.data?.error || error?.message || error);
      } finally {
        dispatchRunning.current = false;
      }
    };

    runDispatchMonitor();
    const dispatchInterval = window.setInterval(runDispatchMonitor, DISPATCH_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) {
        runDispatchMonitor();
          }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      active = false;
      window.clearInterval(dispatchInterval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [user?.id, canMonitorDispatch]);

  return null;
}
