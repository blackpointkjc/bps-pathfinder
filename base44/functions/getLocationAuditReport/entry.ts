const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { canReadOfficerLocationHistory } from '../../shared/locationHistoryAccess.ts';
import { createClientFromRequest } from 'npm:@base44/sdk';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch{return false;}
}

const stamp = (value: unknown) => {
  const raw = String(value || '').trim();
  return new Date(raw && !/(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw + 'Z' : raw).getTime();
};
// One shared formatter per job. Building a new Intl formatter for every GPS ping
// made a multi-day report slow enough for the function to time out.
const CLOCK_FORMAT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const easternOffsetMs = (utcMs: number) => {
  const parts = CLOCK_FORMAT.formatToParts(new Date(utcMs));
  const pick = (type: string) => Number(parts.find(p => p.type === type)?.value || 0);
  const wall = Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'));
  return wall - Math.floor(utcMs / 60000) * 60000;
};
// The UTC instant of an Eastern wall-clock time on a given calendar day. DST is
// resolved from the zone rules, so ET is never treated as a fixed UTC-5.
const easternWallToUtc = (day: string, minutes: number) => {
  const naive = Date.parse(day + 'T00:00:00Z') + minutes * 60000;
  return naive - easternOffsetMs(naive - easternOffsetMs(naive));
};
const parseClock = (value: unknown) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
};
const clockLabel = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function readWithRetry(entity: any, query: any, options: any) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await entity.filter(query, options);
      return Array.isArray(result) ? { items: result, next_cursor: null } : (result || { items: [], next_cursor: null });
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(450 * (attempt + 1));
    }
  }
  throw lastError || new Error('Unable to load location audit records');
}
async function readAll(entity: any, query: any, sort: string, limit = 5000) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await entity.filter(query, sort, limit);
      return Array.isArray(result) ? result : (result?.items || []);
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(450 * (attempt + 1));
    }
  }
  throw lastError || new Error('Unable to load location audit records');
}
// GPS history grows by a ping every few seconds per officer, so a multi-day range
// holds far more points than one page. Read every page (newest first, so a capped
// report keeps the most recent trail) instead of failing the whole report.
async function readHistory(entity: any, query: any, max: number, pageSize = 2000) {
  const rows: any[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let truncated = false;
  try {
    for (let page = 0; page < 40; page += 1) {
      const result = await readWithRetry(entity, query, { sort: '-timestamp', limit: Math.max(1, Math.min(pageSize, max - rows.length)), ...(cursor ? { cursor } : {}) });
      // A page that only repeats rows already read would otherwise loop forever.
      const items = (result?.items || []).filter((item: any) => item?.id && !seen.has(item.id));
      if (!items.length) break;
      items.forEach((item: any) => seen.add(item.id));
      rows.push(...items);
      cursor = result?.next_cursor || undefined;
      if (!cursor) break;
      if (rows.length >= max) { truncated = true; break; }
    }
    return { rows, truncated };
  } catch (error) {
    // A partial page sequence is still a usable report; otherwise fall back to a
    // single bounded read so the report never fails outright.
    if (rows.length) return { rows, truncated: true };
    const fallback = await readAll(entity, query, '-timestamp', Math.min(max, 5000));
    return { rows: fallback, truncated: false };
  }
}
Deno.serve(async req => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity);
    if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 });
    // Matches the management location-history page; never expose a service-role report to a broader audience.
    if (!await canReadOfficerLocationHistory(base44, user)) return Response.json({ error: 'Administrator access required' }, { status: 403 });
    const input = await req.json();
    const email = String(input.officer_email || '').trim().toLowerCase();
    // A single day or an explicit start/end date range, so several days of
    // movement (for example a week of night shifts) can be reviewed in one report.
    const startDate = String(input.start_date || input.date || '');
    const endDate = String(input.end_date || input.start_date || input.date || '');
    const start = new Date(startDate + 'T00:00:00Z');
    const finish = new Date(endDate + 'T00:00:00Z');
    const isValidDay = (value: string, parsed: Date) => /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(parsed.getTime())
      && parsed.toISOString().slice(0,10) === value;
    if (!email || !isValidDay(startDate, start) || !isValidDay(endDate, finish) || finish < start) {
      return Response.json({ error: 'Choose a valid officer and a start and end date' }, { status: 400 });
    }
    if ((finish.getTime() - start.getTime()) / 86400000 > 31) {
      return Response.json({ error: 'Select a date range of 31 days or less' }, { status: 400 });
    }
    // A 48-hour UTC envelope contains the entire selected Eastern day, including DST changes.
    const end = new Date(finish.getTime() + 48 * 3600000).toISOString();
    // Optional Eastern-time window (HH:MM). An overnight window such as 18:00-06:00
    // is anchored on the selected date's evening, so a night shift can be reviewed
    // without merging into the next day's daytime activity.
    const startTime = parseClock(input.start_time);
    const endTime = parseClock(input.end_time);
    const hasWindow = startTime !== null && endTime !== null;
    const addDays = (day: string, count: number) => new Date(Date.parse(day + 'T12:00:00Z') + count * 86400000).toISOString().slice(0, 10);
    const nextDate = addDays(endDate, 1);
    const rangeDays: string[] = [];
    for (let day = startDate; day <= endDate; day = addDays(day, 1)) rangeDays.push(day);
    // The selected Eastern window as UTC intervals, computed once. Scanning a shift
    // entry minute by minute made wide reports slow enough to time out.
    const windowIntervals: Array<[number, number]> = rangeDays.map(day => {
      if (!hasWindow) return [easternWallToUtc(day, 0), easternWallToUtc(addDays(day, 1), 0)] as [number, number];
      // An overnight window runs from the selected evening through the next morning.
      return [easternWallToUtc(day, startTime), startTime <= endTime ? easternWallToUtc(day, endTime) : easternWallToUtc(addDays(day, 1), endTime)] as [number, number];
    });
    const inWindow = (value: unknown) => {
      const time = stamp(value);
      return Number.isFinite(time) && windowIntervals.some(([from, to]) => time >= from && time <= to);
    };
    const dayLabel = (day: string) => new Date(day + 'T12:00:00Z')
      .toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
    const rangeLabel = startDate === endDate ? dayLabel(startDate) : `${dayLabel(startDate)} – ${dayLabel(endDate)}`;
    const windowLabel = hasWindow
      ? `${clockLabel(startTime)}-${clockLabel(endTime)} ET${startTime > endTime ? ' (overnight)' : ''}`
      : rangeDays.length > 1 ? 'Full range' : 'Full day';
    const entities = base44.asServiceRole.entities;
    const directory = await readAll(entities.User, {}, '-updated_date', 1500);
    const aliasesFor = (person: any) => [
      person?.email, person?.work_email, person?.pathfinder_email,
      person?.microsoft_email, person?.outlook_email,
      ...(Array.isArray(person?.email_aliases) ? person.email_aliases : []),
    ].map((value: unknown) => String(value || '').trim().toLowerCase()).filter(Boolean);
    const officer = (directory || []).find((person: any) => aliasesFor(person).includes(email));
    const officerEmails = [...new Set(officer ? aliasesFor(officer) : [email])];
    // Historical GPS was also recorded under a *different* Support Staff
    // account with the same name. Never merge that identity silently or change
    // the underlying employee records. An administrator must explicitly opt in
    // for this named legacy source; provenance is retained on every GPS row.
    const legacyHiersOwnerId='6ae7d733d4b1a647cd3e6f38';
    const legacyHiersAccountId='6a72bbee2842d6338cbae513';
    const legacyAccount=(directory||[]).find((person:any)=>String(person.id)===legacyHiersAccountId);
    const canIncludeLegacy=String(officer?.id||'')===legacyHiersOwnerId
      && String(legacyAccount?.first_name||'').toLowerCase()==='kavon'
      && String(legacyAccount?.last_name||'').toLowerCase()==='hiers';
    const legacyEmail=canIncludeLegacy?String(legacyAccount.email||'').trim().toLowerCase():'';
    const includeLegacy=input.include_legacy_gps===true&&canIncludeLegacy&&Boolean(legacyEmail);
    if(includeLegacy&&!officerEmails.includes(legacyEmail))officerEmails.push(legacyEmail);
    const emailFilter = officerEmails.length === 1 ? officerEmails[0] : { $in: officerEmails };
    const GPS_REPORT_MAX = 8000;
    const results = await Promise.allSettled([
      readHistory(entities.LocationHistory, { officer_email: emailFilter, timestamp: { $gte: start.toISOString(), $lt: end } }, GPS_REPORT_MAX),
      readAll(entities.GeofenceAlert, { officer_email: emailFilter, created_date: { $gte: start.toISOString(), $lt: end } }, 'created_date', 2000),
      readAll(entities.TimeEntry, { officer_email: emailFilter, clock_in: { $lt: end }, $or: [{ clock_out: { $gte: start.toISOString() } }, { clock_out: null }, { clock_out: { $exists: false } }] }, 'clock_in', 1000),
    ]);
    if (results[0].status === 'rejected') throw results[0].reason;
    const historyRows = results[0].value.rows;
    const alertRows = results[1].status === 'fulfilled' ? results[1].value : [];
    const timeEntries = results[2].status === 'fulfilled' ? results[2].value : [];
    const warnings = results.slice(1).flatMap((result, index) => result.status === 'rejected' ? [index === 0 ? 'Geofence alerts could not load. Retry to include them.' : 'Time entries could not load. Retry to include shift times.'] : []);
    if (results[0].value.truncated) warnings.push(`This range holds more GPS points than one report can carry. The most recent ${GPS_REPORT_MAX.toLocaleString('en-US')} are shown — narrow the date range for the complete trail.`);
    // Only the fields the route map and printed GPS log use, so a multi-day report
    // stays small enough to return in one response.
    const history = historyRows.filter(row => inWindow(row.timestamp))
      .map((row:any)=>({
        id: row.id,
        timestamp: row.timestamp,
        latitude: row.latitude,
        longitude: row.longitude,
        accuracy: row.accuracy,
        speed: row.speed,
        heading: row.heading,
        location: row.location,
        time_entry_id: row.time_entry_id,
        gps_recorded_account: row.officer_email,
        gps_account_type: includeLegacy&&String(row.officer_email||'').toLowerCase()===legacyEmail?'separate_legacy_support_account':'selected_account',
      }))
      .sort((a,b) => stamp(a.timestamp)-stamp(b.timestamp));
    if(includeLegacy)warnings.push('Includes GPS recorded under a separate historical Support Staff login. These points are marked with their original account; this does not establish that the Colonel account generated them.');
    const geofenceAlerts = alertRows.filter(row => inWindow(row.created_date));
    // Apply the same selected Eastern window to shift entries as GPS/alerts.
    // Include overlapping shifts, but never label an entire unrelated shift as part of a six-hour report.
    const entryOverlapsWindow = (row:any) => {
      const entryStart = stamp(row.clock_in);
      const entryEnd = row.clock_out ? stamp(row.clock_out) : Date.now();
      if (!Number.isFinite(entryStart) || !Number.isFinite(entryEnd) || entryEnd < entryStart) return false;
      return windowIntervals.some(([from, to]) => entryStart <= to && entryEnd >= from);
    };
    const entries = timeEntries.filter(entryOverlapsWindow)
      .map(({ id, clock_in, clock_out, location }: any) => ({ id, clock_in, clock_out, location }))
      .sort((a:any,b:any) => stamp(a.clock_in) - stamp(b.clock_in));
    if (hasWindow) warnings.push('Shift entries overlapping the selected window are shown with their actual clock-in/out times; GPS counts and route include only pings inside the window.');
    // Historical movement is reported against the vehicle the officer was assigned
    // for this date, identified by VIN, so a car can be traced through the dates it
    // was driven. A shift reservation wins over the officer's standing vehicle.
    let vehicle: any = null;
    try {
      const lower = (value: unknown) => String(value || '').trim().toLowerCase();
      const [vehicleRows, assignmentRows] = await Promise.all([
        readAll(entities.Vehicle, {}, 'vehicle_id', 2000),
        readAll(entities.VehicleAssignment, { assignment_date: { $gte: startDate, $lte: nextDate } }, 'assignment_date', 2000),
      ]);
      const officerSet = new Set(officerEmails);
      const reserved = assignmentRows.filter((row: any) => String(row.status || '') !== 'cancelled'
        && [row.primary_officer_email, row.partner_officer_email].some((value: unknown) => officerSet.has(lower(value))));
      const shiftAssignment = reserved.find((row: any) => row.assignment_date === startDate && row.status === 'active')
        || reserved.find((row: any) => row.assignment_date === startDate)
        || reserved.find((row: any) => row.assignment_date === endDate)
        || reserved[0]
        || null;
      // The officer's standing asset may be filed under any of their known
      // directory identities, so match every alias instead of one user id.
      const officerIds = new Set((directory || [])
        .filter((person: any) => aliasesFor(person).some((value: string) => officerEmails.includes(value)))
        .map((person: any) => String(person.id)));
      const standing = vehicleRows.find((row: any) => officerIds.has(String(row.assigned_to || ''))) || null;
      // A shift reservation may store the asset's record id, its unit label, or
      // its VIN. Resolve all three so the company asset record (VIN, year, make,
      // model) is always used instead of the bare unit number.
      const assignedKey = lower(shiftAssignment?.vehicle_id || shiftAssignment?.vehicle_label || shiftAssignment?.vin);
      const reservedRecord = shiftAssignment
        ? vehicleRows.find((row: any) => String(row.id) === String(shiftAssignment.vehicle_id))
          || vehicleRows.find((row: any) => [row.vehicle_id, row.vin, row.label]
            .filter(Boolean)
            .some((value: unknown) => lower(value) === assignedKey))
          || null
        : null;
      const record = reservedRecord || standing;
      if (record) vehicle = {
        vin: String(record.vin || '').trim().toUpperCase() || null,
        label: String(record.vehicle_id || '').trim() || null,
        make: record.make || null,
        model: record.model || null,
        year: record.year || null,
        assignment_date: shiftAssignment?.assignment_date || null,
        source: reservedRecord ? 'shift_assignment' : 'officer_default',
      };
      else if (shiftAssignment?.vehicle_label) vehicle = {
        vin: null,
        label: String(shiftAssignment.vehicle_label).trim() || null,
        make: null,
        model: null,
        year: null,
        assignment_date: shiftAssignment.assignment_date || null,
        source: 'shift_assignment',
      };
    } catch (error) {
      warnings.push('The assigned vehicle could not be loaded. This report identifies the movement by officer only.');
    }
    return Response.json({ history, geofenceAlerts, entries, warnings, vehicle, date: startDate, date_from: startDate, date_to: endDate, range_label: rangeLabel, officer_email: officer?.email || email, matched_email_aliases: officerEmails, legacy_gps_available:canIncludeLegacy, legacy_gps_included:includeLegacy, legacy_gps_email:canIncludeLegacy?legacyEmail:null, window_label: windowLabel, timeZone: 'America/New_York', generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Location audit report failed', error);
    const detail = String((error as any)?.message || '').slice(0, 180);
    return Response.json({ error: detail ? `Unable to load the complete GPS audit report: ${detail}` : 'Unable to load the complete GPS audit report. Please retry.' }, { status: 500 });
  }
});