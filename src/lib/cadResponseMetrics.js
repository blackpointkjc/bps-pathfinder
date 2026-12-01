/**
 * Response-time measurement for Pathfinder CAD.
 *
 * The majority of DispatchCall rows are monitored agency incidents mirrored from
 * the public CAD feed. They never receive a BPS dispatch, arrival or clearance,
 * so averaging them with officer work produced empty/meaningless response times.
 *
 * Real response numbers exist only where officers acted. Those transitions are
 * stored on three records:
 *   CallAssignment — assigned_at, accepted_at, cleared_at per unit
 *   CallStatusLog  — verified unit_enroute / unit_on_scene / unit_cleared events
 *   DispatchCall   — time_dispatched / time_on_scene / time_cleared when dispatch
 *                    or the last clearing unit wrote them back
 * This module joins them and derives every stage from the best available stamp.
 */

export const UNIT_EVENTS = new Set([
  'unit_dispatched',
  'unit_acknowledged',
  'unit_enroute',
  'unit_on_scene',
  'unit_cleared',
  'call_cleared',
]);

const DISPATCH_EVENTS = ['unit_dispatched', 'unit_acknowledged', 'unit_enroute', 'unit_on_scene', 'unit_cleared'];
const CLEAR_EVENTS = ['unit_cleared', 'call_cleared'];

const stamp = value => {
  const ms = Date.parse(value || '');
  return Number.isFinite(ms) ? ms : null;
};

const minutes = (from, to) => {
  if (from == null || to == null || to < from) return null;
  return (to - from) / 60000;
};

const median = values => {
  const list = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!list.length) return null;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
};

const earliest = values => {
  const list = values.filter(value => Number.isFinite(value));
  return list.length ? Math.min(...list) : null;
};

const latest = values => {
  const list = values.filter(value => Number.isFinite(value));
  return list.length ? Math.max(...list) : null;
};

export const responseDuration = value => {
  if (value == null) return '—';
  if (value < 1) return `${Math.round(value * 60)}s`;
  return `${value.toFixed(1)} min`;
};

const callKey = call => String(call.original_call_id || call.id || '');

const reference = call =>
  String(call.agency_cad_number || call.bps_reference || call.call_id || call.id || '');

export function buildResponseMetrics({ assignments = [], logs = [], calls = [], monitored = 0 }) {
  const callsByKey = new Map();
  for (const call of calls) {
    const key = callKey(call);
    if (key && !callsByKey.has(key)) callsByKey.set(key, call);
  }

  const groups = new Map();
  const groupFor = key => {
    if (!groups.has(key)) groups.set(key, { call: callsByKey.get(key) || null, assignments: [], logs: [] });
    return groups.get(key);
  };

  for (const row of assignments) {
    const key = String(row.call_id || '');
    if (key) groupFor(key).assignments.push(row);
  }
  for (const row of logs) {
    const key = String(row.call_id || '');
    if (!key || !UNIT_EVENTS.has(String(row.event_type || ''))) continue;
    groupFor(key).logs.push(row);
  }

  const rows = [];
  for (const [key, group] of groups) {
    const call = group.call || {};
    const assigned = group.assignments.map(row => stamp(row.assigned_at));
    const accepted = group.assignments.map(row => stamp(row.accepted_at));
    const unitCleared = group.assignments.map(row => stamp(row.cleared_at));
    const eventTimes = type => group.logs.filter(row => type.includes(row.event_type)).map(row => stamp(row.created_date));

    const received = stamp(call.time_received) || stamp(call.created_date)
      || earliest(assigned) || earliest(group.logs.map(row => stamp(row.created_date)));
    const dispatched = stamp(call.time_dispatched) || earliest(assigned) || earliest(eventTimes(DISPATCH_EVENTS));
    const acknowledged = earliest(accepted) || earliest(eventTimes(['unit_acknowledged']));
    const onScene = stamp(call.time_on_scene) || earliest(eventTimes(['unit_on_scene']));
    const cancelled = String(call.status || '').toLowerCase() === 'cancelled';
    const cleared = stamp(call.time_cleared) || stamp(call.time_closed)
      || latest(unitCleared) || latest(eventTimes(CLEAR_EVENTS));

    rows.push({
      key,
      reference: reference(call) || key.slice(0, 8),
      incident: call.incident || 'Incident',
      agency: call.agency || 'Black Point',
      status: call.status || '',
      cancelled,
      received,
      dispatched,
      acknowledged,
      onScene,
      cleared: cancelled ? null : cleared,
      clearedAt: cancelled || cleared == null ? null : new Date(cleared).toISOString(),
      dispatch: minutes(received, dispatched),
      acknowledgement: minutes(dispatched, acknowledged),
      travel: minutes(dispatched, onScene),
      clearance: minutes(onScene, cancelled ? null : cleared),
      total: minutes(received, cancelled ? null : cleared),
    });
  }

  rows.sort((a, b) => (b.received || 0) - (a.received || 0));

  const closed = rows.filter(row => row.cleared != null).sort((a, b) => b.cleared - a.cleared);
  const stage = field => {
    const values = rows.map(row => row[field]);
    return { median: median(values), measured: values.filter(value => value != null).length };
  };

  const dispatch = stage('dispatch');
  const acknowledgement = stage('acknowledgement');
  const travel = stage('travel');
  const clearance = stage('clearance');
  const total = stage('total');

  return {
    handled: rows.length,
    cleared: closed.length,
    open: rows.filter(row => !row.cancelled && row.cleared == null).length,
    monitored,
    stages: { dispatch, acknowledgement, travel, clearance, total },
    rows,
    recent: closed.slice(0, 10),
  };
}