import {hasDispatchRole,hasActiveFieldAssignments} from "../../shared/dispatchDuty.ts";
import { portalSessionState } from "../../shared/portalLoginGuard.ts";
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
    if(__portalCaller&&!__portalCaller.is_service){
      const session=await portalSessionState(req,base44,__portalCaller);
      if(session.state==='invalid')return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
      if(session.state==='unknown')return Response.json({error:'Status could not be saved while session verification is unavailable. Retry shortly.'},{status:503});
    }
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch{return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

        const user = await base44.auth.me().then(__portalAppIdentity);

        if (!user) {
            return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { status, estimated_return } = await req.json();
        if(!['Available','Enroute','On Scene','Busy','Out of Service','Dispatch'].includes(status))return Response.json({error:'Invalid duty status'},{status:400});

        const authoritative=await base44.asServiceRole.entities.User.get(user.id);
        if(authoritative.dispatch_duty_locked===true&&authoritative.dispatch_duty_active===true&&status!=='Dispatch')return Response.json({error:'A supervisor assigned your dispatch duty. Ask a supervisor to release it.'},{status:403});
        if(status==='Dispatch'&&!hasDispatchRole(authoritative))return Response.json({error:'Dispatch role required'},{status:403});
        if(status==='Dispatch'&&!authoritative.dispatch_duty_active&&await hasActiveFieldAssignments(base44.asServiceRole.entities,authoritative))return Response.json({error:'Clear or transfer active field calls before entering dispatch duty.'},{status:409});
        if(isOutOfOffice(authoritative)&&status!=='Out of Service')return Response.json({error:'Approved leave or out-of-office coverage is active. Duty status is Out of Service until return.'},{status:409});
        if (!status) {
            return Response.json({ error: 'Status is required' }, { status: 400 });
        }
        // An officer who is clocked in may change operational CAD states, but
        // cannot self-transition to Out of Service. Clock Out is the authoritative
        // end-of-duty transaction; refreshes, disconnects, GPS loss, and status
        // controls must never bypass it. Authorized forced-OOS uses its own backend.
        if (String(status).trim().toLowerCase() === 'out of service') {
            const openEntries = await base44.asServiceRole.entities.TimeEntry.filter({
                officer_email: user.email,
                archived: { $ne: true },
                $or: [{ clock_out: null }, { clock_out: '' }, { clock_out: { $exists: false } }],
            }, '-clock_in', 1).catch(() => []);
            if (openEntries?.length) {
                return Response.json({
                    error: 'You are still clocked in. Use Clock Out to go Out of Service.',
                    clocked_in: true,
                    status: user.status || 'Available',
                }, { status: 409 });
            }
        }

        // Even when the User row already has this value, continue reconciling the
        // Unit and ActiveOfficer sources. Those live-board rows can be stale after
        // a reconnect, and returning here previously made Available appear OOS.
        const duplicateTransition = authoritative.status === status;

        const activeOverrides = await base44.asServiceRole.entities.OfficerStatusOverride.filter({
            officer_id: user.id,
            active: true,
            forced_out_of_service: true,
        }, '-forced_at', 1);
        if (activeOverrides?.length && status !== 'Out of Service') {
            const override = activeOverrides[0];
            return Response.json({
                error: 'Your status has been forced Out of Service by an authorized supervisor and cannot be changed until the override is released.',
                forced_out_of_service: true,
                reason: override.reason || '',
            }, { status: 403 });
        }

        const now = new Date().toISOString();

        const updateData: Record<string, any> = {
            status,
            last_updated: now,
            status_since: now,
            ...(status==='Dispatch'||authoritative.dispatch_duty_active===true?{dispatch_duty_active:status==='Dispatch',dispatch_duty_locked:status==='Dispatch'&&authoritative.dispatch_duty_locked===true,dispatch_duty_assigned_by:status==='Dispatch'?(authoritative.dispatch_duty_assigned_by||user.id):'',dispatch_duty_at:now}:{})
        };

        if (estimated_return) {
            updateData.estimated_return = estimated_return;
        }

        if (status === 'Available' || status === 'Out of Service' || status === 'Dispatch') {
            updateData.current_call_id = null;
            updateData.current_call_info = null;
        }

        // auth.updateMe and User.update write the same User record. The old
        // Promise.all sent every status change twice, wasting request allowance and
        // emitting duplicate realtime events. One service-role update is authoritative.
        await base44.asServiceRole.entities.User.update(user.id, updateData);

        // Keep all CAD status sources synchronized. ActiveOfficer is the live source
        // used by the canonical unit board, so leaving it stale would immediately
        // overwrite an officer's self-selected status with an older value.
        const [units, activeOfficers] = await Promise.all([
            base44.asServiceRole.entities.Unit.filter({ user_id: user.id }, '-last_update_at', 10).catch(() => []),
            base44.asServiceRole.entities.ActiveOfficer.filter({ officer_email: user.email }, '-last_update', 10).catch(() => []),
        ]);
        const linkedUnitsRaw = (units || []).filter((unit: any) =>
            unit.user_id === user.id || String(unit.user_email || '').toLowerCase() === String(user.email || '').toLowerCase()
        );
        const linkedActive = (activeOfficers || []).filter((active: any) =>
            String(active.officer_email || '').toLowerCase() === String(user.email || '').toLowerCase()
        );

        // Deduplicate Unit rows: a user should only have one active Unit. A
        // historical race or admin action can create a second Unit for the same
        // user, which the audit flags as a duplicate and can produce duplicate
        // map/assignment entries. Keep the newest and delete the rest before
        // updating the survivor.
        let unitDedupedCount = 0;
        let linkedUnits = linkedUnitsRaw;
        if (linkedUnitsRaw.length > 1) {
            const sorted = [...linkedUnitsRaw].sort((a, b) =>
                new Date(b.updated_date || b.last_updated || b.created_date || 0).getTime() -
                new Date(a.updated_date || a.last_updated || a.created_date || 0).getTime()
            );
            const [keep, ...extras] = sorted;
            unitDedupedCount = extras.length;
            await Promise.all(extras.map((u: any) =>
                base44.asServiceRole.entities.Unit.delete(u.id).catch(() => null)
            ));
            linkedUnits = [keep];
        }
        await Promise.all([
            ...linkedUnits.map((unit: any) => base44.asServiceRole.entities.Unit.update(unit.id, {
                status,
                last_updated: now,
                last_update_at: now,
            }).catch(() => null)),
            ...linkedActive.map((active: any) => base44.asServiceRole.entities.ActiveOfficer.update(active.id, {
                status,
                dispatch_duty_active:status==='Dispatch',
                last_update: now,
                // session_active reflects the signed-in app session and is owned
                // by the tracker (logLocation). A duty-status toggle must not end
                // live tracking: an Out of Service officer who is still signed in
                // keeps GPS and movement history flowing, with the OOS status
                // displayed, until they actually sign out.
                ...(status === 'Available' || status === 'Out of Service' || status === 'Dispatch' ? { current_call_id: '', current_call_info: '', show_lights: false } : {}),
            }).catch(() => null)),
        ]);

        // Status changes never create a live-location session. BackgroundLocationTracker
        // + logLocation exclusively own live session creation/GPS publication. If no
        // active row exists, the status remains on User/Unit until the canonical
        // location process establishes the session.

        if (status === 'Available' && !duplicateTransition) {
            const callId = user.current_call_id || 'unit-status';
            const officer = user.unit_number ? `Unit ${user.unit_number}` : ([user.rank, user.last_name].filter(Boolean).join(' ') || user.full_name || 'Officer');
            await base44.asServiceRole.entities.CallStatusLog.create({
                call_id: callId,
                old_status: user.status || '',
                new_status: status,
                unit_id: user.id,
                unit_name: officer,
                notes: 'Officer returned to available status',
                event_key: `unit:${user.id}:available:${now}`,
                event_type: 'unit_available',
                announcement_text: `${officer} returned to available status.`,
                announcement_priority: 'normal',
                cad_number: '',
                triggering_action: 'updateOfficerStatus',
                audio_enabled: true,
                sensitive: false,
            }).catch(error=>console.warn('Status saved; announcement log failed:',error?.message));
        }

        return Response.json({ success: true, status, dispatch_duty_active:status==='Dispatch',dispatch_duty_locked:status==='Dispatch'&&authoritative.dispatch_duty_locked===true, officer_id: user.id, email: user.email, last_updated: now, duplicate_transition: duplicateTransition, reconciled_live_status: true, active_records_updated: linkedActive.length, active_record_created: false, unit_records_updated: linkedUnits.length, unit_records_deduped: unitDedupedCount });

    } catch (error: any) {
        console.error('Error updating officer status:', error);
        return Response.json({ error: error?.message || 'Unable to update officer status' }, { status: 500 });
    }
});