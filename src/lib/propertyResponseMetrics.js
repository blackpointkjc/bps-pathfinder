/**
 * Property-alert response measurement for Pathfinder CAD.
 *
 * Only persisted PropertyAlert records define a measurable incident. A general
 * agency CAD call never has one, so it stays out of these numbers even when an
 * officer was assigned to it. Nothing here reads a source/channel label.
 *
 * Timestamps: Base44 server stamps (CallStatusLog.created_date, created_date,
 * updated_date) arrive as UTC without a zone suffix, while the app's own stamps
 * (assigned_at, accepted_at, cleared_at, time_*) carry an explicit Z. Parsing a
 * zone-less server stamp with Date.parse reads it as *browser local* time, which
 * shifted every mixed comparison by the local UTC offset (300 minutes in EST) and
 * produced impossible 303–359 minute travel times. easternTimestampMs() treats a
 * zone-less value as the UTC instant it really is, so nothing is hand-shifted and
 * DST is handled by the source data itself. Original records are never rewritten.
 *
 * Officer evidence and clearance come only from officer lifecycle records:
 *   CallAssignment — assigned_at, accepted_at, cleared_at per unit
 *   CallStatusLog  — unit_dispatched / unit_acknowledged / unit_enroute /
 *                    unit_on_scene / unit_cleared
 * External feed closure (call time_cleared / time_closed, call_updated logs) is
 * reported separately and never counts as an officer clearance.
 */

import { easternTimestampMs } from './easternTime.js';

export const OFFICER_LIFECYCLE_EVENTS = new Set([
  'unit_dispatched',
  'unit_acknowledged',
  'unit_enroute',
  'unit_on_scene',
  'unit_cleared',
]);

const STAGE_LABELS = [
  ['dispatched', 'Dispatched'],
  ['acknowledged', 'Acknowledged'],
  ['onScene', 'On scene'],
  ['cleared', 'Officer clearance'],
];

const stamp = value => easternTimestampMs(value);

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

