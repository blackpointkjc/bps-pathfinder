/**
 * Property-alert response measurement for Pathfinder CAD.
 *
 * Only persisted PropertyAlert records define a measurable incident. A general
 * agency CAD call never has one, so it stays out of these numbers even when an
 * officer was assigned to it. Nothing here reads a source/channel label.
 *
 * Recorded durations come from the records officers actually produce:
 *   CallAssignment — assigned_at, accepted_at, cleared_at per unit
 *   CallStatusLog  — verified unit_* / call_cleared transitions
 *   DispatchCall / CallHistory — dispatch, arrival and clearance stamps
 *
 * Each officer response is measured separately, incidents are deduplicated per
 * property-alert call, and every stage that has no recorded stamp is reported
 * as missing instead of being counted as zero.
 */

export const PROPERTY_ALERT_UNIT_EVENTS = new Set([
  'unit_dispatched',
  'unit_acknowledged',
  'unit_enroute',
  'unit_on_scene',
  'unit_cleared',
  'call_cleared',
]);

const STAGE_LABELS = [
  ['dispatched', 'Dispatched'],
  ['acknowledged', 'Acknowledged'],
  ['onScene', 'On scene'],
  ['cleared', 'Cleared'],
];

const stamp = value => {
  const ms = Date.parse(String(value || ''));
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

const missingOf = stamps => STAGE_LABELS.filter(([field]) => stamps[field] == null).map(([, label]) => label);

const unitIdentity = row => String(row?.unit_id || '').trim() || String(row?.unit_name || '').trim() || 'unattributed';

const isCancelled = value => ['cancelled', 'canceled'].includes(String(value || '').trim().toLowerCase());

export const responseDuration = value => {
  if (value == null) return '—';
  if (value < 1) return `${Math.round(value * 60)}s`;
  return `${value.toFixed(1)} min`;
};

const stageStats = (list, field) => {
  const values = list.map(row => row[field]);
  return { median: median(values), measured: values.filter(value => value != null).length };
};

export function buildPropertyResponseMetrics({ alerts = [], calls = [], assignments = [], logs = [], excludedTest = 0, truncated = false } = {}) {
  // Verified property alerts only: test alerts never measure real response work.
  const verified = alerts.filter(alert => alert && alert.callId && alert.isTest !== true
    && String(alert.lifecycle || '').trim().toLowerCase() !== 'test');
  const excludedAlerts = Number(excludedTest || 0) + (alerts.length - verified.length);

  // One incident per property-alert call, however many properties alerted.
  const incidents = new Map();
  for (const alert of verified) {
    const key = String(alert.callId);
    if (!incidents.has(key)) incidents.set(key, { key, alerts: [], properties: [] });
    const incident = incidents.get(key);
    incident.alerts.push(alert);
    const property = String(alert.propertyName || '').trim();
    if (property && !incident.properties.includes(property)) incident.properties.push(property);
  }

  const callsByKey = new Map();
  for (const call of calls) {
    for (const key of [String(call.id || ''), String(call.original_call_id || '')]) {
      if (key) callsByKey.set(key, call);
    }
  }

  // Individual officer responses, keyed by call + unit.
  const buckets = new Map();
  const bucketFor = (callKey, unitKey) => {
    const key = `${callKey}|${unitKey}`;
    if (!buckets.has(key)) buckets.set(key, { key, callKey, unitKey, label: '', assigned: [], acknowledged: [], onScene: [], cleared: [] });
    return buckets.get(key);
  };

  const seenLogs = new Set();
  for (const log of logs) {
    const type = String(log?.event_type || '');
    if (!PROPERTY_ALERT_UNIT_EVENTS.has(type)) continue;
    const dedupeKey = String(log.event_key || log.id || `${log.call_id}|${type}|${log.created_date}`);
    if (seenLogs.has(dedupeKey)) continue;
    seenLogs.add(dedupeKey);
    const callKey = String(log.call_id || '');
    if (!callKey || !incidents.has(callKey)) continue;
    const at = stamp(log.created_date);
    if (at == null) continue;
    const bucket = bucketFor(callKey, unitIdentity(log));
    if (!bucket.label && log.unit_name) bucket.label = String(log.unit_name);
    if (type === 'unit_dispatched') bucket.assigned.push(at);
    if (type === 'unit_acknowledged') bucket.acknowledged.push(at);
    if (type === 'unit_on_scene') bucket.onScene.push(at);
    if (type === 'unit_cleared' || type === 'call_cleared') bucket.cleared.push(at);
  }

  for (const row of assignments) {
    const callKey = String(row?.call_id || '');
    if (!callKey || !incidents.has(callKey)) continue;
    const bucket = bucketFor(callKey, unitIdentity(row));
    if (!bucket.label && row.unit_name) bucket.label = String(row.unit_name);
    const assigned = stamp(row.assigned_at);
    const accepted = stamp(row.accepted_at);
    const cleared = stamp(row.cleared_at);
    if (assigned != null) bucket.assigned.push(assigned);
    if (accepted != null) bucket.acknowledged.push(accepted);
    if (cleared != null) bucket.cleared.push(cleared);
  }

  const bucketsByCall = new Map();
  for (const bucket of buckets.values()) {
    if (!bucketsByCall.has(bucket.callKey)) bucketsByCall.set(bucket.callKey, []);
    bucketsByCall.get(bucket.callKey).push(bucket);
  }

  const rows = [];
  const responses = [];
  for (const [key, incident] of incidents) {
    const call = callsByKey.get(key) || {};
    const alert = incident.alerts[0] || {};
    const bucketsForCall = bucketsByCall.get(key) || [];
    const firstAssigned = earliest(bucketsForCall.map(bucket => earliest(bucket.assigned)));

    const received = stamp(call.time_received) || stamp(call.created_date)
      || stamp(alert.callTime) || stamp(alert.time_received) || firstAssigned;
    const dispatched = stamp(call.time_dispatched) || firstAssigned;
    const cancelled = isCancelled(call.status || alert.callStatus);
    const reference = String(call.agency_cad_number || call.bps_reference || call.call_id || alert.cadNumber || key.slice(0, 8));
    const properties = incident.properties;
    const propertyLabel = properties.join(' / ') || String(alert.propertyName || 'Property');

    const unitResponses = bucketsForCall.map(bucket => {
      const assigned = earliest(bucket.assigned);
      const acknowledged = earliest(bucket.acknowledged);
      const onScene = earliest(bucket.onScene);
      const clearedRaw = latest(bucket.cleared);
      const cleared = cancelled ? null : clearedRaw;
      const stamps = { dispatched: assigned, acknowledged, onScene, cleared };
      const missing = missingOf(stamps);
      return {
        key: bucket.key,
        callKey: key,
        reference,
        propertyLabel,
        incident: String(call.incident || alert.callIncident || 'Property alarm'),
        officer: bucket.label || (bucket.unitKey === 'unattributed' ? 'Unattributed response' : bucket.unitKey),
        unitId: bucket.unitKey,
        assigned,
        acknowledged,
        onScene,
        cleared,
        dispatch: minutes(received, assigned),
        acknowledgement: minutes(assigned, acknowledged),
        travel: minutes(assigned, onScene),
        clearance: minutes(onScene, cleared),
        total: minutes(assigned, cleared),
        missing,
        missingText: missing.join(', '),
      };
    }).sort((a, b) => (a.assigned || 0) - (b.assigned || 0));
    responses.push(...unitResponses);

    const acknowledged = earliest(unitResponses.map(row => row.acknowledged));
    const onScene = stamp(call.time_on_scene) || earliest(unitResponses.map(row => row.onScene));
    const clearedRaw = stamp(call.time_cleared) || stamp(call.time_closed) || latest(unitResponses.map(row => row.cleared));
    const cleared = cancelled ? null : clearedRaw;
    const stamps = { dispatched, acknowledged, onScene, cleared };
    const missing = missingOf(stamps);

    rows.push({
      key,
      reference,
      incident: String(call.incident || alert.callIncident || 'Property alarm'),
      location: String(call.location || alert.callLocation || ''),
      properties,
      propertyLabel,
      status: String(call.status || alert.callStatus || ''),
      cancelled,
      callMissing: !callsByKey.has(key),
      alertCount: incident.alerts.length,
      received,
      dispatched,
      acknowledged,
      onScene,
      cleared,
      clearedAt: cleared == null ? null : new Date(cleared).toISOString(),
      dispatch: minutes(received, dispatched),
      acknowledgement: minutes(dispatched, acknowledged),
      travel: minutes(dispatched, onScene),
      clearance: minutes(onScene, cleared),
      total: minutes(received, cleared),
      officers: unitResponses.length,
      missing,
      missingText: missing.join(', '),
    });
  }

  rows.sort((a, b) => (b.received || 0) - (a.received || 0));
  responses.sort((a, b) => (b.assigned || 0) - (a.assigned || 0));
  const closed = rows.filter(row => row.cleared != null).sort((a, b) => b.cleared - a.cleared);

  return {
    alerts: verified.length,
    excludedAlerts,
    incidents: rows.length,
    officerResponses: responses.length,
    cleared: closed.length,
    open: rows.filter(row => !row.cancelled && row.cleared == null).length,
    cancelled: rows.filter(row => row.cancelled).length,
    incomplete: rows.filter(row => row.missing.length).length,
    missingCallRecords: rows.filter(row => row.callMissing).length,
    truncated: truncated === true,
    stages: {
      dispatch: stageStats(responses, 'dispatch'),
      acknowledgement: stageStats(responses, 'acknowledgement'),
      travel: stageStats(responses, 'travel'),
      clearance: stageStats(responses, 'clearance'),
      total: stageStats(responses, 'total'),
    },
    rows,
    responses,
    recent: closed.slice(0, 10),
  };
}