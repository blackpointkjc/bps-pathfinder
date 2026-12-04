import { base44 } from '@/api/base44Client';
import { dedupeOperationalCalls,recordCadRealtimeEvent } from '@/lib/activeDispatchCalls';

const listeners = new Set();
let entityUnsubscribe = null;
let connectError = null;
let reconnectTimer = null;

const HIDDEN = new Set(['cleared', 'cancelled', 'canceled', 'closed', 'completed', 'resolved']);
const statusOf = call => String(call?.status || '').trim().toLowerCase();

function publishCallEvent(event) {
  recordCadRealtimeEvent(event);
  for (const listener of [...listeners]) {
    try { listener(event); } catch (error) { console.warn('[CAD realtime] listener failed', error); }
  }
}

export function applyConfirmedCallClearance(id, clearedAt) {
  if (!id || !clearedAt) return;
  publishCallEvent({type: 'update', id, data: {id, status: 'Cleared', time_cleared: clearedAt}});
}

function startEntitySubscription() {
  if (entityUnsubscribe || connectError) return;
  try {
    const unsubscribe = base44.entities.DispatchCall.subscribe(event => publishCallEvent(event));
    entityUnsubscribe = typeof unsubscribe === 'function' ? unsubscribe : () => {};
    connectError = null;
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  } catch (error) {
    connectError = error;
    console.warn('[CAD realtime] subscription unavailable; retrying shortly while fallback refresh remains active', error?.message || error);
    if (!reconnectTimer && listeners.size) {
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectError = null;
        if (listeners.size) startEntitySubscription();
      }, 5000);
    }
  }
}

function stopEntitySubscriptionIfIdle() {
  if (listeners.size || !entityUnsubscribe) return;
  try { entityUnsubscribe(); } catch {}
  entityUnsubscribe = null;
  connectError = null;
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

export function subscribeDispatchCallChanges(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  startEntitySubscription();
  return () => {
    listeners.delete(listener);
    stopEntitySubscriptionIfIdle();
  };
}

export function applyDispatchCallEvent(currentCalls, event, {
  hideClosed = true,
  limit = 500,
} = {}) {
  const current = Array.isArray(currentCalls) ? currentCalls : [];
  const type = String(event?.type || '').toLowerCase();
  const data = event?.data;
  const eventId = String(event?.id || data?.id || '');
  if (!eventId || !['create', 'update', 'delete'].includes(type)) return current;

  let next;
  if (type === 'delete') {
    next = current.filter(call => String(call?.id || '') !== eventId);
  } else {
    const normalized = { ...(data || {}), id: data?.id || event?.id };
    const index = current.findIndex(call => String(call?.id || '') === eventId);
    if (index >= 0) {
      next = [...current];
      next[index] = { ...current[index], ...normalized };
    } else {
      // An update to an old imported row is not proof it re-entered the live feed.
      // Source-sync reconciliation adds verified rows; genuine creates remain immediate.
      if (type === 'update') return current;
      next = [normalized, ...current];
    }
  }

  next = next.filter(call => {
    if (!call?.id) return false;
    if (hideClosed && (HIDDEN.has(statusOf(call)) || call.manual_dismissed === true)) return false;
    return true;
  });

  return dedupeOperationalCalls(next).slice(0, limit);
}
