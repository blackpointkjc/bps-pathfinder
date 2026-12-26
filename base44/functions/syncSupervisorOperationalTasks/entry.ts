import {loadReportWork} from '../../shared/reportWork.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { isOutOfOffice } from './absencePolicy.ts';
import { clean, lower, isSupervisorAccount as isSupervisor, supervisorDisplayName as displayName } from './supervisorIdentity.ts';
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



const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const validCoord = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
const validPosition = (lat: unknown, lon: unknown) => validCoord(lat) && validCoord(lon)
  && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180
  && !(Number(lat) === 0 && Number(lon) === 0);
const distanceMiles = (lat1:number, lon1:number, lat2:number, lon2:number) => {
  const r = 3958.8;
  const dLat = (lat2-lat1)*Math.PI/180;
  const dLon = (lon2-lon1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
};
async function readRows(label:string, loader:()=>Promise<any[]>, optional=false) {
  let last:any = null;
  for (let attempt=0; attempt<3; attempt+=1) {
    try {
      const rows = await loader();
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      last = error;
      if (attempt < 2) await delay(350 * (attempt + 1));
    }
  }
  console.error(`syncSupervisorOperationalTasks could not load ${label}`, last);
  if (optional) return [];
  throw last || new Error(`Unable to load ${label}`);
}
const eastern = (value: Date | string = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return { date:'', minutes:-1 };
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  }).formatToParts(date);
  const n = (type:string) => Number(parts.find(part => part.type === type)?.value || 0);
  return { date:`${n('year')}-${String(n('month')).padStart(2,'0')}-${String(n('day')).padStart(2,'0')}`, minutes:(n('hour')%24)*60+n('minute') };
};
const wallMinutes = (value:any) => {
  const match = clean(value).match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (!match) return -1;
  let hour = Number(match[1]);
  const suffix = lower(match[3]);
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  return hour * 60 + Number(match[2]);
};
const dayKey = (value:any) => eastern(value).date;
const wallStamp = (dateKey:string, minutes:number) => {
  if (!dateKey || !Number.isFinite(minutes) || minutes < 0) return null;
  const [year,month,day] = dateKey.split('-').map(Number);
  if (![year,month,day].every(Number.isFinite)) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / 60000) + minutes;
};
const easternStamp = (value:any) => {
  const parts = eastern(value);
  return wallStamp(parts.date, parts.minutes);
};
const siteNameFrom = (value:any) => clean(value).split(':')[0].split(' - ')[0].trim();

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const me = await base44.auth.me().then(__portalAppIdentity).catch(() => null);
    if (!me) return Response.json({ error:'Unauthorized' }, { status:401 });
    if (!isSupervisor(me)) return Response.json({ error:'Supervisor access required' }, { status:403 });

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const current = eastern();
    const recentCutoffIso = new Date(now - 21 * 86400000).toISOString();
    const recentCutoffDate = dayKey(recentCutoffIso);

    const users = await readRows('users', () => base44.asServiceRole.entities.User.list('-updated_date', 1500));
    const activeRows = await readRows('active officers', () => base44.asServiceRole.entities.ActiveOfficer.list('-last_update', 1500), true);
    const locations = await readRows('locations', () => base44.asServiceRole.entities.Location.list('site_name', 1000), true);
    const schedules = await readRows('today schedules', () => base44.asServiceRole.entities.Schedule.filter({ shift_date: current.date }, 'start_time', 1500), true);
    const timeEntries = await readRows('recent time entries', () => base44.asServiceRole.entities.TimeEntry.filter({ clock_in: { $gte: recentCutoffIso } }, '-clock_in', 5000), true);
    const dailyReports = await readRows('recent daily reports', () => base44.asServiceRole.entities.DailyActivityReport.filter({ report_date: { $gte: recentCutoffDate } }, '-report_date', 5000), true);
    const shiftReports = await readRows('recent shift reports', () => base44.asServiceRole.entities.ShiftReport.filter({ shift_date: { $gte: recentCutoffDate } }, '-shift_date', 5000), true);
    const teamWork=await loadReportWork(base44.asServiceRole.entities,recentCutoffDate,current.date);
    dailyReports.push(...teamWork.filter(row=>row.report_entity==='DailyActivityReport'));
    shiftReports.push(...teamWork.filter(row=>row.report_entity==='ShiftReport'));
    const complaints = await readRows('complaints', () => base44.asServiceRole.entities.Complaint.list('-complaint_date', 1000), true);
    const writeups = await readRows('write-ups', () => base44.asServiceRole.entities.WriteUpReport.list('-report_date', 1000), true);
    const reviews = await readRows('performance reviews', () => base44.asServiceRole.entities.PerformanceReview.list('-review_date', 1000), true);
    const inspections = await readRows('inspections', () => base44.asServiceRole.entities.InspectionReport.list('-inspection_date', 1000), true);
    const states = await readRows('supervisor task states', () => base44.asServiceRole.entities.WorkQueueState.filter({ queue_role:'supervisor' }, '-last_seen_at', 5000), true);

    const userByEmail = new Map<string, any>();
    const userById = new Map<string, any>();
    for (const user of users || []) {
      const hasOfficerRole = [user?.role, ...(Array.isArray(user?.additional_roles) ? user.additional_roles : [])]
        .some((value:any) => lower(value) === 'officer');
      if (!hasOfficerRole || !user?.email || user.termination_date || user.disabled === true
          || ['terminated','suspended'].includes(lower(user.employment_status))
          || ['terminated','suspended','disabled','pending'].includes(lower(user.account_status))) continue;
      userByEmail.set(lower(user.email), user);
      if (user?.id) userById.set(String(user.id), user);
    }
    const newestActive = new Map<string, any>();
    for (const row of activeRows || []) {
      const email = lower(row?.officer_email);
      if (!email || newestActive.has(email)) continue;
      newestActive.set(email, row);
    }
    const locationByName = new Map<string,any>();
    for (const location of locations || []) {
      if (!location?.site_name) continue;
      locationByName.set(lower(location.site_name), location);
    }
    const resolveSite = (value:any) => {
      const key = lower(siteNameFrom(value));
      if (!key) return null;
      if (locationByName.has(key)) return locationByName.get(key);
      return (locations || []).find((row:any) => {
        const site = lower(row.site_name);
        const raw = lower(value);
        return raw === site || raw.startsWith(site + ':') || raw.startsWith(site + ' - ');
      }) || null;
    };
    const originFor = (task:any) => {
      const site = resolveSite(task.location);
      if (site && validPosition(site.latitude, site.longitude)) return { lat:Number(site.latitude), lon:Number(site.longitude), source:'site' };
      const officer = task.officer_email ? newestActive.get(lower(task.officer_email)) : null;
      if (officer) {
        const gpsAt = new Date(officer.gps_updated_at || 0).getTime();
        const accuracy = Number(officer.accuracy);
        if (validPosition(officer.latitude, officer.longitude) && Number.isFinite(gpsAt) && gpsAt >= now - 5*60*1000 && (!Number.isFinite(accuracy) || accuracy <= 2000)) {
          return { lat:Number(officer.latitude), lon:Number(officer.longitude), source:'officer_gps' };
        }
        const officerSite = resolveSite(officer.current_location);
        if (officerSite && validPosition(officerSite.latitude, officerSite.longitude)) return { lat:Number(officerSite.latitude), lon:Number(officerSite.longitude), source:'officer_site' };
      }
      return null;
    };

    const attendanceEntries = (timeEntries || []).filter((entry:any) => entry.archived !== true && entry.clock_in);
    const dutyReports = [
      ...(dailyReports || []).map((report:any) => ({ ...report, report_date: report.report_date, source_report_type:'daily_activity_report' })),
      ...(shiftReports || []).map((report:any) => ({ ...report, report_date: report.report_date || report.shift_date, source_report_type:'shift_report' })),
    ];
    const validDutyReports = dutyReports.filter((report:any) => lower(report.status)!=='rejected'&&(lower(report.status)!=='draft'||report.team_credit_source==='schedule'));
    const tasks:any[] = [];

    for (const shift of schedules || []) {
      if (!userByEmail.has(lower(shift.officer_email))) continue;
      if (shift.archived === true || shift.is_open === true || lower(shift.officer_email) === 'open' || ['called_out','sent_home'].includes(lower(shift.attendance_status))) continue;
      const start = wallMinutes(shift.start_time);
      // Allow a 15-minute grace period; don't send first-time alerts hours late.
      const minutesLate = current.minutes - start;
      if (start < 0 || minutesLate < 15) continue;
      const taskKey = 'missed-clock-' + shift.id;
      if (minutesLate > 30 && !(states || []).some((state:any) => state.task_key === taskKey && state.status === 'open')) continue;
      const scheduledStamp = wallStamp(current.date, start);
      const hasPunch = attendanceEntries.some((entry:any) => {
        if (lower(entry.officer_email) !== lower(shift.officer_email)) return false;
        const inStamp = easternStamp(entry.clock_in);
        const outStamp = entry.clock_out ? easternStamp(entry.clock_out) : wallStamp(current.date, current.minutes);
        if (inStamp == null || scheduledStamp == null) return false;
        const alreadyOnDuty = outStamp != null && inStamp <= scheduledStamp + 5 && outStamp >= scheduledStamp - 5;
        const nearStart = inStamp >= scheduledStamp - 15 && inStamp <= scheduledStamp + 15;
        const sameSite = lower(siteNameFrom(entry.location)) === lower(siteNameFrom(shift.location));
        return alreadyOnDuty || nearStart || (sameSite && inStamp <= scheduledStamp + 15 && outStamp != null && outStamp >= scheduledStamp);
      });
      if (hasPunch) continue;
      const officer = userByEmail.get(lower(shift.officer_email));
      tasks.push({
        key:`missed-clock-${shift.id}`, kind:'missed_clock_in', source_id:String(shift.id), officer_id:String(officer?.id || ''), officer_email:lower(shift.officer_email),
        title:'Officer Failed to Check In', person:displayName(officer || { email:shift.officer_email }), location:clean(shift.location),
        detail:`${shift.start_time || 'Scheduled'} at ${siteNameFrom(shift.location) || 'assigned site'}`, priority:'critical',
        speech:`CAD alert. ${displayName(officer || { email:shift.officer_email })} failed to check in for the ${shift.start_time || 'scheduled'} shift at ${siteNameFrom(shift.location) || 'the assigned site'}. Supervisor follow-up has been assigned to you.`,
      });
    }

    // One continuous duty session creates one DAR obligation. Switch Site
    // creates additional TimeEntry rows, so merge contiguous rows for the same
    // officer before creating missing-report work. Either DailyActivityReport or
    // ShiftReport can satisfy the obligation, including a submitted team report
    // from another officer for the same property/session.
    const sessionSourceEntries = (timeEntries || [])
      .filter((entry:any) => entry?.id && entry.clock_in && entry.clock_out && entry.archived !== true && entry.performance_exception !== true)
      .filter((entry:any) => new Date(entry.clock_out).getTime() >= now - 21*86400000)
      .filter((entry:any) => userByEmail.has(lower(entry.officer_email)))
      .sort((a:any,b:any) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
    const sessions:any[] = [];
    const byOfficerSessions = new Map<string, any[]>();
    for (const entry of sessionSourceEntries) {
      const email = lower(entry.officer_email);
      if (!email) continue;
      if (!byOfficerSessions.has(email)) byOfficerSessions.set(email, []);
      byOfficerSessions.get(email)!.push(entry);
    }
    for (const [email, entries] of byOfficerSessions.entries()) {
      let session:any = null;
      for (const entry of entries) {
        const startMs = new Date(entry.clock_in).getTime();
        const endMs = new Date(entry.clock_out).getTime();
        if (!session || startMs > session.end_ms + 20*60*1000) {
          session = { officer_email:email, start_ms:startMs, end_ms:endMs, entries:[], sites:new Set<string>(), dates:new Set<string>() };
          sessions.push(session);
        }
        session.entries.push(entry);
        session.end_ms = Math.max(session.end_ms, endMs);
        session.sites.add(lower(siteNameFrom(entry.location)));
        session.dates.add(dayKey(entry.clock_in));
      }
    }

    // Merge separated TimeEntry rows for the same officer, Eastern date,
    // and site into one report obligation. Duplicate clock records must not
    // create multiple identical supervisor actions.
    const canonicalSessions = new Map<string, any>();
    for (const session of sessions) {
      const dateKey = [...session.dates].sort().join(',');
      const siteKey = [...session.sites].filter(Boolean).sort().join(',');
      const key = `${session.officer_email}|${dateKey}|${siteKey}`;
      const existing = canonicalSessions.get(key);
      if (existing) {
        existing.entries.push(...session.entries);
        existing.start_ms = Math.min(existing.start_ms, session.start_ms);
        existing.end_ms = Math.max(existing.end_ms, session.end_ms);
      } else {
        canonicalSessions.set(key, { ...session, entries:[...session.entries] });
      }
    }

    for (const session of canonicalSessions.values()) {
      const entryIds = new Set(session.entries.map((entry:any) => String(entry.id)));
      const covered = validDutyReports.some((report:any) => {
        if (report.shift_id && entryIds.has(String(report.shift_id))) return true;
        const reportDate = clean(report.report_date || report.shift_date);
        const reportSite = lower(siteNameFrom(report.location));
        const credited=lower(report.officer_email)===session.officer_email||(report.attached_officer_emails||[]).map(lower).includes(session.officer_email);
        const windowMatch=report.team_credit_source==='schedule'&&Date.parse(report.team_window_start)<session.end_ms&&Date.parse(report.team_window_end)>session.start_ms;
        if(report.team_credit_source==='schedule'&&report.team_window_start&&!windowMatch)return false;
        return (windowMatch||session.dates.has(reportDate)) && session.sites.has(reportSite) && (report.team_credit_source!=='schedule'||credited);
      });
      if (covered) continue;
      const first = session.entries[0];
      const officer = userByEmail.get(session.officer_email);
      const siteLabel = [...session.sites].filter(Boolean).join(' / ') || siteNameFrom(first.location) || 'assigned site';
      tasks.push({
        key:`missing-report-${first.id}`, kind:'missing_report', source_id:String(first.id), officer_id:String(officer?.id || ''), officer_email:session.officer_email,
        title:'Required Site Report Missing', person:displayName(officer || { email:session.officer_email }), location:siteLabel,
        detail:`${dayKey(first.clock_in)} · ${siteLabel}`, priority:'high',
        speech:`Attention supervisor. A required daily activity report is missing for ${displayName(officer || { email:session.officer_email })} at ${siteLabel}. Follow-up is assigned to you.`,
      });
    }

    for (const row of complaints || []) {
      if (!userByEmail.has(lower(row.officer_email))) continue;
      if (!['pending','under_investigation'].includes(lower(row.investigation_status))) continue;
      const officer = userByEmail.get(lower(row.officer_email));
      tasks.push({ key:`complaint-${row.id}`, kind:'complaint', source_id:String(row.id), officer_id:String(officer?.id || ''), officer_email:lower(row.officer_email), title:'Complaint Investigation', person:displayName(officer || { email:row.officer_email }), location:clean(row.location), detail:'Complaint investigation or follow-up required', priority:'high', speech:`Attention supervisor. A complaint investigation requires action for ${displayName(officer || { email:row.officer_email })}. The task is assigned to you.` });
    }
    for (const row of writeups || []) {
      if (!userByEmail.has(lower(row.officer_email))) continue;
      if (lower(row.status) !== 'pending_approval') continue;
      const officer = userByEmail.get(lower(row.officer_email));
      tasks.push({ key:`writeup-${row.id}`, kind:'writeup', source_id:String(row.id), officer_id:String(officer?.id || ''), officer_email:lower(row.officer_email), title:'Write-Up Review', person:displayName(officer || { email:row.officer_email }), location:clean(row.location), detail:'Disciplinary review requires supervisor action', priority:'high', speech:`Attention supervisor. A write-up requires supervisory review for ${displayName(officer || { email:row.officer_email })}. The task is assigned to you.` });
    }
    for (const row of reviews || []) {
      const stage = lower(row.workflow_stage || (row.supervisor_review_pending ? 'supervisor_pending' : ''));
      const officer = userById.get(String(row.officer_id || '')) || userByEmail.get(lower(row.officer_email));
      if (!officer) continue;
      if (stage === 'supervisor_pending' && !row.supervisor_review_completed) {
        tasks.push({ key:`review-${row.id}`, kind:'review', source_id:String(row.id), officer_id:String(officer?.id || row.officer_id || ''), officer_email:lower(row.officer_email), title:'Performance Review Pending', person:displayName(officer || { email:row.officer_email }), location:clean(officer?.assigned_location), detail:'Supervisor review and ratings require action', priority:'high', speech:`Attention supervisor. A performance review for ${displayName(officer || { email:row.officer_email })} requires your action.` });
      }
      if (stage === 'officer_pending' && !row.officer_acknowledged) {
        tasks.push({ key:`review-followup-${row.id}`, kind:'review_follow_up', source_id:String(row.id), officer_id:String(officer?.id || row.officer_id || ''), officer_email:lower(row.officer_email), title:'Performance Review Follow-Up', person:displayName(officer || { email:row.officer_email }), location:clean(officer?.assigned_location), detail:'Officer acknowledgement follow-up requires action', priority:'normal', speech:`Supervisor reminder. Officer acknowledgement is still pending for ${displayName(officer || { email:row.officer_email })}'s performance review.` });
      }
    }
    for (const row of inspections || []) {
      if (!userByEmail.has(lower(row.officer_email))) continue;
      if (!row.follow_up_required || row.follow_up_completed) continue;
      const officer = userByEmail.get(lower(row.officer_email));
      tasks.push({ key:`inspection-${row.id}`, kind:'inspection', source_id:String(row.id), officer_id:String(officer?.id || ''), officer_email:lower(row.officer_email), title:'Officer Inspection Follow-Up', person:displayName(officer || { email:row.officer_email }), location:clean(row.location), detail:clean(row.location) || 'Inspection follow-up required', priority:'high', speech:`Attention supervisor. An officer inspection follow-up is pending for ${displayName(officer || { email:row.officer_email })}. The task is assigned to you.` });
    }

    // Fold the legacy supervisor_reports work-queue rows into this same closest-
    // supervisor assignment engine. The underlying report remains authoritative:
    // once its status no longer requires review, retire the old queue state and
    // acknowledge any stale notification so completed reports can never replay.
    const reportReviewEntityByTitle:Record<string,string> = {
      'Shift Report':'ShiftReport',
      'Daily Activity Report':'DailyActivityReport',
      'Incident Report':'IncidentReport',
      'Trespass Notice':'TrespassingNotice',
      'Parking Violation':'ParkingViolation',
      'Criminal Complaint':'CriminalComplaint',
      'Dispatcher Shift Log':'DispatcherShiftReport',
      'Use of Force Report':'UseOfForceReport',
      'Confidential Report':'ConfidentialReport',
      'Maintenance Report':'MaintenanceReport',
      'Open Door Report':'OpenDoorReport',
    };
    const reportPendingStatuses:Record<string,Set<string>> = {
      'Shift Report':new Set(['submitted']),
      'Daily Activity Report':new Set(['submitted']),
      'Incident Report':new Set(['submitted','pending']),
      'Trespass Notice':new Set(['active']),
      'Parking Violation':new Set(['issued']),
      'Criminal Complaint':new Set(['submitted']),
      'Dispatcher Shift Log':new Set(['submitted']),
      'Use of Force Report':new Set(['submitted']),
      'Confidential Report':new Set(['new','submitted','pending']),
      'Maintenance Report':new Set(['reported','in_progress']),
      'Open Door Report':new Set(['open','referred']),
    };
    const seenReportReviewKeys = new Set<string>();
    for (const state of states || []) {
      if (isOutOfOffice((users || []).find(user => String(user.id) === String(state.assigned_to_id || '')))) continue;
      if (lower(state.status) !== 'open' || lower(state.source_kind) !== 'report_review') continue;
      const taskKey = clean(state.task_key);
      if (!taskKey || seenReportReviewKeys.has(taskKey)) continue;
      seenReportReviewKeys.add(taskKey);
      const title = clean(state.title) || 'Report Review';
      const entityName = reportReviewEntityByTitle[title];
      const entityApi = entityName ? (base44.asServiceRole.entities as any)[entityName] : null;
      const source = entityApi && state.source_id ? await entityApi.get(String(state.source_id)).catch(() => null) : null;
      const requiredStatuses = reportPendingStatuses[title];
      const stillPending = Boolean(source && requiredStatuses?.has(lower(source.status)));
      if (!stillPending) {
        state.status = 'auto_completed';
        await base44.asServiceRole.entities.WorkQueueState.update(state.id, {
          status:'auto_completed', completed_at:nowIso, completed_by:'Pathfinder Supervisor Operations',
          completion_note:'Report no longer requires supervisor review.', last_seen_at:nowIso,
        }).catch(() => null);
        if (state.alert_notification_id) {
          await base44.asServiceRole.entities.Notification.update(state.alert_notification_id, { is_read:true, acknowledged_at:nowIso }).catch(() => null);
        }
        continue;
      }
      const sourceEmail = lower(source.officer_email || source.reporting_officer_email || source.created_by_email || source.created_by);
      const officer = userByEmail.get(sourceEmail);
      const sourceLocation = clean(source.location || source.site_name || source.property_name || source.address || state.source_location);
      const routineDar = title === 'Daily Activity Report';
      if (routineDar && state.alert_notification_id) {
        await base44.asServiceRole.entities.Notification.update(state.alert_notification_id, { is_read:true, acknowledged_at:nowIso }).catch(() => null);
        await base44.asServiceRole.entities.WorkQueueState.update(state.id, { alert_notification_id:'', last_seen_at:nowIso }).catch(() => null);
        state.alert_notification_id = '';
      }
      tasks.push({
        key:taskKey,
        kind:'report_review',
        source_id:String(state.source_id || source.id || ''),
        officer_id:String(officer?.id || source.officer_id || ''),
        officer_email:sourceEmail,
        title:`${title} Awaiting Review`,
        person:clean(state.person) || displayName(officer || { email:sourceEmail }),
        location:sourceLocation,
        detail:sourceLocation || clean(source.report_number) || 'Submitted report requires supervisor review',
        priority:title === 'Use of Force Report' ? 'critical' : 'high',
        suppress_alert:routineDar,
        speech:routineDar ? '' : `Attention supervisor. ${title} from ${clean(state.person) || displayName(officer || { email:sourceEmail })} requires review${sourceLocation ? ` at ${sourceLocation}` : ''}. The review has been assigned to you.`,
      });
    }

    // Multiple supervisor browsers can run this synchronizer at the same time.
    // Collapse any legacy/racing duplicate rows by task_key before calculating
    // workload or assigning new work. A duplicate-consolidation completion is
    // not a real task completion and therefore must not suppress the canonical
    // open row on the next synchronization pass.
    const groupedStates = new Map<string,any[]>();
    for (const state of states || []) {
      if (isOutOfOffice((users || []).find(user => String(user.id) === String(state.assigned_to_id || '')))) continue;
      const key = clean(state.task_key);
      if (!key) continue;
      if (!groupedStates.has(key)) groupedStates.set(key, []);
      groupedStates.get(key)!.push(state);
    }
    const stateByKey = new Map<string,any>();
    const duplicateStates:any[] = [];
    for (const [key, group] of groupedStates) {
      const sorted = [...group].sort((a:any,b:any) =>
        new Date(b.last_seen_at || b.updated_date || b.created_date || 0).getTime()
        - new Date(a.last_seen_at || a.updated_date || a.created_date || 0).getTime()
      );
      const trueCompletion = sorted.find((state:any) =>
        ['completed','auto_completed'].includes(lower(state.status))
        && !lower(state.completion_note).includes('duplicate supervisor task state')
      );
      if (trueCompletion) {
        stateByKey.set(key, trueCompletion);
        duplicateStates.push(...sorted.filter((state:any) => lower(state.status) === 'open'));
        continue;
      }
      const openStates = sorted.filter((state:any) => lower(state.status) === 'open');
      const canonical = openStates[0] || sorted[0];
      if (canonical) stateByKey.set(key, canonical);
      duplicateStates.push(...openStates.slice(1));
    }
    const duplicateBatch = duplicateStates.slice(0, 250);
    for (let index = 0; index < duplicateBatch.length; index += 10) {
      await Promise.all(duplicateBatch.slice(index, index + 10).map(async (duplicate:any) => {
        await base44.asServiceRole.entities.WorkQueueState.update(duplicate.id, {
          status:'auto_completed', completed_at:nowIso, completed_by:'Pathfinder Supervisor Operations',
          completion_note:'Duplicate supervisor task state consolidated automatically.', last_seen_at:nowIso,
        }).catch(() => null);
        if (duplicate.alert_notification_id) {
          await base44.asServiceRole.entities.Notification.update(duplicate.alert_notification_id, {
            is_read:true, acknowledged_at:nowIso,
          }).catch(() => null);
        }
      }));
    }
    const activeTaskKeys = new Set(tasks.map(task => task.key));
    const managedKinds = new Set(['missed_clock_in','missing_report','complaint','writeup','review','review_follow_up','inspection','report_review']);

    // Automatically close generated tasks that no longer exist in the source data.
    for (const state of states || []) {
      if (isOutOfOffice((users || []).find(user => String(user.id) === String(state.assigned_to_id || '')))) continue;
      if (state.status !== 'open' || !managedKinds.has(clean(state.source_kind)) || activeTaskKeys.has(clean(state.task_key))) continue;
      await base44.asServiceRole.entities.WorkQueueState.update(state.id, {
        status:'auto_completed', completed_at:nowIso, completed_by:'Pathfinder Supervisor Operations',
        completion_note:'Source condition cleared automatically.', last_seen_at:nowIso,
      }).catch(() => null);
      if (state.alert_notification_id) {
        await base44.asServiceRole.entities.Notification.update(state.alert_notification_id, { is_read:true, acknowledged_at:nowIso }).catch(() => null);
      }
    }

    // Clear replayed/stale task banners: unread supervisor_task notifications
    // whose task no longer exists, plus every legacy daily-report announcement
    // (that announcement path is retired), are acknowledged so they can never
    // return after a supervisor finishes the item or the source condition clears.
    const unreadTaskNotifications = await readRows('unread supervisor task notifications', () =>
      base44.asServiceRole.entities.Notification.filter({ type: 'supervisor_task', is_read: false }, '-created_date', 500), true);
    for (const notification of unreadTaskNotifications || []) {
      const key = clean(notification.task_key);
      if (!key || (!key.startsWith('missing-report-') && activeTaskKeys.has(key))) continue;
      await base44.asServiceRole.entities.Notification.update(notification.id, { is_read: true, acknowledged_at: nowIso }).catch(() => null);
    }

    const workload = new Map<string,number>();
    for (const state of stateByKey.values()) {
      if (state.status === 'open' && state.assigned_to_id) workload.set(String(state.assigned_to_id), (workload.get(String(state.assigned_to_id)) || 0) + 1);
    }
    const sessionHealthyCutoff = now - 15*60*1000;
    const gpsFreshCutoff = now - 5*60*1000;
    const candidates = (users || []).filter(user => isSupervisor(user) && !isOutOfOffice(user)).map((user:any) => {
      const session = newestActive.get(lower(user.email));
      const sessionAt = new Date(session?.last_update || 0).getTime();
      const status = lower(session?.status || user.status);
      if (!session || session.session_active === false || !Number.isFinite(sessionAt) || sessionAt < sessionHealthyCutoff) return null;
      if (['out of service','out_of_service','oos','distress','emergency'].includes(status)) return null;
      const gpsAt = new Date(session.gps_updated_at || 0).getTime();
      const accuracy = Number(session.accuracy);
      if (validPosition(session.latitude, session.longitude) && Number.isFinite(gpsAt) && gpsAt >= gpsFreshCutoff && (!Number.isFinite(accuracy) || accuracy <= 2000)) {
        return { user, lat:Number(session.latitude), lon:Number(session.longitude), positionSource:'gps', workload:workload.get(String(user.id)) || 0 };
      }
      const site = resolveSite(session.current_location || user.assigned_location);
      if (site && validPosition(site.latitude, site.longitude)) {
        return { user, lat:Number(site.latitude), lon:Number(site.longitude), positionSource:'site', workload:workload.get(String(user.id)) || 0 };
      }
      return { user, lat:null, lon:null, positionSource:'none', workload:workload.get(String(user.id)) || 0 };
    }).filter(Boolean);

    const assigned:any[] = [];
    for (const task of tasks) {
      const existing = stateByKey.get(task.key);
      const owner = (users || []).find(user => String(user.id) === String(existing?.assigned_to_id || '') || (existing?.assigned_to_email && lower(user.email) === lower(existing.assigned_to_email)));
      if (isOutOfOffice(owner)) continue; // Keep the assignment untouched until return.
      if (existing?.status === 'completed' || existing?.status === 'auto_completed') continue;
      const origin = originFor(task);
      const eligible = candidates.filter((candidate:any) => String(candidate.user.id) !== String(task.officer_id || ''));
      if (!eligible.length) continue;

      let chosen:any = existing?.absence_owner_id && owner && !isOutOfOffice(owner) ? {user:owner,positionSource:'absence',workload:workload.get(String(owner.id))||0} : null;
      let distance:number | null = null;
      let basis = 'least_loaded';
      if (owner?.out_of_office && !isOutOfOffice(owner)) chosen = {user:owner,positionSource:'return',workload:workload.get(String(owner.id)) || 0};
      if (origin && !chosen) {
        const withPosition = eligible.filter((candidate:any) => validPosition(candidate.lat, candidate.lon))
          .map((candidate:any) => ({ ...candidate, distance:distanceMiles(origin.lat, origin.lon, candidate.lat, candidate.lon) }))
          .sort((a:any,b:any) => a.distance-b.distance || a.workload-b.workload);
        if (withPosition.length) {
          chosen = withPosition[0];
          distance = chosen.distance;
          basis = chosen.positionSource === 'gps' ? 'nearest_gps' : 'nearest_site';
        }
      }
      if (!chosen) chosen = [...eligible].sort((a:any,b:any) => a.workload-b.workload || displayName(a.user).localeCompare(displayName(b.user)))[0];
      if (!chosen?.user?.id || !chosen.user.email) continue;

      const assignmentChanged = !existing || String(existing.assigned_to_id || '') !== String(chosen.user.id);
      let state = existing;
      if (!state) {
        state = await base44.asServiceRole.entities.WorkQueueState.create({
          task_key:task.key, queue_role:'supervisor', status:'open', title:task.title, person:task.person,
          source_kind:task.kind, source_id:task.source_id, assigned_to_id:String(chosen.user.id),
          assigned_to_email:lower(chosen.user.email), assigned_to_name:displayName(chosen.user), assigned_at:nowIso,
          assigned_distance_miles:distance === null ? null : Number(distance.toFixed(2)), assignment_basis:basis,
          source_location:task.location || '', source_latitude:origin?.lat ?? null, source_longitude:origin?.lon ?? null,
          last_seen_at:nowIso,
        });
        workload.set(String(chosen.user.id), (workload.get(String(chosen.user.id)) || 0) + 1);
      } else if (assignmentChanged) {
        if (state.alert_notification_id) {
          await base44.asServiceRole.entities.Notification.update(state.alert_notification_id, { is_read:true, acknowledged_at:nowIso }).catch(() => null);
        }
        state = await base44.asServiceRole.entities.WorkQueueState.update(state.id, {
          assigned_to_id:String(chosen.user.id), assigned_to_email:lower(chosen.user.email), assigned_to_name:displayName(chosen.user),
          assigned_at:nowIso, assigned_distance_miles:distance === null ? null : Number(distance.toFixed(2)), assignment_basis:basis,
          source_location:task.location || '', source_latitude:origin?.lat ?? null, source_longitude:origin?.lon ?? null,
          last_seen_at:nowIso, alert_notification_id:'',
        });
      } else {
        await base44.asServiceRole.entities.WorkQueueState.update(state.id, { last_seen_at:nowIso }).catch(() => null);
      }

      // Missing daily reports stay in the Supervisor Operations work queue, but
      // they must not create a global red banner/voice announcement for every report.
      if ((assignmentChanged || !state?.alert_notification_id) && task.kind !== 'missing_report' && task.suppress_alert !== true) {
        const eventKey = `supervisor-task:${task.key}:${chosen.user.id}`;
        const prior = await base44.asServiceRole.entities.Notification.filter({ recipient_email:lower(chosen.user.email), type:'supervisor_task', task_key:task.key, is_read:false }, '-created_date', 5).catch(() => []);
        let notification = prior?.[0] || null;
        if (!notification) {
          notification = await base44.asServiceRole.entities.Notification.create({
            recipient_email:lower(chosen.user.email), type:'supervisor_task', title:task.title,
            message:`${task.person} · ${task.detail}`, is_read:false, related_id:task.source_id, priority:task.priority,
            requires_acknowledgment:true, source_name:'Supervisor Operations', task_key:task.key,
            event_key:eventKey, announcement_text:task.speech,
          });
        }
        if (notification?.id && state?.id) {
          await base44.asServiceRole.entities.WorkQueueState.update(state.id, { alert_notification_id:notification.id, last_seen_at:nowIso }).catch(() => null);
          state = { ...state, alert_notification_id:notification.id };
        }
      }
      assigned.push({
        ...state,
        detail:task.detail,
        priority:task.priority,
        announcement_text:task.speech,
        event_key:`supervisor-task:${task.key}:${chosen.user.id}`,
      });
    }

    const myId = String(me.id || '');
    const myEmail = lower(me.email);
    const myAssigned = assigned
      .filter((task:any) => String(task.assigned_to_id || '') === myId || lower(task.assigned_to_email) === myEmail)
      .sort((a:any,b:any) => {
        const priority = (v:any) => ({critical:4,high:3,normal:2,low:1}[lower(v)] || 0);
        return priority(b.priority)-priority(a.priority) || new Date(a.assigned_at || 0).getTime()-new Date(b.assigned_at || 0).getTime();
      });

    return Response.json({
      success:true,
      generated_at:nowIso,
      open_task_count:assigned.length,
      assigned_tasks:myAssigned,
      assigned_to_me_count:myAssigned.length,
      active_supervisors:candidates.map((candidate:any)=>({ id:candidate.user.id, name:displayName(candidate.user), unit_number:candidate.user.unit_number || '', position_source:candidate.positionSource })),
    });
  } catch (error) {
    console.error('syncSupervisorOperationalTasks failed', error);
    return Response.json({ error:error?.message || 'Unable to synchronize supervisor operational tasks', assigned_tasks:[] }, { status:500 });
  }
});