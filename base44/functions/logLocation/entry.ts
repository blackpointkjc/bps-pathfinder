import {gpsResponseProgress} from './responseProgress.ts';
import {isDispatchDuty} from "../../shared/dispatchDuty.ts";
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { isOutOfOffice } from './absencePolicy.ts';
import { createClientFromRequest } from 'npm:@base44/sdk';
import { canHideLiveLocation, readGpsPrivacy, allowsGpsFix, clearedLivePosition } from './privacy.ts';
import { isRateLimitError, rateLimitWaitMillis, withRateLimitRetry } from './rateLimitRetry.ts';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||user.termination_date||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
  const token=String(request.headers.get('authorization')||request.headers.get('on-behalf-of')||'').replace(/^Bearer\s+/i,'');
  if(!token)return false;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const rows=await sdk.asServiceRole.entities.PortalAuthSession.filter({token_hash:hash},'-created_date',1),session=rows[0];
  return !!session&&session.user_id===user.id&&!session.revoked&&Date.parse(session.started_at)>=Date.parse(__portalReauthAfter)&&Date.now()-Date.parse(session.last_activity_at)<13*60*60*1000;
 }catch(error){if(isRateLimitError(error))throw error;return false;}
}

function finiteNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizedSpeedMph(value: unknown) {
  const speed = Math.max(0, finiteNumber(value));
  return speed >= 5 ? speed : 0;
}

function hasCoordinates(latitude: unknown, longitude: unknown) {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined || latitude === '' || longitude === '') return false;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    && !(lat === 0 && lng === 0);
}

