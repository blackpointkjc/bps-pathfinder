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
const __limitFullAccess = (user:any) => user && String(user.id)!=='6ae7d733d4b1a647cd3e6f38' ? {...user,additional_roles:(user.additional_roles||[]).filter((role:any)=>String(role).toLowerCase()!=='full_access')} : user;

const text = (value: unknown) => String(value || '').trim();
const int = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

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
    if (String(user.role || '').toLowerCase() !== 'admin') {
      return Response.json({ error: 'Administrator access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const audit = body.audit || {};
    const findings = Array.isArray(audit.findings) ? audit.findings : [];
    const summary = audit.summary || {};
    const scannedAt = text(audit.scanned_at) || new Date().toISOString();
    const parsedScan = new Date(scannedAt);
    const hourKey = Number.isNaN(parsedScan.getTime())
      ? new Date().toISOString().slice(0, 13)
      : parsedScan.toISOString().slice(0, 13);
    const auditJson = JSON.stringify({
      ...audit,
      findings: findings.slice(0, 250),
      scanned_at: scannedAt,
    }).slice(0, 250000);
    const rowData = {
      hour_key: hourKey,
      status: findings.length ? 'issues_found' : 'healthy',
      issues_found: findings.length,
      outages: int(summary.outages ?? findings.filter((item: any) => item.severity === 'outage').length),
      degraded: int(summary.degraded ?? findings.filter((item: any) => item.severity === 'degraded').length),
      maintenance: int(summary.maintenance ?? findings.filter((item: any) => item.severity === 'maintenance').length),
      areas_checked: int(summary.areas_checked),
      scanned_at: scannedAt,
      duration_ms: Number(audit.duration_ms || 0),
      audit_json: auditJson,
      triggered_by: user.email || user.id,
    };

    const existingRuns = await base44.asServiceRole.entities.SystemScanRun.filter({ hour_key: hourKey }, '-scanned_at', 5);
    const scanRun = existingRuns?.length
      ? await base44.asServiceRole.entities.SystemScanRun.update(existingRuns[0].id, rowData)
      : await base44.asServiceRole.entities.SystemScanRun.create(rowData);

    // Keep a durable issue lifecycle instead of showing findings only in the
    // latest scan JSON. When a later scan no longer finds an issue, close the
    // active row but preserve it under Resolved for audit and troubleshooting.
    const priorScanIssues = await base44.asServiceRole.entities.SystemOutage.filter(
      { source: 'full_app_scan' },
      '-last_seen_at',
      1000,
    ).catch(() => []);
    const activeByKey = new Map<string, any>();
    for (const issue of priorScanIssues || []) {
      if (!issue.issue_key || issue.resolved_at || activeByKey.has(String(issue.issue_key))) continue;
      activeByKey.set(String(issue.issue_key), issue);
    }
    const currentIssueKeys = new Set<string>();
    const updatedIssueIds = new Set<string>();
    let issueRowsCreated = 0;
    let issueRowsResolved = 0;
    const newlyDetectedIssues: any[] = [];
    for (const finding of findings) {
      const issueKey = 'scan:' + (text(finding.key) || text(finding.area));
      // Titles and severity may change as diagnostics improve; identities must not.
      const legacyKey = issueKey + ':' + text(finding.title);
      currentIssueKeys.add(issueKey);
      const existing = activeByKey.get(issueKey) || activeByKey.get(legacyKey) || [...activeByKey.entries()].find(([key])=>key.startsWith(issueKey+':'))?.[1];
      const issueData = {
        issue_key: issueKey,
        source: 'full_app_scan',
        component: text(finding.area) || 'System Scan',
        severity: ['outage', 'degraded', 'maintenance'].includes(text(finding.severity)) ? text(finding.severity) : 'degraded',
        title: text(finding.title) || 'System scan issue',
        description: text(finding.description),
        reported_by: 'Pathfinder System Monitor',
        last_seen_at: scannedAt,
        occurrence_count: Math.max(1, Number(existing?.occurrence_count || 0) + 1),
      };
      if (existing) {
        updatedIssueIds.add(String(existing.id));
        await base44.asServiceRole.entities.SystemOutage.update(existing.id, issueData);
      } else {
        const createdIssue = await base44.asServiceRole.entities.SystemOutage.create(issueData);
        issueRowsCreated += 1;
        newlyDetectedIssues.push({ ...issueData, id: createdIssue?.id });
      }
    }
    for (const [issueKey, issue] of activeByKey.entries()) {
      if (currentIssueKeys.has(issueKey)) continue;
      if (updatedIssueIds.has(String(issue.id))) continue;
      if ((audit.incomplete_areas || []).includes(issue.component)) continue;
      if (audit.scan_incomplete || findings.some((finding:any) => String(finding.key || '').startsWith('service:') || finding.key === 'auto-dispatch:evaluation-read')) continue;
      await base44.asServiceRole.entities.SystemOutage.update(issue.id, {
        resolved_at: scannedAt,
        resolved_by: 'Pathfinder System Monitor',
        last_seen_at: issue.last_seen_at || issue.updated_date || issue.created_date || scannedAt,
      });
      issueRowsResolved += 1;
    }

    // Notify administrators once when a new issue becomes active. Continuing
    // hourly occurrences update the same durable SystemOutage row and do not
    // create repeated banners. A resolved issue remains visible in history.
    let notificationsCreated = 0;
    if (newlyDetectedIssues.length) {
      const users = await base44.asServiceRole.entities.User.list('-updated_date', 1000).catch(() => []);
      const administrators = (users || []).filter((candidate: any) =>
        candidate?.email && (String(candidate.role || '').toLowerCase() === 'admin'
          || (candidate.additional_roles || []).map((role: any) => String(role).toLowerCase()).includes('full_access'))
      );
      for (const issue of newlyDetectedIssues) {
        for (const administrator of administrators) {
          const notification = await base44.asServiceRole.entities.Notification.create({
            recipient_email: String(administrator.email).trim().toLowerCase(),
            type: 'system_issue',
            title: `System issue · ${issue.title}`,
            message: issue.description || `${issue.component} requires administrator review.`,
            is_read: false,
            related_id: issue.id || scanRun.id,
            priority: issue.severity === 'outage' ? 'critical' : issue.severity === 'degraded' ? 'high' : 'normal',
            requires_acknowledgment: false,
            source_name: 'Pathfinder System Monitor',
          }).catch(() => null);
          if (notification?.id) notificationsCreated += 1;
        }
      }
    }

    await base44.asServiceRole.entities.AuditLog.create({
      entity_type: 'SystemScanRun',
      entity_id: scanRun.id,
      action: existingRuns?.length ? 'update' : 'create',
      actor_id: user.id,
      actor_name: user.full_name || user.email || 'Administrator',
      field_changed: 'hourly_full_app_scan',
      timestamp: new Date().toISOString(),
      after_value: JSON.stringify({ hour_key: hourKey, issues_found: findings.length, notifications_created: notificationsCreated }),
      description: 'Hourly full-application scan stored; administrators were notified once for each newly detected active issue.',
    }).catch(() => null);

    return Response.json({
      success: true,
      scan_run: scanRun,
      notifications_created: notificationsCreated,
      issue_rows_created: issueRowsCreated,
      issue_rows_resolved: issueRowsResolved,
    });
  } catch (error: any) {
    console.error('publishSystemScan failed', error);
    return Response.json({ error: error?.message || 'Unable to publish system scan' }, { status: 500 });
  }
});