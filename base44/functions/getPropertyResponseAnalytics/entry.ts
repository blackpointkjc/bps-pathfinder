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
// Only officer lifecycle transitions. call_cleared / call_updated / property_alert
// rows are written by ingestion and oversight automation, so they never prove an
// officer arrival or an officer clearance.
const OFFICER_EVENTS = ['unit_dispatched', 'unit_acknowledged', 'unit_enroute', 'unit_on_scene', 'unit_cleared'];
const ALERT_PAGE = 100;
const ALERT_MAX = 300;
const CALL_MAX = 200;
const BATCH_SIZE = 40;
const ROW_MAX = 600;
const CONCURRENCY = 6;

const isRecordId = (value: any) => /^[a-f0-9]{24}$/i.test(String(value || ''));
const chunk = (list: any[], size: number) => {
  const out: any[][] = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
};

// Offset pagination is the form the rest of Pathfinder uses. A full page is
// requested until the source is exhausted or the row cap is reached, and the
// caller is told when the cap was hit instead of presenting a short page as all.
async function readPages(entity: any, query: any, sort: string, pageSize: number, maxRows: number) {
  const rows: any[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (;;) {
    const remaining = maxRows - rows.length;
    if (remaining <= 0) return { rows, truncated: true, error: '' };
    const limit = Math.min(pageSize, remaining);
    let page: any;
    try {
      page = await entity.filter(query, sort, limit, offset);
    } catch (error: any) {
      return { rows, truncated: false, error: error?.message || 'read failed' };
    }
    const list = Array.isArray(page) ? page : (Array.isArray(page?.items) ? page.items : []);
    let added = 0;
    for (const row of list) {
      const id = String(row?.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      rows.push(row);
      added += 1;
    }
    offset += list.length;
    if (list.length < limit) return { rows, truncated: false, error: '' };
    // A source that ignores the offset returns the same page again; stop there
    // rather than counting the same records twice.
    if (!added) return { rows, truncated: true, error: '' };
    if (rows.length >= maxRows) return { rows, truncated: true, error: '' };
  }
}

// Each request advances both alert indexes independently. Null means exhausted.
async function readAlertPage(entity: any, field: string, since: string, until: string, offset: number | null) {
  if (offset === null) return { rows: [], truncated: false, error: '', next: null };
  try {
    const page = await entity.filter({ [field]: { $gte: since, $lte: until } }, '-' + field, ALERT_PAGE, offset);
    const rows = Array.isArray(page) ? page : (Array.isArray(page?.items) ? page.items : []);
    return { rows, truncated: false, error: '', next: rows.length === ALERT_PAGE ? offset + rows.length : null };
  } catch (error: any) {
    return { rows: [], truncated: false, error: error?.message || 'read failed', next: null };
  }
}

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
    const now = Date.now();
    const requestedEnd = Date.parse(String(body?.windowEnd || ''));
    const end = Number.isFinite(requestedEnd) ? Math.min(requestedEnd, now) : now;
    const until = new Date(end).toISOString();
    const since = new Date(end - WINDOW_MS[range]).toISOString();
    const paged = body?.paged === true;
    const offset = (value: unknown) => value === null ? null : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
    // Reads run with the caller's own token, so entity access rules still apply.
    // No service role is used for these records.
    const db = base44.entities;
    const warnings: string[] = [];

    const readAlerts = (field: string, cursor: unknown) => paged
      ? readAlertPage(db.PropertyAlert, field, since, until, offset(cursor))
      : readPages(db.PropertyAlert, { [field]: { $gte: since } }, '-' + field, ALERT_PAGE, ALERT_MAX)
        .then(result => ({ ...result, next: null }));
    const [byCallTime, byCreated] = await Promise.all([
      readAlerts('callTime', body?.cursor?.callTime),
      readAlerts('created_date', body?.cursor?.created),
    ]);
    if (byCallTime.error && byCreated.error) {
      return Response.json({ error: 'Property alert records are unavailable right now.' }, { status: 503 });
    }
    if (byCallTime.error) warnings.push('Historical property alerts partially unavailable');
    if (byCreated.error) warnings.push('Recent property alerts partially unavailable');

    const alerts: any[] = [];
    const seenAlerts = new Set<string>();
    for (const row of [...byCallTime.rows, ...byCreated.rows]) {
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
      });
    }

    const verified = alerts.filter(alert => !alert.isTest && alert.lifecycle.toLowerCase() !== 'test');
    const excludedTest = alerts.length - verified.length;
    const callIds = [...new Set(verified.map(alert => alert.callId).filter(isRecordId))];
    const selectedIds = callIds.slice(0, CALL_MAX);
    const truncated = callIds.length > selectedIds.length || byCallTime.truncated || byCreated.truncated;
    if (truncated) warnings.push(`Window limited to the first ${ALERT_MAX} property alerts`);

    const calls: any[] = [];
    const assignments: any[] = [];
    const logs: any[] = [];
    const batches = chunk(selectedIds, BATCH_SIZE);
    for (let start = 0; start < batches.length; start += CONCURRENCY) {
      const group = batches.slice(start, start + CONCURRENCY);
      const settled = await Promise.allSettled(group.map(async batch => {
        const [live, archived, assigned, events] = await Promise.all([
          readPages(db.DispatchCall, { id: { $in: batch } }, '-created_date', 100, 200),
          readPages(db.CallHistory, { original_call_id: { $in: batch } }, '-archived_date', 100, 200),
          readPages(db.CallAssignment, { call_id: { $in: batch } }, '-assigned_at', 100, ROW_MAX),
          readPages(db.CallStatusLog, { call_id: { $in: batch }, event_type: { $in: OFFICER_EVENTS } }, '-created_date', 100, ROW_MAX),
        ]);
        return { live, archived, assigned, events };
      }));
      for (const result of settled) {
        if (result.status === 'rejected') {
          warnings.push('Officer response records partially unavailable');
          continue;
        }
        const { live, archived, assigned, events } = result.value;
        if (live.error) warnings.push('Live property calls partially unavailable');
        if (archived.error) warnings.push('Archived property calls partially unavailable');
        if (assigned.error) warnings.push('Officer assignments partially unavailable');
        if (events.error) warnings.push('Officer status transitions partially unavailable');
        if (live.truncated || archived.truncated || assigned.truncated || events.truncated) {
          warnings.push('Some property calls have more records than this window could load');
        }
        calls.push(...live.rows.map(compactCall), ...archived.rows.map(compactCall));
        for (const row of assigned.rows) {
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
        for (const row of events.rows) {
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
      }
    }

    return Response.json({
      range,
      since,
      nextCursor: byCallTime.next == null && byCreated.next == null ? null : { callTime: byCallTime.next, created: byCreated.next },
      alertPageFirst: [byCallTime.rows[0]?.id || null, byCreated.rows[0]?.id || null],
      alerts: verified,
      excludedTest,
      excludedTestIds: paged ? alerts.filter(alert => alert.isTest || alert.lifecycle.toLowerCase() === 'test').map(alert => alert.id) : undefined,
      truncated,
      partial: warnings.length > 0,
      calls,
      assignments,
      logs,
      sources: {
        alerts: verified.length,
        callIds: selectedIds.length,
        calls: calls.length,
        assignments: assignments.length,
        transitions: logs.length,
      },
      warnings: [...new Set(warnings)],
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Property response analytics could not be measured.' }, { status: 500 });
  }
}