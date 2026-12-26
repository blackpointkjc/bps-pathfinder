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

const lower = (v: unknown) => String(v || '').trim().toLowerCase();
function distanceMiles(lat1:number, lon1:number, lat2:number, lon2:number) {
  const r = 3958.8, dLat = (lat2-lat1)*Math.PI/180, dLon = (lon2-lon1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
function isSupervisor(u:any) {
  const roles = new Set((u?.additional_roles || []).map(lower));
  const rank = lower(u?.rank);
  return u?.role === 'admin' || lower(u?.role) === 'supervisor' || u?.is_supervisor === true || roles.has('supervisor') || roles.has('full_access') || ['sergeant','lieutenant','lt colonel','lieutenant colonel','captain','major','colonel'].includes(rank);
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

    const me = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess).catch(() => null);
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const callId = String(body.call_id || '');
    if (!callId) return Response.json({ error: 'call_id is required' }, { status: 400 });
    const call = await base44.asServiceRole.entities.DispatchCall.get(callId).catch(() => null);
    if (!call) return Response.json({ error: 'Call not found' }, { status: 404 });

    const users = await base44.asServiceRole.entities.User.list('-updated_date', 750);
    const active = await base44.asServiceRole.entities.ActiveOfficer.list('-last_update', 500);
    const assignments = await base44.asServiceRole.entities.CallAssignment.list('-assigned_at', 1200);
    const now = Date.now();
    const freshCutoff = now - 15 * 60 * 1000;
    const activeByEmail = new Map<string,any>();
    for (const row of active || []) {
      const email = lower(row.officer_email);
      if (!email || activeByEmail.has(email)) continue;
      activeByEmail.set(email, row);
    }

    const requesterSession = activeByEmail.get(lower(me.email));
    const originLat = Number(call.latitude ?? requesterSession?.latitude);
    const originLon = Number(call.longitude ?? requesterSession?.longitude);
    const hasOrigin = Number.isFinite(originLat) && Number.isFinite(originLon);

    const liveCalls = await base44.asServiceRole.entities.DispatchCall.list('-created_date', 300).catch(()=>[]);
    const liveCallIds = new Set((liveCalls || []).filter((c:any)=>!['cleared','cancelled','closed','resolved','completed'].includes(lower(c.status))).map((c:any)=>String(c.id)));
    const busyIds = new Set((assignments || []).filter((a:any) => String(a.call_id) !== callId && liveCallIds.has(String(a.call_id)) && !['cleared','cancelled'].includes(lower(a.status))).map((a:any)=>String(a.unit_id)));
    const already = new Set((assignments || []).filter((a:any)=>String(a.call_id)===callId && !['cleared','cancelled'].includes(lower(a.status))).map((a:any)=>String(a.unit_id)));

    const existingSupervisor = (users || []).find((u:any) => String(u.id) !== String(me.id) && already.has(String(u.id)) && isSupervisor(u));
    if (existingSupervisor) {
      const existingLast = String(existingSupervisor.last_name || existingSupervisor.full_name || '').trim().split(/\s+/).pop();
      const existingRank = String(existingSupervisor.rank || 'Supervisor').trim();
      const existingLabel = [existingRank, existingLast].filter(Boolean).join(' ') || 'Supervisor';
      return Response.json({ success:true, assigned:true, already_assigned:true, supervisor:{ id:existingSupervisor.id, name:existingLabel, unit_number:existingSupervisor.unit_number || '', distance_miles:null } });
    }

    const candidates:any[] = [];
    for (const u of users || []) {
      if (isDispatchDuty(u) || !hasOrigin || !isSupervisor(u) || String(u.id) === String(me.id) || !u.email || u.termination_date || already.has(String(u.id)) || busyIds.has(String(u.id))) continue;
      const session = activeByEmail.get(lower(u.email));
      const gpsAt = new Date(session?.gps_updated_at || 0).getTime();
      const lat = Number(session?.latitude), lon = Number(session?.longitude);
      const status = lower(session?.status || u.status);
      if (!session || session.session_active === false || gpsAt < freshCutoff || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      // A signed-in supervisor who is not committed to another active call is eligible
      // while Available or another non-OOS idle state. GPS accuracy is kept
      // as metadata but does not make the request fail outright.
      if (['out of service','out_of_service','oos','distress','emergency'].includes(status)) continue;
      candidates.push({ user:u, session, distance:distanceMiles(originLat,originLon,lat,lon) });
    }
    candidates.sort((a,b)=>a.distance-b.distance);
    const chosen = candidates[0];
    if (!chosen) {
      const cad = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
      const requesterLast = String(me.last_name || me.full_name || '').trim().split(/\s+/).pop();
      const requesterLabel = [String(me.rank || '').trim(), requesterLast].filter(Boolean).join(' ') || 'Officer';
      const eventKey = `supervisor-request-pending:${callId}`;
      const priorPending = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key:eventKey }, '-created_date', 1).catch(()=>[]);
      if (!priorPending?.length) {
        await base44.asServiceRole.entities.CallNote.create({
          call_id:callId,
          author_id:me.id,
          author_name:requesterLabel,
          note:'[SUPERVISOR REQUEST] Supervisor requested — awaiting an eligible signed-in supervisor with current location.',
          note_type:'update'
        }).catch(()=>null);
        await base44.asServiceRole.entities.CallStatusLog.create({
          call_id:callId,
          incident_type:call.incident || '',
          location:call.location || '',
          old_status:call.status || '',
          new_status:call.status || 'Dispatched',
          unit_id:me.id,
          unit_name:requesterLabel,
          notes:'Supervisor assistance requested; no eligible supervisor is currently available for automatic assignment.',
          event_key:eventKey,
          event_type:'additional_unit',
          announcement_text:`Supervisor requested by ${requesterLabel}. CAD number ${cad}. Awaiting an available supervisor.`,
          announcement_priority:'high',
          cad_number:String(cad),
          triggering_action:'requestSupervisorAssist.pending',
          audio_enabled:true,
          sensitive:false
        });
        for (const supervisor of (users || []).filter((u:any)=>String(u.id)!==String(me.id) && isSupervisor(u) && u.email && !u.termination_date)) {
          await base44.asServiceRole.entities.Notification.create({
            recipient_email:lower(supervisor.email),
            type:'call_assignment',
            title:`Supervisor Requested · ${cad}`,
            message:`${requesterLabel} requested a supervisor at ${call.location || 'an active call'}. No eligible supervisor was available for automatic assignment; respond when available.`,
            is_read:false,
            related_id:callId,
            priority:'high',
            requires_acknowledgment:true,
            source_name:'CAD Supervisor Request'
          }).catch(()=>null);
        }
      }
      return Response.json({ success:true, assigned:false, pending:true, request_recorded:true, reason:'Supervisor request recorded. Awaiting an eligible signed-in supervisor.' });
    }

    const nowIso = new Date().toISOString();
    const existing = await base44.asServiceRole.entities.CallAssignment.filter({ call_id: callId, unit_id: chosen.user.id }, '-assigned_at', 5).catch(()=>[]);
    let assignment = (existing || []).find((a:any)=>!['cleared','cancelled'].includes(lower(a.status)));
    if (!assignment&&isDispatchDuty(await base44.asServiceRole.entities.User.get(chosen.user.id)))return dispatchDutyConflict();
    if (!assignment) assignment = await base44.asServiceRole.entities.CallAssignment.create({
      call_id: callId, unit_id: chosen.user.id, role:'backup', assigned_at:nowIso, status:'pending',
      description:`Supervisor requested by ${me.full_name || me.email}. Automatically assigned as closest eligible supervisor.`
    });

    if (!assignment?.id) return Response.json({error:'Supervisor assignment record could not be confirmed'},{status:502});
    const assignedUnits = Array.from(new Set([...(call.assigned_units || []).map(String), String(chosen.user.id)]));
    await base44.asServiceRole.entities.DispatchCall.update(callId, { assigned_units: assignedUnits });
    await base44.asServiceRole.entities.User.update(chosen.user.id, { status:'Dispatched', current_call_id:callId, current_call_info:`Supervisor assist · ${call.agency_cad_number || call.bps_reference || call.call_id || call.id}`, status_since:nowIso, last_updated:nowIso }).catch(()=>null);
    await base44.asServiceRole.entities.ActiveOfficer.update(chosen.session.id, { status:'Dispatched', current_call_info:`Supervisor assist · ${call.incident || 'Active call'}`, last_update:nowIso }).catch(()=>null);
    const unitRows = await base44.asServiceRole.entities.Unit.filter({ user_id: chosen.user.id }, '-last_update_at', 20).catch(()=>[]);
    for (const unit of unitRows || []) {
      await base44.asServiceRole.entities.Unit.update(unit.id, {
        status:'Dispatched',
        assigned_call_ids:Array.from(new Set([...(unit.assigned_call_ids || []).map(String), callId])),
        last_update_at:nowIso,
      }).catch(()=>null);
    }

    const cad = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
    const supervisorLast = String(chosen.user.last_name || chosen.user.full_name || '').trim().split(/\s+/).pop();
    const supervisorRank = String(chosen.user.rank || 'Supervisor').trim();
    const label = [supervisorRank, supervisorLast].filter(Boolean).join(' ') || 'Supervisor';
    const eventKey = `supervisor-request:${callId}:${assignment.id}`;
    const prior = await base44.asServiceRole.entities.CallStatusLog.filter({ event_key:eventKey }, '-created_date', 1).catch(()=>[]);
    if (!prior?.length) await base44.asServiceRole.entities.CallStatusLog.create({
      call_id:callId, incident_type:call.incident || '', location:call.location || '', old_status:call.status || '', new_status:call.status || 'Dispatched',
      unit_id:chosen.user.id, unit_name:label, notes:`Supervisor requested by ${me.full_name || me.email}. Closest available supervisor assigned automatically.`,
      event_key:eventKey, event_type:'additional_unit', announcement_text:`Supervisor requested. ${label}, respond to ${call.location || 'the active call'}. CAD number ${cad}.`, announcement_priority:'high', cad_number:String(cad), triggering_action:'requestSupervisorAssist', audio_enabled:true, sensitive:false
    });
    const requesterLast=String(me.last_name||me.full_name||'').trim().split(/\s+/).pop();
    const requesterName=[me.rank,requesterLast].filter(Boolean).join(' ')||'Officer';
    await base44.asServiceRole.entities.CallNote.create({ call_id:callId, author_id:me.id, author_name:requesterName, note:`[SUPERVISOR REQUEST] ${label} assigned for assistance (${chosen.distance.toFixed(2)} mi); awaiting acknowledgment, then En Route and On Scene.`, note_type:'update' }).catch(()=>null);
    await base44.asServiceRole.entities.Notification.create({ recipient_email:lower(chosen.user.email), type:'call_assignment', title:`Supervisor Assist · ${cad}`, message:`You were automatically assigned as the closest available supervisor to ${call.location || 'an active call'}.`, is_read:false, related_id:callId, priority:'high', requires_acknowledgment:true, source_name:'CAD Supervisor Request' }).catch(()=>null);

    return Response.json({ success:true, assigned:true, supervisor:{ id:chosen.user.id, name:label, unit_number:chosen.user.unit_number || '', distance_miles:Number(chosen.distance.toFixed(2)) }, assignment_id:assignment.id });
  } catch (error:any) {
    console.error('requestSupervisorAssist failed', error);
    return Response.json({ error:error?.message || 'Unable to request supervisor' }, { status:500 });
  }
});