function distanceMeters(lat1: unknown, lng1: unknown, lat2: unknown, lng2: unknown) {
  if (!hasCoordinates(lat1, lng1) || !hasCoordinates(lat2, lng2)) return Infinity;
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadius = 6371000;
  const dLat = toRadians(Number(lat2) - Number(lat1));
  const dLng = toRadians(Number(lng2) - Number(lng1));
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(Number(lat1))) * Math.cos(toRadians(Number(lat2)))
    * Math.sin(dLng / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
// Never immediately retry a timed-out write: it may already have committed.
// A throttled write (429) definitely did not commit, so pausing for the window
// the platform states and retrying once keeps the point instead of losing it.
const isTransientHistoryError = (error: any) => {
  const message = String(error?.message || error);
  return !/timed out|timeout/i.test(message) && /temporar|connection/i.test(message);
};

async function withHistoryRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: any = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      if (attempt === 1) break;
      if (isRateLimitError(error)) { await delay(rateLimitWaitMillis(error)); continue; }
      if (!isTransientHistoryError(error)) break;
      await delay(300 * (attempt + 1));
    }
  }
  throw lastError || new Error('Movement history write failed');
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Pending account identities cannot call operational service-role endpoints.
    const __portalCaller = await base44.auth.me().then(__portalAppIdentity).catch(error=>{if(isRateLimitError(error))throw error;return null;});
    if(__portalCaller&&!__portalCaller.is_service&&!await __portalLoginIsCurrent(req,base44,__portalCaller))return Response.json({error:'Your Pathfinder session ended. Please sign in again.',code:'SESSION_REAUTH_REQUIRED'},{status:401});
    // A service token must prove service-only access via the ordinary caller client; an empty list is not authentication.
    const __portalService = !__portalCaller && Boolean(req.headers.get('Authorization')) && await (async()=>{try{const proof=await base44.entities.PortalAuthSession.list('-created_date',1);return Array.isArray(proof)&&proof.length===1&&Boolean(proof[0]?.id);}catch(error){if(isRateLimitError(error))throw error;return false;}})();
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || __portalCaller.termination_date || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

    const authenticatedUser = await base44.auth.me().then(__portalAppIdentity);
    if (!authenticatedUser) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    // Token/browser profiles can retain an old unit and rank after promotion.
    // Read the authoritative employee record before any identity/status write.
    const user = await withRateLimitRetry(
      () => base44.asServiceRole.entities.User.get(authenticatedUser.id),
      { label: 'logLocation employee record' },
    );
    if (!user) return Response.json({ error: 'Officer account unavailable' }, { status: 401 });

    if(isOutOfOffice(user))return Response.json({success:true,status:'Out of Service',out_of_office:true});
    const initialPrivacy = await readGpsPrivacy(base44, user);
    const liveLocationHidden = initialPrivacy.hidden;
    const body = await req.json().catch(() => ({}));
    const heartbeatOnly = body.heartbeat_only === true;
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const hasGps = !heartbeatOnly && hasCoordinates(body.latitude, body.longitude);
    if (!heartbeatOnly && !hasGps && body.end_session !== true) {
      return Response.json({ error: 'Valid latitude and longitude are required' }, { status: 400 });
    }

    const receivedAt = Date.now();
    const now = new Date(receivedAt).toISOString();
    const officerEmail = String(user.email || body.officer_email || '').trim().toLowerCase();
    if (!officerEmail) return Response.json({ error: 'Officer email is required' }, { status: 400 });
    // One officer can be signed in on more than one device at once. Use the
    // TimeEntry id when clocked in, otherwise a stable account session key so a
    // phone and laptop do not repeatedly invalidate each other's GPS session.
    const trackingSessionKey = String(body.tracking_session_key || `account-session:${user.id || officerEmail}`);

    const records = await withRateLimitRetry(
      () => base44.asServiceRole.entities.ActiveOfficer.filter(
        { officer_email: officerEmail },
        '-last_update',
        100,
      ),
      { label: 'logLocation active officer session' },
    );

    if (body.end_session === true) {
      const ended = [];
      for (const record of records || []) {
        ended.push(await base44.asServiceRole.entities.ActiveOfficer.update(record.id, {
          // Ending the browser/app GPS session is not a duty-status transition.
          // Preserve the officer's last CAD status; Clock Out owns OOS.
          session_active: false,
          last_update: now,
          // Preserve the final accepted coordinate as LAST KNOWN. Clearing these
          // fields on logout/force-sign-out made maps fall all the way back to the
          // shift clock-in point even when a much newer usable GPS fix existed.
          // session_active=false is what prevents this coordinate being treated as live.
          heading: null,
          speed: 0,
          current_call_info: '',
        }).catch(() => null));
      }
      return Response.json({ success: true, session_ended: true, records_updated: ended.filter(Boolean).length });
    }

    // A forced sign-out must not be undone by an in-flight or background GPS
    // heartbeat from the old browser tab. Only check control records when a
    // retired presence tries to reactivate (not on every 10-second GPS ping).
    if (records?.[0]?.session_active === false) {
      const controls = await base44.asServiceRole.entities.UserSessionControl.filter({
        user_id:user.id,action:'force_sign_out',active:true,
      },'-issued_at',5).catch(()=>[]);
      const blocked=(controls||[]).some((control:any)=>{
        const expires=Date.parse(control.expires_at||'');
        return Number.isFinite(expires)&&expires>Date.now();
      });
      if(blocked) return Response.json({error:'Your Pathfinder session was ended by an administrator. Sign in again after the forced sign-out is acknowledged.'},{status:403});
    }

    // Duty status and app-session tracking are separate concerns. Going Out of
    // Service (clock-out, supervisor action, or the officer's own toggle) does
    // not end the signed-in app session, so it must not stop GPS publishing or
    // the one-minute movement history either — the documented tracking scope
    // covers every authenticated session regardless of duty role or clock-in
    // status, and ends only when the app session itself ends (sign-out, or the
    // auth token failing). The record's status is pinned to the officer's real
    // duty status below, so no board ever shows an Out of Service officer as
    // available and no queued request can resurrect a stale Available flag.
    const dutyOutOfService = String(user.status || '').trim().toLowerCase() === 'out of service';

    const primary = records?.[0] || null;
    const requestedFixAt = new Date(body.device_fix_at || now).getTime();
    const deviceFixAt = Number.isFinite(requestedFixAt) && requestedFixAt <= receivedAt + 30000
      ? requestedFixAt
      : receivedAt;
    const existingFixAt = new Date(primary?.gps_updated_at || 0).getTime();
    const gpsSource = String(body.gps_source || 'browser_geolocation');
    const candidateAccuracy = hasGps ? finiteNumber(body.accuracy, 999999) : 999999;
    const deviceId = String(body.device_id || 'legacy-device');
    const existingDeviceId = String(primary?.gps_device_id || '');
    const existingAccuracy = finiteNumber(primary?.accuracy, 999999);
    const existingSource = String(primary?.gps_source || '');
    const existingFresh = Boolean(primary)
      && hasCoordinates(primary?.latitude, primary?.longitude)
      && Number.isFinite(existingFixAt)
      && existingFixAt > 0
      && receivedAt - existingFixAt <= 90 * 1000;
    const sameGpsDevice = !existingDeviceId || existingDeviceId === deviceId;
    const externalCandidate = gpsSource === 'external_serial';
    const externalExisting = existingSource === 'external_serial';
    const candidateClearlyBetter = candidateAccuracy + 15 < existingAccuracy;
    const candidateOwnsBestSource = !existingFresh
      || sameGpsDevice
      || (externalCandidate && !externalExisting)
      || (!externalExisting && candidateClearlyBetter);
    const sessionChanged = Boolean(primary?.tracking_session_key)
      && String(primary.tracking_session_key) !== trackingSessionKey;
    const sameSessionPosition = Boolean(primary)
      && !sessionChanged
      && primary?.gps_session_key === trackingSessionKey
      && (!existingDeviceId || existingDeviceId === deviceId)
      && hasCoordinates(primary?.latitude, primary?.longitude)
      && Number.isFinite(existingFixAt)
      && existingFixAt > 0;
    const jumpDistance = sameSessionPosition
      ? distanceMeters(primary?.latitude, primary?.longitude, latitude, longitude)
      : 0;
    const jumpElapsedSeconds = sameSessionPosition
      ? Math.max(1, (deviceFixAt - existingFixAt) / 1000)
      : Infinity;
    const impossibleBrowserJump = gpsSource !== 'external_serial'
      && sameSessionPosition
      && jumpDistance > 5000
      && jumpDistance / jumpElapsedSeconds > 70;
    const grosslyImpreciseFix = candidateAccuracy > 100;
    const privacyFixAt = Date.parse(body.device_fix_at || '');
    const acceptsGps = allowsGpsFix(initialPrivacy, privacyFixAt) && hasGps
      && deviceFixAt >= receivedAt - 2 * 60 * 1000
      && (!Number.isFinite(existingFixAt) || sessionChanged || deviceFixAt >= existingFixAt || (candidateClearlyBetter && existingFixAt - deviceFixAt <= 30000))
      && !grosslyImpreciseFix
      && !impossibleBrowserJump
      && candidateOwnsBestSource;

    const directoryName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    const canonicalOfficerName = directoryName || String(user.full_name || body.officer_name || officerEmail).trim();
    const liveData: Record<string, unknown> = {
      officer_email: officerEmail,
      officer_name: canonicalOfficerName,
      first_name: String(user.first_name || ''),
      last_name: String(user.last_name || ''),
      rank: String(user.rank || ''),
      profile_photo_url: String(user.profile_photo_url || ''),
      unit_number: String(user.unit_number || ''),
      // Assignment/site names are not device positions. Only a verified fix may
      // label a coordinate as the current location.
      current_location: String(body.current_location || 'GPS pending'),
      clock_in_time: String(body.clock_in_time || now),
      tracking_session_key: trackingSessionKey,
      last_update: now,
      user_role: String(body.user_role || user.role || 'user'),
      session_active: true,
      show_lights: false,
      // Device-published call details may be stale after dispatch clears or
      // reassigns. Only the server-maintained User CAD pointer may be mirrored.
      current_call_id: String(primary ? (primary.current_call_id || '') : (user.current_call_id || '')),
      current_call_info: String(primary ? (primary.current_call_info || '') : (user.current_call_info || '')),
    };
    if (body.reset_gps === true && !acceptsGps) {
      // A newly established app/clock session must never inherit coordinates from
      // a prior session. This was the cause of officers appearing miles away at
      // the start of a new shift while the map displayed the old GPS timestamp.
      liveData.gps_updated_at = null;
      liveData.latitude = null;
      liveData.longitude = null;
      liveData.heading = null;
      liveData.speed = 0;
      liveData.accuracy = null;
      liveData.gps_source = '';
      liveData.gps_session_key = '';
      liveData.gps_device_id = '';
    }
    if (sessionChanged) {
      // Reliable/last-known position is session-scoped too. Clear the previous
      // session's tactical fix even when the first new-session fix is only coarse.
      liveData.reliable_latitude = null;
      liveData.reliable_longitude = null;
      liveData.reliable_accuracy = null;
      liveData.reliable_gps_updated_at = null;
      liveData.reliable_gps_source = '';
      liveData.reliable_session_key = '';
      liveData.gps_candidate_latitude = null;
      liveData.gps_candidate_longitude = null;
      liveData.gps_candidate_accuracy = null;
      liveData.gps_candidate_updated_at = null;
      liveData.gps_candidate_session_key = '';
      liveData.gps_candidate_count = 0;
    }

    const acceptedAccuracy = acceptsGps ? candidateAccuracy : 999999;
    let acceptedForPosition = false;
    if (acceptsGps) {
      const precise = acceptedAccuracy <= 100;

      // Promote every fresh, accurate device fix immediately. The freshness gate
      // (deviceFixAt within the last 2 minutes and newer than the stored fix) plus
      // the accuracy gate already filter stale fixes, VPN/network estimates, and
      // provider glitches. A previous "jump guard" held any fix >500m from the last
      // reliable position as a candidate until a second fix landed within 350m —
      // but at normal driving speeds the next 15-second push lands farther than
      // 350m away, so the candidate was never corroborated and the officer's marker
      // froze at the old position for the entire drive. Real movement must update
      // the live marker right away.
      acceptedForPosition = true;
      liveData.current_location = `GPS ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
      liveData.gps_updated_at = new Date(deviceFixAt).toISOString();
      liveData.latitude = latitude;
      liveData.longitude = longitude;
      liveData.heading = finiteNumber(body.heading);
      liveData.speed = normalizedSpeedMph(body.speed);
      liveData.accuracy = acceptedAccuracy;
      liveData.gps_session_key = trackingSessionKey;
      liveData.gps_source = gpsSource;
      liveData.gps_device_id = deviceId;
      liveData.gps_candidate_latitude = null;
      liveData.gps_candidate_longitude = null;
      liveData.gps_candidate_accuracy = null;
      liveData.gps_candidate_updated_at = null;
      liveData.gps_candidate_session_key = '';
      liveData.gps_candidate_count = 0;

      // Never let a later Wi-Fi/IP estimate overwrite the officer's last precise
      // tactical coordinate. Coarse fixes remain available for diagnostics only.
      if (precise) {
        liveData.reliable_latitude = latitude;
        liveData.reliable_longitude = longitude;
        liveData.reliable_accuracy = acceptedAccuracy;
        liveData.reliable_gps_updated_at = new Date(deviceFixAt).toISOString();
        liveData.reliable_session_key = trackingSessionKey;
        liveData.reliable_gps_source = gpsSource;
      }
    }

    // Location heartbeats must never own CAD status. Only set status when the
    // caller explicitly supplies one (initial session creation), when creating
    // a new record, or when the officer's authoritative duty status is Out of
    // Service (pin it so tracking writes can never resurrect a stale Available
    // flag). When updating an existing record, do NOT include status —
    // a heartbeat that reads primary.status before updateOfficerStatus writes
    // and then writes after it creates a race that flips the officer back to
    // the old status on the board.
    if (!primary) liveData.status = isDispatchDuty(user)?'Dispatch':String(user.status || 'Out of Service');
    liveData.dispatch_duty_active=isDispatchDuty(user);
    // Hidden location never supplies a live position or durable history.
    liveData.live_location_hidden = liveLocationHidden;
    liveData.live_location_privacy_user_id = liveLocationHidden ? user.id : '';
    if (liveLocationHidden) Object.assign(liveData, clearedLivePosition);
    const activeOfficer = primary
      ? await base44.asServiceRole.entities.ActiveOfficer.update(primary.id, liveData)
      : await base44.asServiceRole.entities.ActiveOfficer.create(liveData);

    // A toggle can arrive while this request is in flight. Recheck after the write.
    const privacyAfterWrite = await readGpsPrivacy(base44, user);
    const hiddenAfterWrite = privacyAfterWrite.hidden;
    if (hiddenAfterWrite || !allowsGpsFix(privacyAfterWrite, privacyFixAt) && acceptedForPosition || hiddenAfterWrite !== liveLocationHidden) {
      // Never restore a coordinate captured while hidden, including when a
      // pending upload straddles an OFF/ON cycle. Wait for a new device fix.
      const correctedPosition = hiddenAfterWrite ? clearedLivePosition : {
        ...clearedLivePosition, live_location_hidden: false, live_location_privacy_user_id: '', current_location: 'Awaiting GPS',
      };
      if (!liveLocationHidden || !hiddenAfterWrite) {
        await base44.asServiceRole.entities.ActiveOfficer.update(activeOfficer.id, correctedPosition);
        Object.assign(activeOfficer, correctedPosition);
      }
      acceptedForPosition = false;
    }
    const duplicateIds = (records || []).slice(1).map((record: any) => record.id).filter(Boolean);
    if (duplicateIds.length) {
      await Promise.all(duplicateIds.map((id: string) =>
        base44.asServiceRole.entities.ActiveOfficer.delete(id).catch(() => null)
      ));
    }

    // One verified progression per existing GPS write. No scheduled GPS polling.
    const autoSceneTransitions: Array<{ call_id:string; distance_meters:number }> = [];
    const autoResponseProgress: Array<{call_id:string;status:string}> = [];
    const officerOperationalStatus = String(user.status || primary?.status || '').trim().toLowerCase();
    if (acceptedForPosition && sameSessionPosition && !isDispatchDuty(user) && !hiddenAfterWrite
        && acceptedAccuracy > 0 && acceptedAccuracy <= 35 && ['dispatched','enroute','en route'].includes(officerOperationalStatus)) {
      try {
        const db=base44.asServiceRole.entities;
        const currentId=String(user.current_call_id||primary?.current_call_id||'');
        const rows=currentId?await db.CallAssignment.filter({call_id:currentId},'-assigned_at',150):await db.CallAssignment.filter({unit_id:user.id},'-assigned_at',30);
        const aliases=new Set([String(user.id),String(officerEmail),String(primary?.id||'')]);
        if(currentId&&!rows.some(r=>aliases.has(String(r.unit_id)))){const units=await db.Unit.filter({user_id:user.id},'-last_update_at',20);for(const unit of units)aliases.add(String(unit.id));}
        const active=(rows||[]).filter(a=>aliases.has(String(a.unit_id))&&['pending','accepted','enroute'].includes(String(a.status||'').toLowerCase()));
        const unique=[...new Set(active.map(a=>String(a.call_id)))];
        if(unique.length===1&&(!currentId||unique[0]===currentId)){
          const assignment=active[0],call=await db.DispatchCall.get(assignment.call_id);
          if(call&&!call.manual_dismissed&&!call.time_cleared&&!['cleared','cancelled','canceled','closed','resolved','completed'].includes(String(call.status||'').toLowerCase())){
            const fix=gpsResponseProgress({lat:Number(primary.latitude),lng:Number(primary.longitude),accuracy:existingAccuracy,at:existingFixAt},{lat:latitude,lng:longitude,accuracy:acceptedAccuracy,at:deviceFixAt},{lat:Number(call.latitude),lng:Number(call.longitude),accuracy:0,at:0},Date.parse(assignment.assigned_at||''),String(assignment.status).toLowerCase(),call.geo_approximate===true||['low','unmappable'].includes(String(call.geo_confidence||'').toLowerCase())||!hasCoordinates(call.latitude,call.longitude));
            if(fix){
              const latest=await db.User.get(user.id);
              const fresh=await db.CallAssignment.get(assignment.id);
              if(allowsGpsFix(await readGpsPrivacy(base44, user), privacyFixAt)&&latest&&(!latest.status_since||Date.parse(latest.status_since)<=deviceFixAt)&&!isDispatchDuty(latest)&&!isOutOfOffice(latest)&&['dispatched','enroute','en route'].includes(String(latest.status||'').toLowerCase())&&(!latest.current_call_id||String(latest.current_call_id)===String(call.id))&&fresh&&['pending','accepted','enroute'].includes(String(fresh.status||'').toLowerCase())&&!(fresh.status==='enroute'&&fix.status==='enroute')){
                const at=new Date(deviceFixAt).toISOString(),display=fix.status==='on_scene'?'On Scene':'Enroute';
                const patch={status:fix.status,...(!fresh.accepted_at?{accepted_at:at,acknowledgement_source:'verified_gps'}:{}),...(fix.approaching&&!fresh.enroute_at?{enroute_at:at}:{}),...(fix.status==='on_scene'&&!fresh.on_scene_at?{on_scene_at:at,arrival_source:'verified_gps'}:{})};
                const claim=await db.CallAssignment.updateMany({id:fresh.id,status:fresh.status},{$set:patch});
                const changed=Number(claim?.updated??0);
                if(changed>0){
                  const info=(String(call.incident||'Call for service')+' · '+String(call.location||'')).slice(0,500);
                  const state={status:display,current_call_id:call.id,current_call_info:info,status_since:at,last_updated:now};
                  await db.User.update(user.id,state).catch(e=>console.warn('Assignment saved; officer board sync delayed',String(e?.message||e)));
                  await db.ActiveOfficer.update(activeOfficer.id,{status:display,current_call_id:call.id,current_call_info:info,last_update:now}).catch(()=>null);
                  const units=await db.Unit.filter({user_id:user.id},'-last_update_at',20).catch(()=>[]);
                  await Promise.all(units.map(unit=>db.Unit.update(unit.id,{status:display,last_update_at:now,assigned_call_ids:[...new Set([...(unit.assigned_call_ids||[]),call.id])]}).catch(()=>null)));
                  const officerName=user.unit_number?'Unit '+user.unit_number:user.full_name||officerEmail;
                  const cadNumber=String(call.agency_cad_number||call.bps_reference||call.call_id||call.id);
                  const stages=[...(!fresh.accepted_at?['Acknowledged']:[]),...(fix.approaching&&!fresh.enroute_at?['Enroute']:[]),...(fix.status==='on_scene'?['On Scene']:[])];
                  for(const stage of stages)await db.CallStatusLog.create({call_id:call.id,incident_type:call.incident||'',location:call.location||'',old_status:call.status||'',new_status:stage,unit_id:user.id,unit_name:officerName,notes:'GPS verified '+stage+' at '+at+'; distance '+Math.round(fix.distance)+'m.',latitude,longitude,event_key:'call:'+call.id+':unit:'+user.id+':gps:'+stage+':'+fresh.assigned_at,event_type:stage==='Acknowledged'?'unit_acknowledged':stage==='Enroute'?'unit_enroute':'unit_on_scene',announcement_text:officerName+' '+stage+'. CAD number '+cadNumber+'.',announcement_priority:'normal',cad_number:cadNumber,triggering_action:'logLocation.verifiedResponseProgress',audio_enabled:stage===display,sensitive:false}).catch(()=>null);
                  // Seeing/responding to the assigned incident consumes its notification receipt,
                  // but does not close welfare requests or another officer's alert.
                  await db.Notification.updateMany({recipient_email:String(officerEmail).toLowerCase(),related_id:call.id,type:'call_assignment',source_name:'Automatic Property Dispatch',is_read:{$ne:true}},{$set:{is_read:true}}).catch(()=>null);
                  autoResponseProgress.push({call_id:String(call.id),status:display});
                  if(fix.status==='on_scene')autoSceneTransitions.push({call_id:String(call.id),distance_meters:Math.round(fix.distance)});
                }
              }
            }
          }
        }
      }catch(error){console.warn('GPS progression deferred',String(error?.message||error));}
    }

    // Persist movement history in the authenticated backend so browser
    // background throttling and client-side RLS cannot silently stop the trail.
    // One history stream per officer across tabs/devices: every 30 seconds
    // with an external receiver or movement, every 60 seconds for idle browser GPS.
    //
    // History must follow the SAME acceptance rule as the live marker. The live
    // map intentionally accepts coarse device/network coordinates when that is
    // all the browser can provide, so history cannot silently reject them with a
    // separate 5,000m accuracy ceiling. Accuracy is stored for downstream views
    // that need to distinguish precise from coarse points.
    //
    // A transient history read/write must also not turn a successful live GPS
    // update into a 500 response after ActiveOfficer was already updated. Retry
    // the history operation independently; the next 15-second GPS push remains a
    // natural recovery opportunity if the data service is temporarily unavailable.
    let historyRecorded = false;
    let historyError = '';
    const shouldRecordHistory = body.record_history !== false;
    if (shouldRecordHistory && acceptedForPosition && !liveLocationHidden && !hiddenAfterWrite && hasCoordinates(latitude, longitude)) {
      try {
        const historySessionId = String(body.time_entry_id || body.clock_in_time || `login-session:${activeOfficer.clock_in_time || now}`);
        const latestHistory = await withHistoryRetry(() => base44.asServiceRole.entities.LocationHistory.filter(
          { officer_email: officerEmail },
          '-timestamp',
          1,
        ));
        const latestAt = new Date(latestHistory?.[0]?.timestamp || latestHistory?.[0]?.created_date || 0).getTime();
        const latestIsUsable = Number.isFinite(latestAt) && latestAt <= receivedAt + 30000;
        const speedMph = normalizedSpeedMph(body.speed);
        const movedMeters = latestHistory?.[0]
          ? distanceMeters(latestHistory[0].latitude, latestHistory[0].longitude, latitude, longitude)
          : 0;
        const historyIntervalMs = externalCandidate || speedMph >= 5 || movedMeters >= 18 ? 30000 : 60000;
        if (!latestIsUsable || deviceFixAt - latestAt >= historyIntervalMs) {
          // Recheck on every write attempt, including after a throttled retry.
          const created = await withHistoryRetry(async () => {
            if (!allowsGpsFix(await readGpsPrivacy(base44, user), privacyFixAt)) return null;
            return base44.asServiceRole.entities.LocationHistory.create({
            time_entry_id: historySessionId,
            officer_email: officerEmail,
            officer_name: String(liveData.officer_name),
            // Never stamp an assigned property onto an unrelated GPS coordinate.
            location: `GPS ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
            latitude,
            longitude,
            timestamp: new Date(deviceFixAt).toISOString(),
            accuracy: acceptedAccuracy,
            speed: normalizedSpeedMph(body.speed),
            heading: finiteNumber(body.heading),
            gps_source: gpsSource,
            });
          });
          // If OFF was saved while the insert was in flight, remove only this
          // newly inserted point (never any existing historical records).
          if (created && canHideLiveLocation(user)) {
            let stillAllowed = false;
            try { stillAllowed = allowsGpsFix(await readGpsPrivacy(base44, user), privacyFixAt); } catch { /* fail closed */ }
            if (!stillAllowed && created.id) {
              await withHistoryRetry(() => base44.asServiceRole.entities.LocationHistory.delete(created.id));
            } else {
              historyRecorded = stillAllowed;
            }
          } else historyRecorded = Boolean(created);
        }
      } catch (error: any) {
        historyError = String(error?.message || error || 'Movement history write failed');
        console.warn(`[logLocation] movement history delayed for ${officerEmail}: ${historyError}`);
      }
    }

    console.log(`[logLocation] activeOfficer=${activeOfficer.id} user=${user.id} heartbeat=${heartbeatOnly} gps_received=${hasGps} gps_accepted=${acceptsGps} source=${gpsSource} device=${deviceId} best_source=${candidateOwnsBestSource} accuracy=${candidateAccuracy} existing_accuracy=${existingAccuracy} session_changed=${sessionChanged} jump_m=${Math.round(jumpDistance)} grossly_imprecise=${grosslyImpreciseFix} impossible_jump=${impossibleBrowserJump} history_requested=${shouldRecordHistory} history=${historyRecorded} history_error=${Boolean(historyError)}`);
    return Response.json({
      success: true,
      active_officer: activeOfficer,
      latitude: acceptedForPosition ? latitude : null,
      longitude: acceptedForPosition ? longitude : null,
      gps_accepted: acceptedForPosition && !hiddenAfterWrite,
      live_location_hidden: hiddenAfterWrite,
      gps_candidate_only: false,
      gps_rejected_reason: grosslyImpreciseFix ? 'accuracy_too_low' : impossibleBrowserJump ? 'impossible_jump' : (!candidateOwnsBestSource && hasGps ? 'better_device_fix_active' : null),
      gps_updated_at: acceptedForPosition ? new Date(deviceFixAt).toISOString() : activeOfficer.gps_updated_at || null,
      last_updated: now,
      history_recorded: historyRecorded,
      history_error: historyError || null,
      auto_on_scene: autoSceneTransitions,
      auto_response_progress: autoResponseProgress,
    });
  } catch (error: any) {
    console.error('Error logging location:', error);
    return Response.json({ error: error?.message || 'Unable to update live location' }, { status: isRateLimitError(error)?429:500,headers:isRateLimitError(error)?{'Retry-After':String(Math.max(1,Math.ceil(rateLimitWaitMillis(error)/1000)))}:{} });
  }
});