export function buildPropertyResponseMetrics({ alerts = [], calls = [], assignments = [], logs = [], excludedTest = 0, truncated = false, partial = false } = {}) {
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
    if (!buckets.has(key)) buckets.set(key, { key, callKey, unitKey, label: '', assigned: [], acknowledged: [], enRoute: [], onScene: [], cleared: [], released: [] });
    return buckets.get(key);
  };

  const seenLogs = new Set();
  for (const log of logs) {
    const type = String(log?.event_type || '');
    if (!OFFICER_LIFECYCLE_EVENTS.has(type)) continue;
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
    if (type === 'unit_enroute') bucket.enRoute.push(at);
    if (type === 'unit_on_scene') bucket.onScene.push(at);
    if (type === 'unit_cleared') bucket.cleared.push(at);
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
    const enroute=stamp(row.enroute_at),onScene=stamp(row.on_scene_at);
    if(enroute!=null)bucket.enRoute.push(enroute);
    if(onScene!=null)bucket.onScene.push(onScene);
    if (cleared != null) bucket.released.push(cleared);
  }

  const bucketsByCall = new Map();
  for (const bucket of buckets.values()) {
    if (!bucketsByCall.has(bucket.callKey)) bucketsByCall.set(bucket.callKey, []);
    bucketsByCall.get(bucket.callKey).push(bucket);
  }

  const rows = [];
  const unstaffedRows = [];
  const responses = [];

  for (const [key, incident] of incidents) {
    const call = callsByKey.get(key) || {};
    const alert = incident.alerts[0] || {};
    const bucketsForCall = bucketsByCall.get(key) || [];
    const cancelled = isCancelled(call.status || alert.callStatus);
    const properties = incident.properties;
    const propertyLabel = properties.join(' / ') || String(alert.propertyName || 'Property');
    const reference = String(call.agency_cad_number || call.bps_reference || call.call_id || alert.cadNumber || key.slice(0, 8));
    const received = stamp(call.time_received) || stamp(call.created_date)
      || stamp(alert.callTime) || stamp(alert.time_received);

    // A property alert with no officer lifecycle record at all stays listed for
    // information only: it never enters response counts, medians or denominators.
    if (!bucketsForCall.length) {
      const externalClosedAt = stamp(call.time_cleared) || stamp(call.time_closed);
      unstaffedRows.push({
        key,
        reference,
        incident: String(call.incident || alert.callIncident || 'Property alarm'),
        location: String(call.location || alert.callLocation || ''),
        propertyLabel,
        properties,
        status: String(call.status || alert.callStatus || ''),
        cancelled,
        callMissing: !callsByKey.has(key),
        received,
        receivedAt: received == null ? null : new Date(received).toISOString(),
        externalClosedAt: externalClosedAt == null ? null : new Date(externalClosedAt).toISOString(),
        alertCount: incident.alerts.length,
      });
      continue;
    }

    const unitResponses = bucketsForCall.map(bucket => {
      const assigned = earliest(bucket.assigned);
      const invalid = [];
      let acknowledged = earliest(bucket.acknowledged);
      if (acknowledged != null && assigned != null && acknowledged < assigned) {
        invalid.push('Acknowledged before assignment');
        acknowledged = null;
      }
      let onScene = earliest(bucket.onScene);
      if (onScene != null && assigned != null && onScene < assigned) {
        invalid.push('On scene before assignment');
        onScene = null;
      }
      const enRoute = earliest(bucket.enRoute.filter(at => assigned == null || at >= assigned));
      const officerClearance = latest(bucket.cleared);
      const assignmentReleased = latest(bucket.released);
      const agencyClosed = stamp(call.time_closed);
      // The feed releases remaining assignments when it archives a call.
      // Preserve a prior recorded release and prefer an explicit officer event.
      const releasedByFeed = agencyClosed != null && assignmentReleased != null && assignmentReleased >= agencyClosed;
      let cleared = officerClearance ?? (releasedByFeed ? null : assignmentReleased);
      if (cleared != null && onScene != null && cleared < onScene) {
        invalid.push('Officer clearance before on scene');
        cleared = null;
      } else if (cleared != null && assigned != null && cleared < assigned) {
        invalid.push('Officer clearance before assignment');
        cleared = null;
      }
      if (cancelled) cleared = null;
      const stages = { dispatched: assigned, acknowledged, onScene, cleared };
      const missing = STAGE_LABELS.filter(([field]) => stages[field] == null).map(([, label]) => label);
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
        enRoute,
        assignmentReleased,
        clearanceSource: cleared == null ? null : officerClearance != null ? 'Officer status log' : 'Assignment record',
        onScene,
        cleared,
        dispatch: minutes(received, assigned),
        acknowledgement: minutes(assigned, acknowledged),
        travel: minutes(assigned, onScene),
        drive: minutes(enRoute, onScene),
        clearance: minutes(onScene, cleared),
        total: minutes(assigned, cleared),
        missing,
        missingText: missing.join(', '),
        invalid,
        complete: missing.length === 0,
      };
    }).sort((a, b) => (a.assigned || 0) - (b.assigned || 0));
    responses.push(...unitResponses);

    const dispatched = earliest(unitResponses.map(row => row.assigned));
    // Any contradiction already rejected at officer level also applies here.
    const invalid = [...new Set(unitResponses.flatMap(row => row.invalid))];
    let acknowledged = earliest(unitResponses.map(row => row.acknowledged));
    if (acknowledged != null && dispatched != null && acknowledged < dispatched) {
      invalid.push('Acknowledged before assignment');
      acknowledged = null;
    }
    let onScene = earliest(unitResponses.map(row => row.onScene));
    if (onScene != null && dispatched != null && onScene < dispatched) {
      invalid.push('On scene before assignment');
      onScene = null;
    }
    let cleared = latest(unitResponses.map(row => row.cleared));
    if (cleared != null && onScene != null && cleared < onScene) {
      invalid.push('Officer clearance before on scene');
      cleared = null;
    } else if (cleared != null && dispatched != null && cleared < dispatched) {
      invalid.push('Officer clearance before assignment');
      cleared = null;
    }
    if (cancelled) cleared = null;

    // External feed closure is informational: it never becomes officer clearance.
    const externalClosedAt = cleared == null && !cancelled ? (stamp(call.time_cleared) || stamp(call.time_closed)) : null;
    const stages = { dispatched, acknowledged, onScene, cleared };
    const missing = STAGE_LABELS.filter(([field]) => stages[field] == null).map(([, label]) => label);
    const outcome = cancelled ? 'cancelled'
      : cleared != null ? 'officer_cleared'
        : externalClosedAt != null ? 'external_closed'
          : onScene != null ? 'on_scene'
            : dispatched != null ? 'assigned' : 'open';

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
      externalClosedAt: externalClosedAt == null ? null : new Date(externalClosedAt).toISOString(),
      outcome,
      dispatch: minutes(received, dispatched),
      acknowledgement: minutes(dispatched, acknowledged),
      travel: minutes(dispatched, onScene),
      clearance: minutes(onScene, cleared),
      total: minutes(received, cleared),
      officers: unitResponses.length,
      missing,
      missingText: missing.join(', '),
      invalid,
      complete: missing.length === 0,
    });
  }

  rows.sort((a, b) => (b.received || 0) - (a.received || 0));
  unstaffedRows.sort((a, b) => (b.received || 0) - (a.received || 0));
  responses.sort((a, b) => (b.assigned || 0) - (a.assigned || 0));

  const closed = rows.filter(row => row.outcome === 'officer_cleared').sort((a, b) => b.cleared - a.cleared);

  return {
    alerts: verified.length,
    excludedAlerts,
    unstaffed: unstaffedRows.length,
    incidents: rows.length,
    officerResponses: responses.length,
    cleared: closed.length,
    externallyClosed: rows.filter(row => row.outcome === 'external_closed' || row.outcome === 'cancelled').length,
    open: rows.filter(row => !['officer_cleared', 'external_closed', 'cancelled'].includes(row.outcome)).length,
    incomplete: rows.filter(row => !row.complete).length,
    invalidStamps: rows.filter(row => row.invalid.length).length,
    missingCallRecords: rows.filter(row => row.callMissing).length,
    truncated: truncated === true,
    partial: partial === true,
    stages: {
      dispatch: stageStats(responses, 'dispatch'),
      acknowledgement: stageStats(responses, 'acknowledgement'),
      travel: stageStats(responses, 'travel'),
      clearance: stageStats(responses, 'clearance'),
      total: stageStats(responses, 'total'),
    },
    rows,
    unstaffedRows,
    responses,
    recent: closed.slice(0, 10),
  };
}