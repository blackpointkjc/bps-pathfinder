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
const dayKey = (value: unknown) => {
  const time = stamp(value);
  if (!Number.isFinite(time)) return '';
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(time));
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value).join('-');
};
// Eastern wall clock for a timestamp: calendar day plus minutes since midnight.
const easternClock = (value: unknown) => {
  const time = stamp(value);
  if (!Number.isFinite(time)) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(time));
  const pick = (type: string) => parts.find(p => p.type === type)?.value || '0';
  return {
    day: `${pick('year')}-${pick('month')}-${pick('day')}`,
    minutes: (Number(pick('hour')) % 24) * 60 + Number(pick('minute')),
  };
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
async function readAll(entity: any, query: any, sort: string, limit = 5000) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await entity.filter(query, sort, limit);
      const rows = Array.isArray(result) ? result : [];
      if (rows.length >= limit) throw new Error(`This report reached the ${limit}-record safety limit. Narrow the time window to avoid omitting records.`);
      return rows;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(450 * (attempt + 1));
    }
  }
  throw lastError || new Error('Unable to load location audit records');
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
    const inWindow = (value: unknown) => {
      const clock = easternClock(value);
      if (!clock) return false;
      const inRange = clock.day >= startDate && clock.day <= endDate;
      if (!hasWindow) return inRange;
      if (startTime <= endTime) return inRange && clock.minutes >= startTime && clock.minutes <= endTime;
      // Overnight window: from the start time on any selected day through the end
      // time on the following morning.
      return (inRange && clock.minutes >= startTime)
        || (clock.minutes <= endTime && clock.day > startDate && clock.day <= nextDate);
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
    const results = await Promise.allSettled([
      readAll(entities.LocationHistory, { officer_email: emailFilter, timestamp: { $gte: start.toISOString(), $lt: end } }, 'timestamp', 5000),
      readAll(entities.GeofenceAlert, { officer_email: emailFilter, created_date: { $gte: start.toISOString(), $lt: end } }, 'created_date', 2000),
      readAll(entities.TimeEntry, { officer_email: emailFilter, clock_in: { $lt: end }, $or: [{ clock_out: { $gte: start.toISOString() } }, { clock_out: null }, { clock_out: { $exists: false } }] }, 'clock_in', 1000),
    ]);
    if (results[0].status === 'rejected') throw results[0].reason;
    const historyRows = results[0].value;
    const alertRows = results[1].status === 'fulfilled' ? results[1].value : [];
    const timeEntries = results[2].status === 'fulfilled' ? results[2].value : [];
    const warnings = results.slice(1).flatMap((result, index) => result.status === 'rejected' ? [index === 0 ? 'Geofence alerts could not load. Retry to include them.' : 'Time entries could not load. Retry to include shift times.'] : []);
    const history = historyRows.filter(row => inWindow(row.timestamp))
      .map((row:any)=>({...row,gps_recorded_account:row.officer_email,gps_account_type:includeLegacy&&String(row.officer_email||'').toLowerCase()===legacyEmail?'separate_legacy_support_account':'selected_account'}))
      .sort((a,b) => stamp(a.timestamp)-stamp(b.timestamp));
    if(includeLegacy)warnings.push('Includes GPS recorded under a separate historical Support Staff login. These points are marked with their original account; this does not establish that the Colonel account generated them.');
    const geofenceAlerts = alertRows.filter(row => inWindow(row.created_date));
    // Apply the same selected Eastern window to shift entries as GPS/alerts.
    // Include overlapping shifts, but never label an entire unrelated shift as part of a six-hour report.
    const entryOverlapsWindow = (row:any) => {
      const entryStart = stamp(row.clock_in);
      const entryEnd = row.clock_out ? stamp(row.clock_out) : Date.now();
      if (!Number.isFinite(entryStart) || !Number.isFinite(entryEnd) || entryEnd < entryStart) return false;
      if (!hasWindow) return rangeDays.some(day => dayKey(row.clock_in) <= day && (!row.clock_out || dayKey(row.clock_out) >= day));
      // A bounded scan accounts for DST transitions without treating ET as fixed UTC-5.
      const scanStart = Math.max(entryStart, stamp(start.toISOString()) - 24*3600000);
      const scanEnd = Math.min(entryEnd, stamp(end) + 24*3600000);
      for (let at=scanStart;at<=scanEnd;at+=60000) if (inWindow(new Date(at).toISOString())) return true;
      return false;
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
    return Response.json({ error: 'Unable to load the complete GPS audit report. Please retry.' }, { status: 500 });
  }
});