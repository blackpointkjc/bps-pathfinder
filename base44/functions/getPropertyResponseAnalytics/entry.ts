import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { portalSessionState } from '../../shared/portalLoginGuard.ts';

// Response analytics is measured only from persisted PropertyAlert records.
// A general agency CAD call carries no property alert, so it is excluded even
// when an officer was assigned to it. No source/channel label is ever trusted.
const WINDOW_MS: Record<string, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  '90d': 90 * 24 * 60 * 60 * 1000,
};
const UNIT_EVENTS = ['unit_dispatched', 'unit_acknowledged', 'unit_enroute', 'unit_on_scene', 'unit_cleared', 'call_cleared'];
const ALERT_LIMIT = 300;
const MAX_CALLS = 200;
const BATCH_SIZE = 40;
const CONCURRENCY = 6;

const isRecordId = (value: any) => /^[a-f0-9]{24}$/i.test(String(value || ''));
const items = (page: any) => Array.isArray(page) ? page : (Array.isArray(page?.items) ? page.items : []);
const chunk = (list: any[], size: number) => {
  const out: any[][] = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
};

const compactCall = (row: any) => ({
  id: String(row?.id || ''),
  original_call_id: String(row?.original_call_id || ''),
  call_id: String(row?.call_id || ''),
  agency_cad_number: String(row?.agency_cad_number || ''),
  bps_reference: String(row?.bps_reference || ''),
  incident: String(row?.incident || ''),
  location: String(row?.location || ''),
  agency: String(row?.agency || ''),
  status: String(row?.status || ''),
  time_received: row?.time_received || '',
  time_dispatched: row?.time_dispatched || '',
  time_on_scene: row?.time_on_scene || '',
  time_cleared: row?.time_cleared || '',
  time_closed: row?.time_closed || '',
  created_date: row?.created_date || '',
});

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const caller = await base44.auth.me().catch((error: any) => (error?.status === 401 ? null : Promise.reject(error)));
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const session = await portalSessionState(req, base44, caller);
    if (session.state === 'invalid') {
      return Response.json({ error: 'Your Pathfinder session ended. Please sign in again.', code: 'SESSION_REAUTH_REQUIRED' }, { status: 401 });
    }

    const roles = new Set((caller.additional_roles || []).map((role: any) => String(role).toLowerCase()));
    const restricted = ['client', 'student', 'visitor'];
    const admin = caller.role === 'admin'
      && caller.disabled !== true
      && !caller.termination_date
      && caller.portal_approved !== false
      && !['suspended', 'denied', 'terminated', 'disabled', 'inactive'].includes(String(caller.account_status || '').toLowerCase())
      && !['terminated', 'suspended'].includes(String(caller.employment_status || '').toLowerCase())
      && !restricted.some(role => String(caller.user_type || '').toLowerCase() === role || roles.has(role));
    if (!admin) return Response.json({ error: 'Administrator access required' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const range = Object.keys(WINDOW_MS).includes(String(body?.range || '')) ? String(body.range) : '7d';
    const since = new Date(Date.now() - WINDOW_MS[range]).toISOString();
    const db = base44.asServiceRole.entities;
    const warnings: string[] = [];

    // Persisted alert identifiers only: the window is taken from the alert's
    // authoritative call time and from recently recorded alerts whose call time
    // is missing on legacy rows.
    const reads = await Promise.allSettled([
      db.PropertyAlert.filter({ callTime: { $gte: since } }, '-callTime', ALERT_LIMIT),
      db.PropertyAlert.filter({ created_date: { $gte: since } }, '-created_date', ALERT_LIMIT),
    ]);
    if (reads.every(read => read.status === 'rejected')) {
      return Response.json({ error: 'Property alert records are unavailable right now.' }, { status: 503 });
    }

    const alerts: any[] = [];
    const seenAlerts = new Set<string>();
    reads.forEach((read, index) => {
      if (read.status === 'rejected') {
        warnings.push(index === 0 ? 'Historical property alerts partially unavailable' : 'Recent property alerts partially unavailable');
        return;
      }
      for (const row of items(read.value)) {
        const id = String(row?.id || '');
        if (!id || seenAlerts.has(id)) continue;
        seenAlerts.add(id);
        alerts.push({
          id,
          callId: String(row.callId || ''),
          propertyId: String(row.propertyId || ''),
          propertyName: String(row.propertyName || ''),
          callIncident: String(row.callIncident || ''),
          callLocation: String(row.callLocation || ''),
          cadNumber: String(row.cadNumber || ''),
          callStatus: String(row.callStatus || ''),
          callTime: row.callTime || row.time_received || row.created_date || '',
          lifecycle: String(row.lifecycle_status || ''),
          isTest: row.is_test === true,
          resolvedAt: row.resolved_at || '',
          sourceKey: String(row.source_key || ''),
        });
      }
    });

    const verified = alerts.filter(alert => !alert.isTest && alert.lifecycle.toLowerCase() !== 'test');
    const excludedTest = alerts.length - verified.length;
    const callIds = [...new Set(verified.map(alert => alert.callId).filter(isRecordId))];
    const selectedIds = callIds.slice(0, MAX_CALLS);
    const truncated = callIds.length > selectedIds.length;
    if (truncated) warnings.push(`Window limited to the first ${MAX_CALLS} property alert calls`);

    const calls: any[] = [];
    const assignments: any[] = [];
    const logs: any[] = [];
    const batches = chunk(selectedIds, BATCH_SIZE);
    for (let start = 0; start < batches.length; start += CONCURRENCY) {
      const group = await Promise.allSettled(batches.slice(start, start + CONCURRENCY).map(batch => Promise.allSettled([
        db.DispatchCall.filter({ id: { $in: batch } }, { limit: 200 }),
        db.CallHistory.filter({ original_call_id: { $in: batch } }, { limit: 200 }),
        db.CallAssignment.filter({ call_id: { $in: batch } }, { limit: 400 }),
        db.CallStatusLog.filter({ call_id: { $in: batch }, event_type: { $in: UNIT_EVENTS } }, { limit: 400 }),
      ])));
      for (const settled of group) {
        if (settled.status === 'rejected') {
          warnings.push('Officer response records partially unavailable');
          continue;
        }
        const [live, archived, assigned, events] = settled.value;
        if (live.status === 'fulfilled') calls.push(...items(live.value).map(compactCall));
        else warnings.push('Live property calls partially unavailable');
        if (archived.status === 'fulfilled') calls.push(...items(archived.value).map(compactCall));
        else warnings.push('Archived property calls partially unavailable');
        if (assigned.status === 'fulfilled') {
          for (const row of items(assigned.value)) {
            assignments.push({
              id: String(row.id || ''),
              call_id: String(row.call_id || ''),
              unit_id: String(row.unit_id || ''),
              role: String(row.role || ''),
              status: String(row.status || ''),
              assigned_at: row.assigned_at || '',
              accepted_at: row.accepted_at || '',
              cleared_at: row.cleared_at || '',
            });
          }
        } else warnings.push('Officer assignments partially unavailable');
        if (events.status === 'fulfilled') {
          for (const row of items(events.value)) {
            logs.push({
              id: String(row.id || ''),
              call_id: String(row.call_id || ''),
              unit_id: String(row.unit_id || ''),
              unit_name: String(row.unit_name || ''),
              event_type: String(row.event_type || ''),
              event_key: String(row.event_key || ''),
              new_status: String(row.new_status || ''),
              created_date: row.created_date || '',
            });
          }
        } else warnings.push('Officer status transitions partially unavailable');
      }
    }

    return Response.json({
      range,
      since,
      alerts: verified,
      excludedTest,
      truncated,
      calls,
      assignments,
      logs,
      warnings: [...new Set(warnings)],
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Property response analytics could not be measured.' }, { status: 500 });
  }
}