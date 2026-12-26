import {isDispatchDuty,dispatchDutyConflict} from "../../shared/dispatchDuty.ts";
import { releaseClosedCall } from './releaseClosedCall.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { isOutOfOffice } from './absencePolicy.ts';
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

    const user = await base44.auth.me().then(__portalAppIdentity);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const roles = new Set((user.additional_roles || []).map((r: string) => String(r).toLowerCase()));
    const blocked = roles.has('client') || roles.has('student') || roles.has('pending') || ['client','student','pending'].includes(String(user.user_type || '').toLowerCase());
    if (blocked) return Response.json({ error: 'Officer access required' }, { status: 403 });

    const { call_id, status, disposition = '' } = await req.json().catch(() => ({}));
    const officerRecord=await base44.asServiceRole.entities.User.get(user.id);
    if(status!=='Cleared'&&isOutOfOffice(officerRecord))return Response.json({error:'Out of office: contact dispatch for coverage.'},{status:409});
    const allowedStatuses = new Set(['Acknowledged', 'Enroute', 'On Scene', 'Cleared']);
    if (!call_id || !allowedStatuses.has(status)) return Response.json({ error: 'Valid call and status are required' }, { status: 400 });
    const call = await base44.asServiceRole.entities.DispatchCall.get(call_id);
    if (!call) return Response.json({ error: 'Call not found' }, { status: 404 });

    // Never short-circuit a clear request. Even if the CAD call was already marked
    // Cleared by another unit/dispatcher, this officer's assignment and assigned_units
    // membership still must be closed so the call cannot return to their queue.
    // CAD's overall call status is independent of every unit's assignment.
    // Never skip an officer status transition because ANOTHER officer already
    // marked the incident Enroute/On Scene.


    const [ownedUnits, ownedSessions]=await Promise.all([
      base44.asServiceRole.entities.Unit.filter({user_id:user.id},'-last_update_at',30),
      base44.asServiceRole.entities.ActiveOfficer.filter({officer_email:user.email},'-last_update',15),
    ]);
    const aliases=[String(user.id),String(user.email||''),...(ownedUnits||[]).map((row:any)=>String(row.id)),...(ownedSessions||[]).map((row:any)=>String(row.id))];
    // Combined call_id + unit_id filters were returning no matches for valid
    // legacy assignments: the officer state changed but the CallAssignment
    // remained ACCEPTED. Query by call and filter canonical unit aliases locally.
    const allForCall=await base44.asServiceRole.entities.CallAssignment.filter({call_id},'-assigned_at',150);
    const assignmentRows=(allForCall||[]).filter((row:any)=>aliases.includes(String(row.unit_id)));
    const hasActiveAssignment=assignmentRows.some((row:any)=>!['cleared','cancelled','canceled'].includes(String(row.status||'').toLowerCase()));
    const assigned = Array.isArray(call.assigned_units) ? call.assigned_units : [];
    const assignedIds = assigned.map((id:any) => String(id));
    if (!assignedIds.some((id:string)=>aliases.includes(id)) && !hasActiveAssignment && !(status==='Cleared'&&assignmentRows.length>0)) {
      return Response.json({ error: 'You must be assigned to this call before changing its status' }, { status: 403 });
    }

    const currentId=String((ownedSessions||[]).find((s:any)=>s.session_active!==false)?.current_call_id||officerRecord?.current_call_id||user.current_call_id||'');
    const otherCurrent=!!currentId&&currentId!==String(call_id);
    if(status==='Cleared'&&!hasActiveAssignment&&!assignedIds.some(id=>aliases.includes(id))&&!currentId&&String(officerRecord.current_call_id||'')!==String(call_id)&&!(ownedUnits||[]).some(u=>(u.assigned_call_ids||[]).map(String).includes(String(call_id))))return Response.json({success:true,status,duplicate_transition:true,officer_status:officerRecord.status});
    if(otherCurrent&&['Enroute','On Scene'].includes(status))return Response.json({error:'Finish your current incident before responding to the next queued assignment.'},{status:409});
    const now = new Date().toISOString();
    const unitAlreadyOnScene=assignmentRows.some((a:any)=>String(a.status||'').toLowerCase()==='on_scene')
      || ((ownedSessions||[]).some((session:any)=>String(session.current_call_id||'')===String(call_id)&&String(session.status||'').toLowerCase()==='on scene'));
    if(unitAlreadyOnScene && ['Acknowledged','Enroute'].includes(status))return Response.json({success:true,status:'On Scene',duplicate_transition:true,message:'Your unit is already On Scene. Earlier stages will not overwrite arrival.'});
    const assignments = assignmentRows;
    if(status==='Acknowledged' && assignmentRows.some((a:any)=>String(a.status).toLowerCase()==='enroute'))return Response.json({success:true,status:'Enroute',duplicate_transition:true});
    const assignmentStatus = status === 'Acknowledged' ? 'accepted' : status === 'Enroute' ? 'enroute' : status === 'On Scene' ? 'on_scene' : 'cleared';
    const activeOwn=(assignments || []).filter((row:any)=>!['cleared','cancelled','canceled'].includes(String(row.status||'').toLowerCase()));
    if(!activeOwn.length && assignedIds.some((id:string)=>aliases.includes(id))) {
      if(isDispatchDuty(officerRecord))return dispatchDutyConflict();
      await base44.asServiceRole.entities.CallAssignment.create({call_id,unit_id:user.id,role:(allForCall||[]).some((a:any)=>!aliases.includes(String(a.unit_id))&&!['cleared','cancelled','canceled'].includes(String(a.status).toLowerCase()))?'backup':'primary',assigned_at:call.time_dispatched||call.created_date||now,status:assignmentStatus,...(['Acknowledged','Enroute','On Scene'].includes(status)?{accepted_at:now,acknowledgement_source:'manual'}:{}),...(status==='Enroute'?{enroute_at:now}:{}),...(status==='On Scene'?{on_scene_at:now,arrival_source:'manual'}:{}),...(status==='Cleared'?{cleared_at:now,description:String(disposition).trim().slice(0,1000)}:{})});
    }
    await Promise.all(activeOwn.map(async (assignment:any) => {
      const patch: Record<string, unknown> = { status: assignmentStatus };
      if (['Acknowledged','Enroute','On Scene'].includes(status) && !assignment.accepted_at) {patch.accepted_at=now;patch.acknowledgement_source='manual';}
      if(status==='Enroute'&&!assignment.enroute_at)patch.enroute_at=now;
      if(status==='On Scene'&&!assignment.on_scene_at){patch.on_scene_at=now;patch.arrival_source='manual';}
      if (status === 'Cleared') patch.cleared_at = now;
      if (status === 'Cleared' && disposition) patch.description = `${assignment.description || ''} Disposition: ${String(disposition).trim()}`.trim().slice(0, 1000);
      await base44.asServiceRole.entities.CallAssignment.update(assignment.id, patch);
    }));

    // Unit acknowledgement, travel and arrival belong solely to that officer's
    // CallAssignment and officer presence. DispatchCall.status is a *dispatch*
    // lifecycle, not a mirror of whichever officer clicked a button last.
    // Only an actual final-unit clearance can close the shared CAD call.
    let callClearedAt: string | null = null;
    if (status==='Cleared') {
      const otherActive=(allForCall||[]).some((a:any)=>!aliases.includes(String(a.unit_id))&&!['cleared','cancelled','canceled'].includes(String(a.status||'').toLowerCase()));
      const otherLegacyAssigned=assignedIds.some((id:string)=>!aliases.includes(id));
      const patch:Record<string,unknown>={assigned_units:assignedIds.filter((id:string)=>!aliases.includes(id))};
      if(!otherActive&&!otherLegacyAssigned){
        patch.status='Cleared';patch.time_cleared=now;patch.manual_dismissed=true;patch.manual_dismissed_at=now;
        if(disposition)patch.disposition=String(disposition).trim().slice(0,1000);
      }
      await base44.asServiceRole.entities.DispatchCall.update(call_id,patch);
      if (patch.status === 'Cleared') callClearedAt = now;
    }

    const cadNumber = call.agency_cad_number || call.bps_reference || call.call_id || call.id;
    const officer = [user.rank,user.last_name||String(user.full_name||'').split(/\s+/).pop()].filter(Boolean).join(' ') || user.full_name || 'Officer';

    // Keep every operational status source synchronized. Supervisor views read the
    // live ActiveOfficer stream, while other CAD surfaces may read User/Unit.
    if (status !== 'Cleared' && !otherCurrent) {
      const officerStatus = status === 'Acknowledged' ? 'Dispatched' : status;
      const callInfo = `${call.incident || 'Call for service'} · ${call.location || ''}`.slice(0, 500);
      await base44.asServiceRole.entities.User.update(user.id, {
        status: officerStatus,
        current_call_id: call_id,
        current_call_info: callInfo,
        status_since: now,
        last_updated: now,
      }).catch(() => null);
      const sessions = ownedSessions;
      for (const session of sessions || []) {
        if (session.session_active === false) continue;
        await base44.asServiceRole.entities.ActiveOfficer.update(session.id, {
          status: officerStatus,
          current_call_id: String(call_id),
          current_call_info: callInfo,
          show_lights: false,
          last_update: now,
        }).catch(() => null);
      }
      const unitRows = ownedUnits;
      for (const unit of unitRows || []) {
        await base44.asServiceRole.entities.Unit.update(unit.id, {
          status: officerStatus,
          assigned_call_ids: Array.from(new Set([...(unit.assigned_call_ids || []).map(String), String(call_id)])),
          last_update_at: now,
        }).catch(() => null);
      }
    }
    const logTransition=async()=>{
    const eventType = status === 'Acknowledged' ? 'unit_acknowledged' : status === 'Enroute' ? 'unit_enroute' : status === 'On Scene' ? 'unit_on_scene' : 'unit_cleared';
    const wording = status === 'Acknowledged'
      ? `${officer} acknowledged the assignment. CAD number ${cadNumber}.`
      : status === 'Enroute'
        ? `${officer} en route. CAD number ${cadNumber}.`
        : status === 'On Scene'
          ? `${officer} on scene. CAD number ${cadNumber}.`
          : `${officer} cleared from the call. CAD number ${cadNumber}.`;
    await base44.asServiceRole.entities.CallStatusLog.create({
      call_id,
      incident_type: call.incident || '',
      location: call.location || '',
      old_status: call.status || '',
      new_status: status,
      unit_id: user.id,
      unit_name: officer,
      notes: status==='Cleared'&&String(disposition).trim()?('Verified officer field status transition. Disposition: '+String(disposition).trim().slice(0,1000)):'Verified officer field status transition',
      latitude: call.latitude,
      longitude: call.longitude,
      event_key: `call:${call_id}:unit:${user.id}:status:${status}:${now}`,
      event_type: eventType,
      announcement_text: wording,
      announcement_priority: call.priority === 'critical' ? 'critical' : call.priority === 'high' ? 'high' : 'normal',
      cad_number: String(cadNumber),
      triggering_action: 'updateMyFieldCallStatus',
      audio_enabled: true,
      sensitive: false,
    }).catch((error:any)=>console.warn('Call transition audit delayed',error?.message));

    await base44.asServiceRole.entities.CallNote.create({
      call_id,author_id:user.id,author_name:officer,
      note:`[${status.toUpperCase()}] ${officer}${status==='Cleared'&&disposition?` — ${String(disposition).trim()}`:''}.`,
      note_type:status==='On Scene'?'arrival':status==='Cleared'?'clear':'update',
    }).catch((error:any)=>console.error('Unable to mirror unit action into shared notes',error?.message));

    };
    if (status === 'Cleared') {
      // Move the officer directly to the next active queued assignment instead of
      // briefly marking them Available when another dispatched call is waiting.
      const remainingGroups=await Promise.all([...new Set(aliases.filter(Boolean))].map(id=>base44.asServiceRole.entities.CallAssignment.filter({unit_id:id},'-assigned_at',300)));
      const remainingAssignments=[...new Map(remainingGroups.flat().map((a:any)=>[a.id,a])).values()];
      const activeRemaining = (remainingAssignments || []).filter((a: any) => String(a.call_id) !== String(call_id) && !['cleared','cancelled','canceled'].includes(String(a.status || '').toLowerCase()));
      const priorityWeight: Record<string, number> = { critical:0, high:1, medium:2, low:3 };
      const candidates: any[] = [];
      const assignmentMap=new Map(activeRemaining.map((a:any)=>[String(a.call_id),a]));
      const candidateIds=[...assignmentMap.keys()];
      for(let i=0;i<candidateIds.length;i+=100){
        const queuedCalls=await base44.asServiceRole.entities.DispatchCall.filter({id:{$in:candidateIds.slice(i,i+100)}},'-updated_date',100);
        for(const queuedCall of queuedCalls||[])if(!queuedCall.manual_dismissed&&!queuedCall.time_cleared&&!queuedCall.time_closed&&!['cleared','cancelled','canceled','closed','resolved','completed'].includes(String(queuedCall.status||'').toLowerCase()))candidates.push({assignment:assignmentMap.get(String(queuedCall.id)),call:queuedCall});
      }
      candidates.sort((a,b) => {
        const p = (priorityWeight[String(a.call.priority || '').toLowerCase()] ?? 2) - (priorityWeight[String(b.call.priority || '').toLowerCase()] ?? 2);
        if (p) return p;
        return new Date(a.assignment.assigned_at || a.call.time_received || a.call.created_date || 0).getTime() - new Date(b.assignment.assigned_at || b.call.time_received || b.call.created_date || 0).getTime();
      });
      const next = (otherCurrent?candidates.find(item=>String(item.call.id)===currentId):null)||candidates[0];
      const nextCad = next ? (next.call.agency_cad_number || next.call.bps_reference || next.call.call_id || next.call.id) : '';
      const preserveCurrent=otherCurrent&&String(next?.call?.id||'')===currentId;
      const latestUser=await base44.asServiceRole.entities.User.get(user.id);
      const protectedStatus=['out of service','distress','emergency','dispatch'].includes(String(latestUser.status||'').toLowerCase())||latestUser.distress_active===true;
      const nextStatus = protectedStatus?latestUser.status:next ? (preserveCurrent?((ownedSessions||[]).find((s:any)=>s.session_active!==false)?.status||officerRecord.status||user.status||'Dispatched'):'Dispatched') : 'Available';
      const nextInfo = next ? `${next.call.incident || 'Call for service'} · ${next.call.location || ''}`.slice(0, 500) : '';
      if(!preserveCurrent){
        await base44.asServiceRole.entities.User.update(user.id, { status: nextStatus, current_call_id: next?.call?.id || '', current_call_info: nextInfo, status_since: now, last_updated: now });
        for (const session of ownedSessions || []) if (session.session_active !== false) await base44.asServiceRole.entities.ActiveOfficer.update(session.id, { status: nextStatus, current_call_id: next?.call?.id || '', current_call_info: nextInfo, show_lights: false, last_update: now });
      }
      await Promise.all((ownedUnits||[]).map((unit:any)=>base44.asServiceRole.entities.Unit.update(unit.id,{...(preserveCurrent?{}:{status:nextStatus}),assigned_call_ids:(unit.assigned_call_ids||[]).filter((id:any)=>String(id)!==String(call_id)),last_update_at:now})));
      if (next&&!preserveCurrent) {
        await base44.asServiceRole.entities.CallNote.create({ call_id:next.call.id, author_id:user.id, author_name:officer, note:`[QUEUE] Previous call cleared. This is now the officer's next active call (${nextCad}).`, note_type:'update' }).catch(()=>null);
      }
      if(callClearedAt)await releaseClosedCall(base44.asServiceRole.entities,{...call,status:'Cleared',time_cleared:callClearedAt});
      await logTransition();
      return Response.json({ success:true, status, officer_status:nextStatus, call_cleared_at:callClearedAt, next_call_id:next?.call?.id || '', next_call_number:nextCad || '' });
    }

    await logTransition();
    return Response.json({ success: true, status });
  } catch (error: any) {
    console.error('updateMyFieldCallStatus failed', error);
    return Response.json({ error: error?.message || 'Unable to update call status' }, { status: 500 });
  }
});