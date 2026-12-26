import {isDispatchDuty,dispatchDutyConflict} from "../../shared/dispatchDuty.ts";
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

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(()=>null);
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !['dispatch','dispatcher'].includes(__portalCaller.role) && __portalCaller.dispatch_role!==true && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    const allowed = ['dispatch','dispatcher'].includes(user.role) || roles.has('dispatch') || roles.has('dispatcher') || user.role === 'admin' || roles.has('full_access') || roles.has('supervisor') || (user.is_supervisor === true || ['corporal','first sergeant','sergeant','sgt','lieutenant','lt','lt colonel','lt col','lieutenant colonel','captain','major','colonel'].includes(String(user.rank || '').toLowerCase().replace(/[.]/g, '').trim())) || roles.has('cad_access') || user.dispatch_role===true;
    if (!allowed) return Response.json({ error: 'CAD assignment access required' }, { status: 403 });

    const { action, call_id, unit_id } = await req.json().catch(() => ({}));
    if (!call_id || !unit_id || !['assign', 'unassign'].includes(action)) {
      return Response.json({ error: 'call_id, unit_id, and valid action are required' }, { status: 400 });
    }
    const call = await base44.asServiceRole.entities.DispatchCall.get(call_id);
    if (!call) return Response.json({ error: 'Call not found' }, { status: 404 });
    const assigned = Array.isArray(call.assigned_units) ? call.assigned_units : [];

    // Resolve which officer (if any) sits behind this unit so the person
    // actually being assigned/unassigned can be notified. Units are not
    // always linked to a signed-in officer (e.g. a spare unit record), so
    // this is best-effort and never blocks the assignment itself.
    const resolveUnitOfficer = async (rawUnitId: string) => {
      // Dispatch should ultimately store the immutable User id. Support all IDs a
      // UI may legitimately send: User, Unit, or an older ActiveOfficer session.
      const directUser = await base44.asServiceRole.entities.User.get(rawUnitId).catch(() => null);
      if (directUser?.email) return directUser;

      const unitRecord = await base44.asServiceRole.entities.Unit.get(rawUnitId).catch(() => null);
      if (unitRecord?.user_id) {
        const officer = await base44.asServiceRole.entities.User.get(unitRecord.user_id).catch(() => null);
        if (officer?.email) return officer;
      }
      if (unitRecord?.user_email) {
        const matches = await base44.asServiceRole.entities.User.filter({ email: unitRecord.user_email }, '-updated_date', 1).catch(() => []);
        if (matches?.[0]?.email) return matches[0];
      }

      const liveSession = await base44.asServiceRole.entities.ActiveOfficer.get(rawUnitId).catch(() => null);
      if (liveSession?.officer_email) {
        const matches = await base44.asServiceRole.entities.User.filter({ email: liveSession.officer_email }, '-updated_date', 1).catch(() => []);
        if (matches?.[0]?.email) return matches[0];
      }
      return null;
    };

    const resolvedOfficer = await resolveUnitOfficer(String(unit_id));
    const canonicalUnitId = resolvedOfficer?.id || unit_id;

    if (action === 'assign') {
      if(isDispatchDuty(resolvedOfficer))return dispatchDutyConflict();
      if(resolvedOfficer?.dispatch_hold_new_calls===true)return Response.json({error:`Dispatch has blocked new calls for ${[resolvedOfficer.rank,resolvedOfficer.last_name].filter(Boolean).join(' ')}. Clear the hold in Dispatch Center before assigning.`,code:'OFFICER_NEW_CALLS_ON_HOLD'},{status:409});
      if (!assigned.map((id: any) => String(id)).includes(String(canonicalUnitId))) {
        const assignedOfficer = resolvedOfficer;
        if (assignedOfficer?.email) {
          const sessions = await base44.asServiceRole.entities.ActiveOfficer.filter(
            { officer_email: String(assignedOfficer.email).trim().toLowerCase() },
            '-last_update',
            5,
          ).catch(() => []);
          const newestSession = (sessions || []).sort((a: any, b: any) =>
            new Date(b.last_update || b.updated_date || b.created_date || 0).getTime()
            - new Date(a.last_update || a.updated_date || a.created_date || 0).getTime()
          )[0];
          const sessionAt = new Date(newestSession?.last_update || newestSession?.updated_date || newestSession?.created_date || 0).getTime();
          const heartbeatFresh = newestSession?.session_active !== false
            && Number.isFinite(sessionAt)
            && sessionAt >= Date.now() - 15 * 60 * 1000;
          if (!heartbeatFresh) {
            return Response.json({
              error: 'This unit is still shown on the CAD roster, but its Pathfinder connection is stale. Wait for the device heartbeat to recover or contact the officer before assigning through Pathfinder.',
              code: 'UNIT_CONNECTION_STALE',
              officer_email: assignedOfficer.email,
            }, { status: 409 });
          }
        }

        const activeAssignments = await base44.asServiceRole.entities.CallAssignment.filter({ call_id });
        await base44.asServiceRole.entities.CallAssignment.create({
          call_id,
          unit_id: canonicalUnitId,
          role: (activeAssignments || []).some((a: any) => a.status !== 'cleared') ? 'backup' : 'primary',
          assigned_at: new Date().toISOString(),
          status: 'pending'
        });
        await base44.asServiceRole.entities.DispatchCall.update(call_id, {
          assigned_units: [...assigned.map((id: any) => String(id)).filter((id: string) => id !== String(unit_id)), String(canonicalUnitId)],
          status: call.status === 'New' ? 'Dispatched' : call.status,
          time_dispatched: call.time_dispatched || new Date().toISOString(),
        });

        const now = new Date().toISOString();
        const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
        const isBackup = (activeAssignments || []).some((a: any) => a.status !== 'cleared');
        await base44.asServiceRole.entities.CallStatusLog.create({
          call_id,
          incident_type: call.incident || '',
          location: call.location || '',
          old_status: call.status || '',
          new_status: call.status === 'New' ? 'Dispatched' : call.status,
          unit_id: canonicalUnitId,
          unit_name: assignedOfficer ? [assignedOfficer.rank||'Officer',assignedOfficer.last_name||String(assignedOfficer.full_name||'').split(/\s+/).pop()].filter(Boolean).join(' ') : 'Assigned Officer',
          notes: isBackup ? 'Additional unit assigned' : 'Primary unit assigned',
          latitude: call.latitude,
          longitude: call.longitude,
          event_key: `call:${call_id}:assignment:${canonicalUnitId}:${now}`,
          event_type: isBackup ? 'additional_unit' : 'unit_dispatched',
          announcement_text: `${isBackup ? 'Additional unit assigned' : 'Unit dispatched'}. ${call.incident || 'Call for service'}. CAD number ${cadNumber}.`,
          announcement_priority: call.priority === 'critical' ? 'critical' : call.priority === 'high' ? 'high' : 'normal',
          cad_number: String(cadNumber),
          triggering_action: 'manageCadUnitAssignment.assign',
          audio_enabled: true,
          sensitive: false,
        });

        // Tell the assigned officer. Previously nothing informed them they had
        // been put on a call -- this Notification (read by GlobalMessageBanner,
        // which also speaks it aloud the same way property-monitoring alerts
        // are announced) is how they now find out.
        if (assignedOfficer?.email) {
          const incident = call.incident || 'Call for service';
          const location = call.location || 'Address unavailable';
          const callNumber = call.agency_cad_number || call.bps_reference || call.call_id || 'reference pending';
          const priorityText = call.priority ? ` Priority ${call.priority}.` : '';
          const unitLabel = assignedOfficer.unit_number ? `Unit ${assignedOfficer.unit_number}. ` : '';
          await base44.asServiceRole.entities.Notification.create({
            recipient_email: String(assignedOfficer.email).trim().toLowerCase(),
            type: 'call_assignment',
            title: `Dispatch Assignment · ${callNumber}`,
            message: `${unitLabel}Assigned to ${callNumber}. ${incident} at ${location}.${priorityText}`,
            is_read: false,
            related_id: call_id,
            priority: call.priority === 'high' || call.priority === 'emergency' || call.priority === 'critical' ? 'critical' : 'high',
            source_name: 'Dispatch',
          }).catch((error: any) => console.error('manageCadUnitAssignment: failed to notify assigned officer', error?.message || error));
        }
      }
    } else {
      const removableIds = new Set([String(unit_id), String(canonicalUnitId)]);
      await base44.asServiceRole.entities.DispatchCall.update(call_id, {
        assigned_units: assigned.map((id: any) => String(id)).filter((id: string) => !removableIds.has(id)),
      });
      const records = await base44.asServiceRole.entities.CallAssignment.filter({ call_id });
      for (const record of (records || []).filter((item: any) => removableIds.has(String(item.unit_id)))) {
        if (record.status !== 'cleared') await base44.asServiceRole.entities.CallAssignment.update(record.id, { status: 'cleared', cleared_at: new Date().toISOString() });
      }
      const remaining=(records||[]).filter((row:any)=>!removableIds.has(String(row.unit_id))&&!['cleared','cancelled','canceled'].includes(String(row.status||'').toLowerCase()))
        .sort((a:any,b:any)=>Date.parse(a.assigned_at||'')-Date.parse(b.assigned_at||''));
      if(remaining.length&&!remaining.some((row:any)=>row.role==='primary'))await base44.asServiceRole.entities.CallAssignment.update(remaining[0].id,{role:'primary'});

      const now = new Date().toISOString();
      const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
      await base44.asServiceRole.entities.CallStatusLog.create({
        call_id,
        incident_type: call.incident || '',
        location: call.location || '',
        old_status: call.status || '',
        new_status: call.status || '',
        unit_id: canonicalUnitId,
        unit_name: resolvedOfficer ? [resolvedOfficer.rank||'Officer',resolvedOfficer.last_name||String(resolvedOfficer.full_name||'').split(/\s+/).pop()].filter(Boolean).join(' ') : 'Assigned Officer',
        notes: 'Unit removed from assignment by authorized dispatcher',
        event_key: `call:${call_id}:unassignment:${canonicalUnitId}:${now}`,
        event_type: 'unit_reassigned',
        announcement_text: `Dispatch advises: you are relieved of CAD ${cadNumber}. Return to available status unless otherwise directed.`,
        announcement_priority: call.priority === 'critical' ? 'critical' : call.priority === 'high' ? 'high' : 'normal',
        cad_number: String(cadNumber),
        triggering_action: 'manageCadUnitAssignment.unassign',
        audio_enabled: true,
        sensitive: false,
      });

      const officer = resolvedOfficer;
      if (officer?.email) {
        const incident = call.incident || 'Call for service';
        const location = call.location || 'Address unavailable';
        await base44.asServiceRole.entities.Notification.create({
          recipient_email: String(officer.email).trim().toLowerCase(),
          type: 'call_unassignment',
          title: 'Unassigned from Call',
          message: `Dispatch advises: you are relieved of CAD ${cadNumber}, ${incident} at ${location}. Return to available status unless otherwise directed.`,
          is_read: false,
          related_id: call_id,
          priority: 'normal',
          source_name: 'Dispatch',
        }).catch((error: any) => console.error('manageCadUnitAssignment: failed to notify unassigned officer', error?.message || error));
      }
    }

    return Response.json({ success: true, action });
  } catch (error:any) {
    console.error('manageCadUnitAssignment failed', error);
    return Response.json({ error: error?.message || 'Unable to update unit assignment' }, { status: 500 });
  }
});