const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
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
    let __portalService=false;
    if(!__portalCaller && req.headers.get('Authorization')){try{await base44.entities.SystemScanRun.list('-created_date',1);__portalService=true;}catch{}}
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity);
    if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 });
    // Matches the management location-history page; never expose a service-role report to a broader audience.
    if (user.role !== 'admin') return Response.json({ error: 'Administrator access required' }, { status: 403 });
    const input = await req.json();
    const email = String(input.officer_email || '').trim().toLowerCase();
    const date = String(input.date || '');
    const start = new Date(date + 'T00:00:00Z');
    if (!email || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(start.getTime()) || start.toISOString().slice(0,10) !== date) {
      return Response.json({ error: 'Choose a valid officer and date' }, { status: 400 });
    }
    // A 48-hour UTC envelope contains the entire selected Eastern day, including DST changes.
    const end = new Date(start.getTime() + 48 * 3600000).toISOString();
    // Optional Eastern-time window (HH:MM). An overnight window such as 18:00-06:00
    // is anchored on the selected date's evening, so a night shift can be reviewed
    // without merging into the next day's daytime activity.
    const startTime = parseClock(input.start_time);
    const endTime = parseClock(input.end_time);
    const hasWindow = startTime !== null && endTime !== null;
    const nextDate = new Date(start.getTime() + 24 * 3600000).toISOString().slice(0, 10);
    const inWindow = (value: unknown) => {
      if (!hasWindow) return dayKey(value) === date;
      const clock = easternClock(value);
      if (!clock) return false;
      if (startTime <= endTime) return clock.day === date && clock.minutes >= startTime && clock.minutes <= endTime;
      return (clock.day === date && clock.minutes >= startTime) || (clock.day === nextDate && clock.minutes <= endTime);
    };
    const windowLabel = hasWindow
      ? `${clockLabel(startTime)}-${clockLabel(endTime)} ET${startTime > endTime ? ' (overnight)' : ''}`
      : 'Full day';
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
    const selectedDays = hasWindow && startTime > endTime ? [date, nextDate] : [date];
    const entryOverlapsWindow = (row:any) => {
      const entryStart = stamp(row.clock_in);
      const entryEnd = row.clock_out ? stamp(row.clock_out) : Date.now();
      if (!Number.isFinite(entryStart) || !Number.isFinite(entryEnd) || entryEnd < entryStart) return false;
      if (!hasWindow) return selectedDays.some(day => dayKey(row.clock_in) <= day && (!row.clock_out || dayKey(row.clock_out) >= day));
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
        readAll(entities.VehicleAssignment, { assignment_date: { $gte: date, $lte: nextDate } }, 'assignment_date', 2000),
      ]);
      const officerSet = new Set(officerEmails);
      const reserved = assignmentRows.filter((row: any) => String(row.status || '') !== 'cancelled'
        && [row.primary_officer_email, row.partner_officer_email].some((value: unknown) => officerSet.has(lower(value))));
      const shiftAssignment = reserved.find((row: any) => row.assignment_date === date && row.status === 'active')
        || reserved.find((row: any) => row.assignment_date === date)
        || reserved.find((row: any) => row.assignment_date === nextDate)
        || reserved[0]
        || null;
      const standing = officer ? vehicleRows.find((row: any) => String(row.assigned_to || '') === String(officer.id)) || null : null;
      const record = shiftAssignment
        ? vehicleRows.find((row: any) => String(row.id) === String(shiftAssignment.vehicle_id)) || null
        : standing;
      const label = shiftAssignment?.vehicle_label || record?.vehicle_id || '';
      if (record || label) vehicle = {
        vin: String(record?.vin || '').trim() || null,
        label: String(label || '').trim() || null,
        make: record?.make || null,
        model: record?.model || null,
        year: record?.year || null,
        assignment_date: shiftAssignment?.assignment_date || null,
        source: shiftAssignment ? 'shift_assignment' : 'officer_default',
      };
    } catch (error) {
      warnings.push('The assigned vehicle could not be loaded. This report identifies the movement by officer only.');
    }
    return Response.json({ history, geofenceAlerts, entries, warnings, vehicle, date, officer_email: officer?.email || email, matched_email_aliases: officerEmails, legacy_gps_available:canIncludeLegacy, legacy_gps_included:includeLegacy, legacy_gps_email:canIncludeLegacy?legacyEmail:null, window_label: windowLabel, timeZone: 'America/New_York', generatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Location audit report failed', error);
    return Response.json({ error: 'Unable to load the complete GPS audit report. Please retry.' }, { status: 500 });
  }
});