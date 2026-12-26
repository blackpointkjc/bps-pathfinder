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

const lower = (value: unknown) => String(value || '').trim().toLowerCase();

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

    const caller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!caller) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = new Set((caller.additional_roles || []).map((role: unknown) => lower(role)));
    if (caller.role !== 'admin' && !roles.has('full_access')) {
      return Response.json({ error: 'Administrator access is required' }, { status: 403 });
    }

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const userId = String(body.user_id || '').trim();
    const reason = String(body.reason || '').trim();
    const allExceptCaller = body.all_except_caller === true;
    if (!reason) return Response.json({ error: 'A force sign-out reason is required' }, { status: 400 });

    if (allExceptCaller) {
      const [users, activeOfficers, units] = await Promise.all([
        base44.asServiceRole.entities.User.list(undefined, 2000),
        base44.asServiceRole.entities.ActiveOfficer.list(undefined, 1000).catch(() => []),
        base44.asServiceRole.entities.Unit.list(undefined, 1000).catch(() => []),
      ]);
      const now = new Date();
      const issuedAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
      const actorName = [caller.rank, caller.last_name].filter(Boolean).join(' ') || caller.full_name || caller.email;
      const activeUserIds = new Set((units || [])
        .filter((unit: any) => lower(unit.status) !== 'out of service')
        .map((unit: any) => String(unit.user_id || ''))
        .filter(Boolean));
      const activeEmails = new Set([
        ...(activeOfficers || []).filter((entry: any) => entry.session_active !== false).map((entry: any) => lower(entry.officer_email)),
        ...(units || []).filter((unit: any) => lower(unit.status) !== 'out of service').map((unit: any) => lower(unit.user_email)),
      ].filter(Boolean));
      const targets = (users || []).filter((target: any) =>
        target?.id !== caller.id
        && target?.email
        && (activeUserIds.has(String(target.id)) || activeEmails.has(lower(target.email)))
      );

      let retiredLiveSessions = 0;
      let retiredUnits = 0;
      for (const target of targets) {
        const earlier = await base44.asServiceRole.entities.UserSessionControl.filter({
          user_id: target.id,
          action: 'force_sign_out',
          active: true,
        }, '-issued_at', 25).catch(() => []);
        await Promise.all((earlier || []).map((record: any) =>
          base44.asServiceRole.entities.UserSessionControl.update(record.id, { active: false }).catch(() => null)
        ));

        await base44.asServiceRole.entities.UserSessionControl.create({
          user_id: target.id,
          user_email: lower(target.email),
          action: 'force_sign_out',
          reason,
          issued_by_id: caller.id,
          issued_by_email: lower(caller.email),
          issued_by_name: actorName,
          issued_at: issuedAt,
          expires_at: expiresAt,
          active: true,
        });

        await base44.asServiceRole.entities.User.update(target.id, {
          status: 'Out of Service',
          status_since: issuedAt,
          last_updated: issuedAt,
          current_call_id: null,
          current_call_info: null,
        }).catch(() => null);

        const targetSessions = (activeOfficers || []).filter((entry: any) => lower(entry.officer_email) === lower(target.email));
        retiredLiveSessions += targetSessions.length;
        await Promise.all(targetSessions.map((session: any) =>
          base44.asServiceRole.entities.ActiveOfficer.update(session.id, {
            session_active: false,
            status: 'Out of Service',
            last_update: issuedAt,
            gps_updated_at: null,
            latitude: null,
            longitude: null,
            heading: null,
            speed: 0,
            accuracy: null,
            current_call_id: '',
            current_call_info: '',
          }).catch(() => null)
        ));

        const targetUnits = (units || []).filter((unit: any) =>
          unit.user_id === target.id || lower(unit.user_email) === lower(target.email)
        );
        retiredUnits += targetUnits.length;
        await Promise.all(targetUnits.map((unit: any) =>
          base44.asServiceRole.entities.Unit.update(unit.id, {
            status: 'Out of Service',
            assigned_call_ids: [],
            last_updated: issuedAt,
            last_update_at: issuedAt,
          }).catch(() => null)
        ));
      }

      await base44.asServiceRole.entities.AuditLog.create({
        entity_type: 'UserSessionControl',
        entity_id: caller.id,
        action: 'status_change',
        actor_id: caller.id,
        actor_name: actorName,
        before_value: JSON.stringify({ active_units: targets.length }),
        after_value: JSON.stringify({ force_signed_out: targets.length, excluded_caller: caller.id }),
        field_changed: 'authenticated_session',
        timestamp: issuedAt,
        description: `Forced sign-out issued for all active units except the initiating administrator. Reason: ${reason}`,
      }).catch(() => null);

      return Response.json({
        success: true,
        all_except_caller: true,
        signed_out_users: targets.length,
        retired_live_sessions: retiredLiveSessions,
        retired_units: retiredUnits,
        expires_at: expiresAt,
      });
    }

    if (!userId) return Response.json({ error: 'Target user is required' }, { status: 400 });
    if (userId === caller.id) return Response.json({ error: 'You cannot force sign out your own administrative session' }, { status: 400 });

    const users = await base44.asServiceRole.entities.User.list(undefined, 2000);
    const target = (users || []).find((entry: any) => entry.id === userId);
    if (!target?.email) return Response.json({ error: 'Target user was not found' }, { status: 404 });

    const now = new Date();
    const issuedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    const actorName = [caller.rank, caller.last_name].filter(Boolean).join(' ') || caller.full_name || caller.email;

    const earlier = await base44.asServiceRole.entities.UserSessionControl.filter({
      user_id: userId,
      action: 'force_sign_out',
      active: true,
    }, '-issued_at', 100).catch(() => []);
    for (const record of earlier || []) {
      await base44.asServiceRole.entities.UserSessionControl.update(record.id, { active: false }).catch(() => null);
    }

    const sessionControl = await base44.asServiceRole.entities.UserSessionControl.create({
      user_id: userId,
      user_email: lower(target.email),
      action: 'force_sign_out',
      reason,
      issued_by_id: caller.id,
      issued_by_email: lower(caller.email),
      issued_by_name: actorName,
      issued_at: issuedAt,
      expires_at: expiresAt,
      active: true,
    });

    await base44.asServiceRole.entities.User.update(userId, {
      status: 'Out of Service',
      status_since: issuedAt,
      last_updated: issuedAt,
      current_call_id: null,
      current_call_info: null,
    });

    const activeOfficers = await base44.asServiceRole.entities.ActiveOfficer.list(undefined, 1000).catch(() => []);
    const targetSessions = (activeOfficers || []).filter((entry: any) => lower(entry.officer_email) === lower(target.email));
    for (const session of targetSessions) {
      await base44.asServiceRole.entities.ActiveOfficer.update(session.id, {
        session_active: false,
        status: 'Out of Service',
        last_update: issuedAt,
        gps_updated_at: null,
        latitude: null,
        longitude: null,
        heading: null,
        speed: 0,
        accuracy: null,
        current_call_id: '',
        current_call_info: '',
      }).catch(() => null);
    }

    const units = await base44.asServiceRole.entities.Unit.list(undefined, 1000).catch(() => []);
    const targetUnits = (units || []).filter((unit: any) =>
      unit.user_id === userId || lower(unit.user_email) === lower(target.email)
    );
    for (const unit of targetUnits) {
      await base44.asServiceRole.entities.Unit.update(unit.id, {
        status: 'Out of Service',
        assigned_call_ids: [],
        last_updated: issuedAt,
        last_update_at: issuedAt,
      }).catch(() => null);
    }

    await base44.asServiceRole.entities.AuditLog.create({
      entity_type: 'User',
      entity_id: userId,
      action: 'status_change',
      actor_id: caller.id,
      actor_name: actorName,
      before_value: JSON.stringify({ status: target.status || '', session_active: true }),
      after_value: JSON.stringify({ status: 'Out of Service', session_active: false, action: 'force_sign_out' }),
      field_changed: 'authenticated_session',
      timestamp: issuedAt,
      description: `Forced sign-out issued for ${target.email}. Reason: ${reason}`,
    }).catch(() => null);

    return Response.json({
      success: true,
      session_control_id: sessionControl.id,
      user_id: userId,
      user_email: target.email,
      expires_at: expiresAt,
      retired_live_sessions: targetSessions.length,
    });
  } catch (error:any) {
    console.error('forceUserSignOut failed', error);
    return Response.json({ error: error?.message || 'Unable to force sign out the selected user' }, { status: 500 });
  }
});
