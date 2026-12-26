const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { reconcileAbsences, shiftOverlapsLeave, leaveWindow } from './absenceLifecycle.ts';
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
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;

const normalizeRoles = (user: any) => new Set((user?.additional_roles || []).map((role: string) => String(role).toLowerCase()));
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function readRowsWithRetry(label: string, loader: () => Promise<any[]>) {
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const rows = await loader();
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(450 * (attempt + 1));
    }
  }
  console.error(`getPTORequests could not load ${label}`, lastError);
  throw lastError || new Error(`Unable to load ${label}`);
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const action = body.action || 'list';
    const roles = normalizeRoles(user);
    const hasHR = user.role === 'admin' || roles.has('hr') || roles.has('full_access');

    if (action === 'ensure_admin_grants') {
      // Legacy compatibility only. Automatic grants are intentionally disabled.
      // PTO grants/bonuses now live in PTOAdjustment and are never created on page load.
      return Response.json({ success: true, granted: 0, synchronized: 0, disabled: true });
    }

    if (action === 'list') {
      // Ordinary employees only need their own records; avoid a 5,000-row
      // company-wide scan for every PTO page load. Keep HR's full ledger intact.
      const requests = await readRowsWithRetry(
        'time off requests',
        () => hasHR
          ? base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 1000)
          : base44.asServiceRole.entities.TimeOffRequest.filter({ requested_by_email: String(user.email || '').toLowerCase() }, '-created_date', 250),
      );
      const visibleRequests = (requests || []).filter((entry: any) => {
        if (entry.reason === 'PTO workflow verification record') return false;
        // Balance adjustments are not leave requests and must never appear in PTO request history.
        if (/^PTO Bonus\b|^Admin PTO Grant\b|^Manual PTO\b|^Manual sick time\b|^Legacy duplicate grant\b|^Legacy balance entry\b/i.test(String(entry.admin_notes || ''))) return false;
        if (/^Annual administrative PTO grant$/i.test(String(entry.reason || ''))) return false;
        return true;
      });
      if (hasHR) return Response.json({ success: true, requests: visibleRequests });
      const myEmail = String(user.email || '').toLowerCase();
      const myId = String(user.id || '');
      const mine = visibleRequests.filter((entry: any) => {
        const requestEmail = String(entry.requested_by_email || entry.created_by || '').toLowerCase();
        const creatorId = String(entry.created_by_id || '');
        return requestEmail === myEmail || (!!myId && creatorId === myId);
      });
      return Response.json({ success: true, requests: mine });
    }

    if (action === 'submit') {
      const { start_date, end_date, start_at, end_at, time_zone, reason, request_type = 'paid', hours_requested = 0, pto_balance_at_request = 0 } = body;
      const duration=Date.parse(end_at)-Date.parse(start_at);
      if(!Number.isFinite(duration)||duration<=0||time_zone!=='America/New_York'||!['paid','unpaid'].includes(request_type)||!Number.isFinite(Number(hours_requested))||Number(hours_requested)<=0||Number(hours_requested)>duration/3600000)
        return Response.json({error:'Start and return dates/times (Eastern), leave type, reason and valid requested work hours are required.'},{status:400});
      const businessDate=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(value));
      if(start_date!==businessDate(start_at)||end_date!==businessDate(end_at))return Response.json({error:'Dates must match the requested Eastern start and return times.'},{status:400});
      if (!start_date || !end_date || !String(reason||'').trim()) {
        return Response.json({ error: 'Start date, end date, and reason are required' }, { status: 400 });
      }
      const employee=await base44.asServiceRole.entities.User.get(user.id);
      if(request_type==='paid'&&Number(hours_requested)>Number(employee.pto_balance_hours||0))return Response.json({error:'Requested paid hours exceed your current PTO balance.'},{status:409});
      const existing=await base44.asServiceRole.entities.TimeOffRequest.filter({requested_by_email:user.email,status:{$in:['pending','approved']}},'-start_date',1000);
      if(existing.some(r=>{const w=leaveWindow(r);return Date.parse(start_at)<Date.parse(w.end)&&Date.parse(end_at)>Date.parse(w.start);} ))return Response.json({error:'A pending or approved leave request already overlaps these times.'},{status:409});
      const created = await base44.asServiceRole.entities.TimeOffRequest.create({
        start_date,
        end_date,
        start_at, end_at, time_zone,
        reason,
        request_type,
        hours_requested: Number(hours_requested || 0),
        pto_balance_at_request: Number(employee.pto_balance_hours || 0),
        status: 'pending',
        requested_by_email: user.email,
        requested_by_name: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email,
      });
      return Response.json({ success: true, request: created });
    }

    if (['review','cancel_pending','cancel_approved'].includes(action) && user.role !== 'admin' && !roles.has('full_access')) return Response.json({error:'Administrator scheduling access required to approve or cancel time off'},{status:403});
    if (!hasHR) return Response.json({ error: 'HR access required' }, { status: 403 });

    if (action === 'cancel_pending') {
      const { request_id, admin_notes = '' } = body;
      if (!request_id) return Response.json({ error: 'PTO request is required' }, { status: 400 });
      const all = await readRowsWithRetry(
        'time off requests',
        () => base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 5000),
      );
      const request = (all || []).find((entry: any) => entry.id === request_id);
      if (!request) return Response.json({ error: 'PTO request not found' }, { status: 404 });
      if (String(request.status || '').toLowerCase() !== 'pending') return Response.json({ error: 'Only pending PTO requests can be cancelled here' }, { status: 400 });
      await base44.asServiceRole.entities.TimeOffRequest.update(request_id, {
        status: 'cancelled',
        cancelled_by: user.email,
        cancelled_date: new Date().toISOString(),
        hours_restored: 0,
        admin_notes: admin_notes || 'Pending PTO request cancelled by Admin.',
      });
      const officerEmail = request.requested_by_email || request.created_by;
      if (officerEmail) {
        await base44.asServiceRole.entities.Notification.create({
          recipient_email: String(officerEmail).toLowerCase(),
          type: 'schedule_changed',
          title: 'Time Off Request Cancelled',
          message: `Your pending time off request for ${request.start_date} through ${request.end_date} was cancelled by Admin. No PTO hours were deducted.`,
          related_id: request.id,
          priority: 'normal',
          source_name: 'Admin Scheduling',
        });
      }
      return Response.json({ success: true, cancelled: true, restored_hours: 0 });
    }

    if (action === 'review') {
      const { request_id, status, admin_notes = '' } = body;
      if (!request_id || !['approved', 'denied'].includes(status)) {
        return Response.json({ error: 'A request and valid decision are required' }, { status: 400 });
      }
      const all = await readRowsWithRetry(
        'time off requests',
        () => base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 5000),
      );
      const request = (all || []).find((entry: any) => entry.id === request_id);
      if (!request) return Response.json({ error: 'PTO request not found' }, { status: 404 });

      const retryingApproval=status==='approved'&&request.status==='approved'&&request.approval_sync_complete===false;
      if (request.status !== 'pending'&&!retryingApproval) return Response.json({error:'This request has already been reviewed; refresh before making another decision'},{status:409});
      const approvalOfficer=await base44.asServiceRole.entities.User.filter({email:request.requested_by_email||request.created_by},undefined,1);
      if(status==='approved'&&request.request_type==='paid'&&!retryingApproval&&Number(request.hours_requested||0)>Number(approvalOfficer[0]?.pto_balance_hours||0))return Response.json({error:'Current PTO balance is insufficient. Review requested hours before approval.'},{status:409});
      await base44.asServiceRole.entities.TimeOffRequest.update(request_id, {
        status,
        ...(status==='approved'?{approval_sync_complete:false}:{}),
        admin_notes,
        reviewed_by: user.email,
        reviewed_date: new Date().toISOString(),
      });

      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 2000),
      );
      const creatorOfficer = (users || []).find((entry: any) => String(entry.id || '') === String(request.created_by_id || ''));
      const officerEmail = request.requested_by_email || request.created_by || creatorOfficer?.email;
      let openedShifts = 0;
      if (status === 'approved' && officerEmail) {
        const officer = (users || []).find((entry: any) => String(entry.email).toLowerCase() === String(officerEmail).toLowerCase());
        if (officer?.id && request.request_type === 'paid') {
          const hours = Number(request.hours_requested || 0);
          const existingUsage = await base44.asServiceRole.entities.PTOUsage.list('-recorded_at', 5000);
          const alreadyRecorded = (existingUsage || []).some((usage: any) => usage.status === 'active' && usage.source_type === 'time_off_request' && String(usage.source_id || '') === String(request.id));
          if (!alreadyRecorded && hours > 0) {
            await base44.asServiceRole.entities.PTOUsage.create({
              officer_email: String(officerEmail).toLowerCase(),
              usage_date: request.start_date,
              hours,
              source_type: 'time_off_request',
              source_id: request.id,
              reason: request.reason || 'Approved PTO',
              recorded_by: user.email,
              recorded_at: new Date().toISOString(),
              status: 'active',
            });
            await base44.asServiceRole.entities.User.update(officer.id, {
              pto_balance_hours: Math.max(0, Number(officer.pto_balance_hours || 0) - hours),
              pto_year_to_date_used: Number(officer.pto_year_to_date_used || 0) + hours,
            });
          }
        }
        const schedules = await base44.asServiceRole.entities.Schedule.list('-shift_date', 5000);
        const affected = (schedules || []).filter((shift: any) =>
          String(shift.officer_email || '').toLowerCase() === String(officerEmail).toLowerCase() &&
          shiftOverlapsLeave(shift,request) &&
          !shift.archived && !shift.is_open
        );
        for (const shift of affected) {
          await base44.asServiceRole.entities.Schedule.update(shift.id, { officer_email: 'OPEN', is_open: true });
          openedShifts += 1;
        }
      }
      if (officerEmail && !(await base44.asServiceRole.entities.Notification.filter({event_key:'pto-decision:'+request.id+':'+status},'-created_date',1)).length) {
        await base44.asServiceRole.entities.Notification.create({
          event_key:'pto-decision:'+request.id+':'+status,
          recipient_email: String(officerEmail).toLowerCase(),
          type: 'schedule_changed',
          title: `Time Off Request ${status === 'approved' ? 'Approved' : 'Denied'}`,
          message: status === 'approved'
            ? `Your time off request for ${request.start_date} through ${request.end_date} was approved.${openedShifts ? ` ${openedShifts} scheduled shift${openedShifts === 1 ? '' : 's'} moved to Open Shifts.` : ''}`
            : `Your time off request for ${request.start_date} through ${request.end_date} was denied.${admin_notes ? ` Admin note: ${admin_notes}` : ''}`,
          related_id: request.id,
          priority: 'normal',
          source_name: 'Admin Scheduling',
        });
      }
      if (status === 'approved') {
        const admins = (users || []).filter(entry => entry.role === 'admin' || normalizeRoles(entry).has('full_access'));
        for (const admin of admins) if (admin.email && !(await base44.asServiceRole.entities.Notification.filter({event_key:'pto-admin:'+request.id+':'+admin.id},'-created_date',1)).length) await base44.asServiceRole.entities.Notification.create({
          event_key:'pto-admin:'+request.id+':'+admin.id,
          recipient_email:String(admin.email).toLowerCase(),type:'schedule_changed',
          title:'Approved leave — scheduling coverage',
          message:`${[(users || []).find(entry => String(entry.email || '').toLowerCase() === String(officerEmail || '').toLowerCase())?.rank,(users || []).find(entry => String(entry.email || '').toLowerCase() === String(officerEmail || '').toLowerCase())?.last_name].filter(Boolean).join(' ') || 'Officer ' + String(request.requested_by_name || 'unavailable').split(/\s+/).pop()} is approved off ${request.start_date} through ${request.end_date}. ${openedShifts} shift(s) moved to Open Shifts. Review open shifts in Scheduling.`,
          related_id:request.id,priority:openedShifts ? 'high' : 'normal',source_name:'Admin Scheduling',
        }).catch(error => console.warn('Leave scheduling notification failed',error?.message));
      }
      const coverage = status==='approved' ? await reconcileAbsences(base44.asServiceRole.entities) : null;
      if(status==='approved')await base44.asServiceRole.entities.TimeOffRequest.update(request.id,{approval_sync_complete:true});
      return Response.json({ success: true, coverage, opened_shifts: openedShifts, start_date:request.start_date, end_date:request.end_date });
    }

    if (action === 'cancel_approved') {
      const { request_id, admin_notes = '' } = body;
      if (!request_id) return Response.json({ error: 'PTO request is required' }, { status: 400 });
      const all = await readRowsWithRetry(
        'time off requests',
        () => base44.asServiceRole.entities.TimeOffRequest.list('-created_date', 5000),
      );
      const request = (all || []).find((entry: any) => entry.id === request_id);
      if (!request) return Response.json({ error: 'PTO request not found' }, { status: 404 });
      if (request.status !== 'approved') return Response.json({ error: 'Only approved PTO requests can be removed' }, { status: 400 });
      if (String(request.admin_notes || '').startsWith('Manual ')) return Response.json({ error: 'Manual balance entries must be corrected from Manual PTO' }, { status: 400 });

      const hours = Number(request.hours_requested || 0);
      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 2000),
      );
      const creatorOfficer = (users || []).find((entry: any) => String(entry.id || '') === String(request.created_by_id || ''));
      const officerEmail = request.requested_by_email || request.created_by || creatorOfficer?.email;
      if (request.request_type === 'paid' && officerEmail && hours > 0) {
        const officer = (users || []).find((entry: any) => String(entry.email || '').toLowerCase() === String(officerEmail).toLowerCase());
        if (!officer?.id) return Response.json({ error: 'Officer account not found; hours were not changed' }, { status: 404 });
        const usages = await base44.asServiceRole.entities.PTOUsage.list('-recorded_at', 5000);
        for (const usage of (usages || []).filter((row: any) => row.status === 'active' && row.source_type === 'time_off_request' && String(row.source_id || '') === String(request.id))) {
          await base44.asServiceRole.entities.PTOUsage.update(usage.id, { status: 'reversed' });
        }
        await base44.asServiceRole.entities.User.update(officer.id, {
          pto_balance_hours: Number(officer.pto_balance_hours || 0) + hours,
          pto_year_to_date_used: Math.max(0, Number(officer.pto_year_to_date_used || 0) - hours),
        });
      }

      await base44.asServiceRole.entities.TimeOffRequest.update(request_id, {
        status: 'cancelled',
        cancelled_by: user.email,
        cancelled_date: new Date().toISOString(),
        hours_restored: request.request_type === 'paid' ? hours : 0,
        admin_notes: admin_notes || `Approved PTO was cancelled by Admin. ${hours.toFixed(1)} hours were returned to the officer's PTO balance.`,
      });
      await reconcileAbsences(base44.asServiceRole.entities);
      return Response.json({ success: true, removed_from_hr: true, restored_hours: request.request_type === 'paid' ? hours : 0 });
    }

    if (action === 'record_callout') {
      const { officer_email, call_out_date, hours, use_pto = false, reason = '' } = body;
      const amount = Number(hours || 0);
      if (!officer_email || !call_out_date || !Number.isFinite(amount) || amount <= 0) {
        return Response.json({ error: 'Officer, call-out date, and positive hours are required' }, { status: 400 });
      }
      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 2000),
      );
      const officer = (users || []).find((entry: any) => String(entry.email || '').toLowerCase() === String(officer_email).toLowerCase());
      if (!officer?.id) return Response.json({ error: 'Officer not found' }, { status: 404 });
      const callout = await base44.asServiceRole.entities.CallOut.create({
        officer_email: String(officer.email || officer_email).toLowerCase(),
        officer_name: [officer.first_name, officer.last_name].filter(Boolean).join(' ') || officer_email,
        call_out_type: 'called_out',
        call_out_date,
        reason: reason || (use_pto ? 'Call-out covered with PTO' : 'Call-out - unpaid'),
        supervisor_email: user.email,
        supervisor_name: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email,
        affects_pto: true,
        admin_notified: true,
      });
      if (use_pto) {
        if (Number(officer.pto_balance_hours || 0) < amount) return Response.json({ error: `Officer only has ${Number(officer.pto_balance_hours || 0).toFixed(1)} PTO hours available` }, { status: 400 });
        await base44.asServiceRole.entities.PTOUsage.create({
          officer_email: String(officer.email || officer_email).toLowerCase(),
          usage_date: call_out_date,
          hours: amount,
          source_type: 'call_out',
          source_id: callout.id,
          reason: reason || 'Call-out covered with PTO',
          recorded_by: user.email,
          recorded_at: new Date().toISOString(),
          status: 'active',
        });
        await base44.asServiceRole.entities.User.update(officer.id, {
          pto_balance_hours: Math.max(0, Number(officer.pto_balance_hours || 0) - amount),
          pto_year_to_date_used: Number(officer.pto_year_to_date_used || 0) + amount,
        });
      }
      await base44.asServiceRole.entities.Notification.create({
        recipient_email: String(officer.email || officer_email).toLowerCase(),
        type: 'schedule_changed',
        title: use_pto ? 'Call-Out Recorded with PTO' : 'Call-Out Recorded',
        message: use_pto ? `${amount.toFixed(1)} PTO hours were applied to your ${call_out_date} call-out.` : `Your ${call_out_date} call-out was recorded as unpaid; no PTO hours were used.`,
        priority: 'normal',
        source_name: 'Admin Scheduling',
      });
      return Response.json({ success: true, callout_id: callout.id, pto_used: use_pto ? amount : 0 });
    }

    if (action === 'bonus') {
      const { officer_email, hours, reason = '' } = body;
      if (!officer_email || !hours || Number(hours) <= 0) {
        return Response.json({ error: 'Officer and positive bonus hours are required' }, { status: 400 });
      }
      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 2000),
      );
      const officer = (users || []).find((entry: any) => String(entry.email || '').toLowerCase() === String(officer_email).toLowerCase());
      if (!officer?.id) return Response.json({ error: 'Officer not found' }, { status: 404 });
      const amount = Number(hours);
      const now = new Date();
      const record = await base44.asServiceRole.entities.PTOAdjustment.create({
        officer_email: String(officer.email || officer_email).toLowerCase(),
        officer_id: String(officer.id),
        hours: amount,
        adjustment_type: 'bonus',
        reason: reason || 'PTO bonus awarded by HR',
        granted_by: user.email,
        granted_at: now.toISOString(),
        year: now.getFullYear(),
        active: true,
        source_key: `bonus:${officer.id}:${crypto.randomUUID()}`,
      });
      const newBalance = Number(officer.pto_balance_hours || 0) + amount;
      await base44.asServiceRole.entities.User.update(officer.id, { pto_balance_hours: newBalance });
      await base44.asServiceRole.entities.Notification.create({
        recipient_email: String(officer.email || officer_email).toLowerCase(),
        type: 'schedule_changed',
        title: 'Bonus PTO Added',
        message: `${amount.toFixed(1)} bonus PTO hours were added to your available PTO balance by HR.${reason ? ` Reason: ${reason}` : ''}`,
        priority: 'normal',
        source_name: 'Human Resources',
      });
      return Response.json({ success: true, adjustment: record, hours_added: amount, balance: newBalance });
    }

    if (action === 'manual') {
      const { officer_email, hours, reason = '', start_date = '', end_date = '', remove_shifts = false } = body;
      if (!officer_email || !hours || Number(hours) <= 0) {
        return Response.json({ error: 'Officer and positive PTO hours are required' }, { status: 400 });
      }
      if (remove_shifts && user.role !== 'admin' && !roles.has('full_access')) return Response.json({error:'Only scheduling administrators can remove shifts for days off'},{status:403});
      if (remove_shifts && (!start_date || !end_date)) {
        return Response.json({ error: 'Start and end dates are required when removing scheduled shifts' }, { status: 400 });
      }
      const users = await readRowsWithRetry(
        'users',
        () => base44.asServiceRole.entities.User.list(undefined, 2000),
      );
      const officer = (users || []).find((entry: any) => String(entry.email).toLowerCase() === String(officer_email).toLowerCase());
      if (!officer?.id) return Response.json({ error: 'Officer not found' }, { status: 404 });
      const amount = Number(hours);
      const now = new Date();
      const record = await base44.asServiceRole.entities.PTOAdjustment.create({
        officer_email: String(officer.email || officer_email).toLowerCase(),
        officer_id: String(officer.id),
        hours: amount,
        adjustment_type: 'manual_correction',
        reason: reason || 'PTO balance adjustment by HR',
        granted_by: user.email,
        granted_at: now.toISOString(),
        year: now.getFullYear(),
        active: true,
        source_key: `manual:${officer.id}:${crypto.randomUUID()}`,
      });
      const newBalance = Number(officer.pto_balance_hours || 0) + amount;
      await base44.asServiceRole.entities.User.update(officer.id, { pto_balance_hours: newBalance });

      let openedShifts = 0;
      if (remove_shifts && start_date && end_date) {
        const schedules = await base44.asServiceRole.entities.Schedule.list('-shift_date', 5000);
        const affected = (schedules || []).filter((shift: any) =>
          String(shift.officer_email || '').toLowerCase() === String(officer.email || officer_email).toLowerCase() &&
          shift.shift_date >= start_date && shift.shift_date <= end_date &&
          !shift.archived && !shift.is_open
        );
        for (const shift of affected) {
          await base44.asServiceRole.entities.Schedule.update(shift.id, { officer_email: 'OPEN', is_open: true });
          openedShifts += 1;
        }
      }

      await base44.asServiceRole.entities.Notification.create({
        recipient_email: String(officer.email || officer_email).toLowerCase(),
        type: 'schedule_changed',
        title: 'PTO Hours Added',
        message: `${amount.toFixed(1)} PTO hours were added to your balance by HR.${openedShifts ? ` ${openedShifts} scheduled shift${openedShifts === 1 ? '' : 's'} moved to Open Shifts.` : ''}`,
        priority: 'normal',
        source_name: 'Human Resources',
      });
      return Response.json({ success: true, adjustment: record, hours_added: amount, balance: newBalance, opened_shifts: openedShifts });
    }

    return Response.json({ error: 'Unsupported PTO action' }, { status: 400 });
  } catch (error) {
    console.error('getPTORequests failed', error);
    return Response.json({ error: error?.message || 'Unable to process PTO request' }, { status: 500 });
  }
});