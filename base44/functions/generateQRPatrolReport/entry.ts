const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import {findQRPerson,qrPersonnelLabel} from '../../shared/qrPersonnelDisplay.ts';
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
/**
 * generateQRPatrolReport
 * Runs as a scheduled automation (or can be called manually).
 * Scans all QRScanEvents from the past 48 hours, groups by shift_id+officer,
 * and upserts a QRPatrolReport for each unique shift session.
 * Also supports being called with a specific { shift_id, officer_email } payload
 * for on-demand report generation (e.g. on clock-out).
 */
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

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    let body = {};
    try {
      body = await req.json();
    } catch (_) {}

    const { shift_id: specificShiftId, officer_email: specificOfficer } = body;
    const roles = new Set((user.additional_roles || []).map((role: string) => String(role).toLowerCase()));
    const elevated = user.role === 'admin' || roles.has('support_staff') || roles.has('full_access');
    if (!specificShiftId || !specificOfficer) {
      if (!elevated) return Response.json({ error: 'Forbidden' }, { status: 403 });
    } else if (!elevated && String(specificOfficer).toLowerCase() !== String(user.email || '').toLowerCase()) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Determine date range to process
    const now = new Date();
    const yesterday = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const fromDate = yesterday.toISOString().slice(0, 10);

    // Fetch scan events — either for a specific shift or for the past 48 hours
    let scanEvents;
    if (specificShiftId && specificOfficer) {
      scanEvents = await base44.asServiceRole.entities.QRScanEvent.filter({
        shift_id: specificShiftId,
        officer_email: specificOfficer,
      });
    } else {
      // Get all scan events from the past 2 days
      const all = await base44.asServiceRole.entities.QRScanEvent.filter(
        {},
        '-scanned_at',
        1000
      );
      scanEvents = all.filter(s => s.scanned_date >= fromDate);
    }

    if (!scanEvents || scanEvents.length === 0) {
      return Response.json({ success: true, message: 'No scan events to process', reports_created: 0 });
    }

    // Group scans by shift_id (or officer+date if no shift_id)
    const personnel=await base44.asServiceRole.entities.User.list(undefined,1000);
    const groups = {};
    for (const scan of scanEvents) {
      const key = scan.shift_id
        ? `shift_${scan.shift_id}`
        : `officer_${scan.officer_email}_${scan.scanned_date}`;

      if (!groups[key]) {
        groups[key] = {
          shift_id: scan.shift_id || '',
          officer_email: scan.officer_email,
          officer_name: qrPersonnelLabel(findQRPerson(personnel,scan.officer_email)),
          property_site: scan.property_site || 'Unknown',
          report_date: scan.scanned_date,
          scans: [],
        };
      }
      groups[key].scans.push(scan);
    }

    // Fetch all required checkpoints once
    const allCheckpoints = await base44.asServiceRole.entities.QRCheckpoint.filter({
      is_active: true,
      is_required: true,
    });

    // Fetch existing reports for deduplication (upsert)
    const existingReports = await base44.asServiceRole.entities.QRPatrolReport.filter(
      {},
      '-generated_at',
      200
    );
    const existingByKey = {};
    for (const r of existingReports.filter(r => !r.schedule_id)) {
      const k = r.shift_id ? `shift_${r.shift_id}` : `officer_${r.officer_email}_${r.report_date}`;
      existingByKey[k] = r;
    }

    let reportsCreated = 0;
    let reportsUpdated = 0;
    const results = [];

    for (const [key, group] of Object.entries(groups)) {
      const siteCheckpoints = allCheckpoints.filter(cp => cp.property_site === group.property_site);
      const successScans = group.scans.filter(s => s.scan_status === 'success');
      const duplicateScans = group.scans.filter(s => s.scan_status === 'duplicate');

      const scannedIds = new Set(successScans.map(s => s.checkpoint_id));
      const missedCheckpoints = siteCheckpoints.filter(cp => !scannedIds.has(cp.id));
      const missedNames = missedCheckpoints.map(cp => cp.checkpoint_name);

      // Determine shift start/end from scan timestamps
      const scanTimes = group.scans.map(s => new Date(s.scanned_at).getTime()).filter(t => !isNaN(t));
      const shiftStartFromScans = scanTimes.length > 0 ? new Date(Math.min(...scanTimes)).toISOString() : '';
      const shiftEndFromScans = scanTimes.length > 0 ? new Date(Math.max(...scanTimes)).toISOString() : '';

      // Try to get actual shift times from TimeEntry
      let shiftStart = shiftStartFromScans;
      let shiftEnd = shiftEndFromScans;
      if (group.shift_id) {
        try {
          const entries = await base44.asServiceRole.entities.TimeEntry.filter({ id: group.shift_id });
          const entry = entries[0];
          if (entry) {
            shiftStart = entry.clock_in || shiftStart;
            shiftEnd = entry.clock_out || shiftEnd;
          }
        } catch (_) {}
      }

      const reportData = {
        shift_id: group.shift_id,
        officer_email: group.officer_email,
        officer_name: group.officer_name,
        property_site: group.property_site,
        report_date: group.report_date,
        shift_start: shiftStart,
        shift_end: shiftEnd,
        total_required_checkpoints: siteCheckpoints.length,
        total_scanned: group.scans.length,
        total_successful_scans: successScans.length,
        total_duplicates: duplicateScans.length,
        total_missed_required: missedCheckpoints.length,
        scan_event_ids: JSON.stringify(group.scans.map(s => s.id)),
        missed_checkpoint_names: JSON.stringify(missedNames),
        report_status: 'complete',
        generated_at: new Date().toISOString(),
      };

      const existing = existingByKey[key];
      if (existing) {
        await base44.asServiceRole.entities.QRPatrolReport.update(existing.id, reportData);
        reportsUpdated++;
      } else {
        await base44.asServiceRole.entities.QRPatrolReport.create(reportData);
        reportsCreated++;
      }

      results.push({ key, officer: group.officer_name, site: group.property_site, missed: missedNames.length });

      // Send alerts for missed checkpoints (only on creation, not updates)
      if (!existing && missedCheckpoints.length > 0) {
        try {
          const locations = await base44.asServiceRole.entities.Location.filter({ site_name: group.property_site });
          const location = locations[0];
          const supervisorEmails = location?.assigned_supervisors || [];
          const rules = await base44.asServiceRole.entities.PropertyCheckpointRules.filter({ property_site: group.property_site });
          const ruleRecipients = rules[0]?.alert_recipients || [];
          const alertEnabled = rules[0]?.alert_on_missed !== false;

          if (alertEnabled) {
            const allRecipients = [...new Set([...supervisorEmails, ...ruleRecipients])];
            const title = `QR Patrol Report — Missed Checkpoints @ ${group.property_site}`;
            const message = [
              `Officer ${group.officer_name} missed required checkpoints at ${group.property_site}.`,
              `Missed: ${missedNames.join(', ')}`,
              `Date: ${group.report_date}`,
              `Scans: ${group.scans.length}`,
              `Successful: ${successScans.length}`,
              `Missed count: ${missedCheckpoints.length}`,
            ].join('\n');
            for (const email of allRecipients) {
              await base44.asServiceRole.entities.Notification.create({
                recipient_email: email,
                type: 'qr_patrol_report',
                title,
                message,
                is_read: false,
                related_id: existing?.id || group.shift_id || key,
                priority: 'high',
              });
            }
          }
        } catch (_) {}
      }
    }

    return Response.json({
      success: true,
      reports_created: reportsCreated,
      reports_updated: reportsUpdated,
      total_processed: Object.keys(groups).length,
      results,
      delivery: 'in_app_only',
      integration_credits_used: 0,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});