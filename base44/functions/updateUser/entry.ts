import {derivePrivateRecordGrants} from '../../shared/businessRolePolicy.ts';
const __portalAppIdentity=(user)=>user&&String(user.id)==='6a72bbee2842d6338cbae513'&&String(user.rank).toLowerCase()==='support staff'?{...user,role:'user',additional_roles:['support'],is_supervisor:false,dispatch_role:'',ps_role:'none'}:user;
import { notifyPlatoonChange } from './notifyPlatoonChange.ts';
import { isClientIdentity, clientOperationalPatch } from './clientAccountPolicy.ts';
import { synchronizeOfficerIdentity } from './synchronizeOfficerIdentity.ts';
import { normalizeRank, PAY_RANGES, RANK_SERIES, nextUnitNumber } from './rankPolicy.ts';
import { reconcileAbsences } from './absenceLifecycle.ts';
import { createClientFromRequest } from 'npm:@base44/sdk';
import { autoReportingSelection, reportingFields, syncPersonnelReporting } from './autoReporting.ts';
const __portalReauthAfter = '2026-11-01T22:38:04.000Z';
async function __portalLoginIsCurrent(request,sdk,user){
 try{
  if(!user||user.disabled||(user.termination_date&&Date.parse(user.termination_date)<=Date.now())||['suspended','denied','terminated'].includes(String(user.account_status||'').toLowerCase())||['suspended','terminated'].includes(String(user.employment_status||'').toLowerCase()))return false;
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
    if ((!__portalCaller && !__portalService) || (__portalCaller && ((__portalCaller.additional_roles||[]).includes('visitor') || __portalCaller.disabled || (__portalCaller.termination_date&&Date.parse(__portalCaller.termination_date)<=Date.now()) || String(__portalCaller.employment_status||'').toLowerCase()==='terminated' || (!__portalCaller.is_service && __portalCaller.role!=='admin' && !(__portalCaller.additional_roles||[]).length && !['investigator','reviewer'].includes(__portalCaller.ps_role))))) return Response.json({error:'Approved portal access required'},{status:403});
    base44.auth.me = async () => __portalCaller;

        
        const user = await base44.auth.me().then(__portalAppIdentity).then(__limitFullAccess);
        const roles = new Set((user?.additional_roles || []).map((role: string) => String(role).toLowerCase()));
        if (!user || (user.role !== 'admin' && !roles.has('full_access') && !roles.has('hr') && !roles.has('trainer'))) {
            return Response.json({ error: 'Unauthorized - account management access required' }, { status: 401 });
        }

        const { userId, updates } = await req.json();
        
        if (!userId || !updates) {
            return Response.json({ error: 'userId and updates required' }, { status: 400 });
        }

        console.log('📝 Updating user:', userId);
        // Never log submitted profile fields or sensitive identification details.

        // Update the user's profile using asServiceRole
        const target = await base44.asServiceRole.entities.User.get(userId).catch(()=>null);
        // Directory-wide comparisons are needed only when rank, unit, officer,
        // or reporting assignments change. Routine edits must not consume a
        // 1,000-user entity_list request.
        if (!target) return Response.json({ error: 'User not found' }, { status: 404 });
        // Base44 rejects even an unchanged 'role' key on its app owner's record.
        // Do not submit unchanged account fields, and never bypass owner protection.
        if (updates.role !== undefined && updates.role === target.role) delete updates.role;
        if (String(userId)==='6a72bbee2842d6338cbae513' && updates.role !== undefined) return Response.json({error:'Base44 protects the app owner’s administrator account type. Save other profile fields without changing the account type.',code:'OWNER_ROLE_PROTECTED'},{status:400});
        const needsRoster = ['rank','unit_number','badge_number','additional_roles','platoon','division','subdivision','substation','supervisor_id','is_supervisor'].some(field => updates[field] !== undefined);
        const targetUsers = needsRoster ? await base44.asServiceRole.entities.User.list(undefined,1000) : [target];
        const permissionFields = ['role','additional_roles','ps_role','portal_approved','dispatch_role'];
        const changedPermissions = permissionFields.filter(field => updates[field] !== undefined && (field === 'dispatch_role' ? (updates[field]===true)!==(target[field]===true) : field === 'additional_roles' ? JSON.stringify([...(updates[field] || [])].map(String).sort()) !== JSON.stringify([...(target[field] || [])].map(String).sort()) : JSON.stringify(updates[field] ?? null) !== JSON.stringify(target[field] ?? null)));
        if (changedPermissions.length && user.id !== '6ae7d733d4b1a647cd3e6f38') return Response.json({error:'Account role changes are restricted to Colonel Hiers.'},{status:403});
        if(user.id !== '6ae7d733d4b1a647cd3e6f38') for(const field of permissionFields)delete updates[field];
        if(updates.dispatch_role!==undefined&&typeof updates.dispatch_role!=='boolean')return Response.json({error:'Dispatch role must be true or false'},{status:400});
        if(updates.dispatch_role===true&&['client','student','visitor'].some(r=>r===String(target.user_type||'').toLowerCase()||(updates.additional_roles||target.additional_roles||[]).includes(r)))return Response.json({error:'Dispatch access requires a staff account'},{status:403});
        if(updates.additional_roles!==undefined){
            if(!Array.isArray(updates.additional_roles))return Response.json({error:'Additional roles must be an array'},{status:400});
            updates.additional_roles=[...new Set(updates.additional_roles.map((r:any)=>String(r).trim().toLowerCase()))];
            if(updates.additional_roles.includes('full_access')&&userId!=='6ae7d733d4b1a647cd3e6f38')return Response.json({error:'Full Access is reserved for Colonel Hiers.'},{status:403});
        }
        if(updates.ps_role!==undefined&&!['none','investigator','reviewer'].includes(updates.ps_role))return Response.json({error:'Choose a valid IA permission level'},{status:400});
        if(updates.additional_roles===undefined&&updates.ps_role!==undefined){
            updates.additional_roles=(target.additional_roles||[]).filter((r:any)=>r!=='ia'&&(r!=='full_access'||userId==='6ae7d733d4b1a647cd3e6f38'));
            if(updates.ps_role!=='none')updates.additional_roles.push('ia');
        }
        if(updates.additional_roles!==undefined)updates.ps_role=updates.additional_roles.includes('ia')?(updates.ps_role==='reviewer'||updates.ps_role===undefined&&target.ps_role==='reviewer'?'reviewer':'investigator'):'none';
        if((updates.additional_roles||target.additional_roles||[]).includes('ia')&&['client','student','visitor'].some(r=>(updates.additional_roles||target.additional_roles||[]).includes(r)||target.user_type===r))return Response.json({error:'IA access requires a staff account.'},{status:403});
        const targetRoles = new Set((target.additional_roles || []).map((role: string) => String(role).toLowerCase()));
        const isSystemManager = user.role === 'admin' || roles.has('full_access');
        const internalEmployeeRoles = ['cad_access','dispatch','dispatcher','officer','supervisor','hr','accounting','trainer','support_staff'];
        const isInternalEmployee = target.role === 'admin' || internalEmployeeRoles.some(role => targetRoles.has(role)) || ['support staff', 'human resources'].includes(String(target.rank || '').toLowerCase());
        const targetIsClient = targetRoles.has('client') || [target.rank,target.user_type,target.account_type,target.portal_type].some(value => String(value || '').trim().toLowerCase() === 'client');
        if (!isSystemManager && roles.has('hr') && targetIsClient) return Response.json({error:'Client accounts are managed by administrators'},{status:403});
        if (!isSystemManager && roles.has('hr') && !isInternalEmployee) return Response.json({ error: 'HR can manage company employee accounts only' }, { status: 403 });
        if (!isSystemManager && roles.has('trainer') && !targetRoles.has('student')) return Response.json({ error: 'Trainer can manage student accounts only' }, { status: 403 });
        if (!isSystemManager && updates.role !== undefined) return Response.json({ error: 'Only Admin or Full Access can change system administrator status' }, { status: 403 });
        if (!isSystemManager && updates.additional_roles !== undefined) {
            return Response.json({ error: 'Only Admin or Full Access can change account roles' }, { status: 403 });
        }
        // Trainers manage student education records, never payroll, employment,
        // officer access, or personal identity verification data.
        if (!isSystemManager && roles.has('trainer')) {
            const allowed = new Set(['first_name','last_name','full_name','date_of_birth','dcjs_number','dcjs_expiration','firearm_expiration','officer_certifications']);
            const forbidden = Object.keys(updates || {}).filter(field => !allowed.has(field));
            if (forbidden.length) return Response.json({ error: 'Trainer updates are limited to student training and course identity fields' }, { status: 403 });
        }

        const oooFields = ['out_of_office','out_of_office_start','out_of_office_return'];
        if (oooFields.some(field => updates[field] !== undefined)) {
          if (!isSystemManager) return Response.json({error:'Only administrators can set out of office'},{status:403});
          const merged = {...target,...updates};
          if (typeof merged.out_of_office !== 'boolean') return Response.json({error:'Out of office must be true or false'},{status:400});
          if (merged.out_of_office && (!Number.isFinite(Date.parse(merged.out_of_office_start)) || !Number.isFinite(Date.parse(merged.out_of_office_return)) || Date.parse(merged.out_of_office_return) <= Date.parse(merged.out_of_office_start))) return Response.json({error:'Return must be after the start date and time'},{status:400});
        }
        if (['investigator','reviewer'].includes(updates.ps_role) && (target.additional_roles||[]).some(r=>['visitor','student','client'].includes(r))) return Response.json({error:'Professional Standards access requires a staff account, not a student, client or visitor account.'},{status:403});
        if(updates.account_status!==undefined&&!isSystemManager)return Response.json({error:'Only administrators can change account approval status'},{status:403});
        if (updates.ps_role !== undefined && (!isSystemManager || !['none','investigator','reviewer'].includes(updates.ps_role))) return Response.json({error:'Only administrators may assign a valid Professional Standards role'},{status:403});
        if (updates.portal_approved !== undefined) delete updates.portal_approved;
        const updatePayload: Record<string, unknown> = {};
        if (oooFields.some(field => updates[field] !== undefined)) updatePayload.out_of_office_source='manual';
        const fields = ['account_status','ps_role','portal_approved','out_of_office','out_of_office_start','out_of_office_return','first_name','last_name','full_name','email','mobile_phone','rank','unit_number','badge_number','division','subdivision','substation','assigned_location','assigned_locations','assigned_sites','dispatch_role','is_supervisor','show_on_map','role','status','additional_roles','platoon','oversight_platoon','supervisor_id','supervisor_email','supervisor_name','next_level_supervisor_id','next_level_supervisor_email','next_level_supervisor_name','ssn','date_of_birth','address','city','state','zip','hire_date','termination_date','employment_status','hourly_rate','overtime_rate_override','holiday_rate_override','work_state','dcjs_number','dcjs_expiration','firearm_expiration','drivers_license_number','drivers_license_state','drivers_license_expiration','emergency_contact_name','emergency_contact_relationship','emergency_contact_phone','profile_photo_url','profile_photo_original_url','officer_certifications'];
        for (const f of fields) {
            if (updates[f] !== undefined) updatePayload[f] = updates[f];
        }

        // A replacement portrait must never retain the previous original as a fallback.
        if (updates.profile_photo_url !== undefined) {
          updatePayload.profile_photo_original_url = updates.profile_photo_original_url || updates.profile_photo_url || '';
        }

        // Maintain the Region -> Division -> Substation chain. Senior command
        // (Lieutenant and above) is division/platoon oversight only; lower
        // field ranks may receive a direct substation posting.
        const seniorRanks = ['colonel','lt colonel','lieutenant colonel','major','captain','lieutenant'];
        const targetRank = String(updatePayload.rank || target.rank || '').trim().toLowerCase();
        const regionChanged = updatePayload.division !== undefined && String(updatePayload.division||'').trim().toLowerCase() !== String(target.division||'').trim().toLowerCase();
        // A regional move is an atomic posting change. A legacy employee editor
        // that submits only a region must never retain the previous region's
        // Platoon or substation. The explicit assignment editor supplies each.
        if (regionChanged) {
          if (updatePayload.subdivision === undefined) updatePayload.subdivision = '';
          if (updatePayload.substation === undefined) updatePayload.substation = '';
          if (updatePayload.platoon === undefined) updatePayload.platoon = '';
        }
        if (updatePayload.subdivision !== undefined && String(updatePayload.subdivision||'') !== String(target.subdivision||'') && updatePayload.substation === undefined) updatePayload.substation = '';
        if (seniorRanks.includes(targetRank)) updatePayload.substation = '';
        if (updatePayload.division === '' || updatePayload.subdivision === '') updatePayload.substation = '';
        if (updatePayload.division === '') updatePayload.subdivision = '';

        // Company command is a company-wide reporting tier, never a Platoon.
        // Regional platoons are independent of Command and can be created in
        // Company Structure; an administrator may only assign an existing
        // regional platoon (or retain a legacy current assignment).
        const companyRanks = ['colonel','lt colonel','lieutenant colonel','major'];
        if (companyRanks.includes(targetRank)) {
          updatePayload.platoon = 'Command';
          updatePayload.oversight_platoon = '';
        } else if (updatePayload.platoon === 'Command') {
          return Response.json({error:'Only Colonel, Lieutenant Colonel, and Major may have the Company Command assignment.'},{status:400});
        } else if (updatePayload.oversight_platoon !== undefined && String(updatePayload.oversight_platoon).trim()) {
          return Response.json({error:'Company Command cannot be assigned Platoon oversight; assign officers directly to a regional Platoon.'},{status:400});
        }
        if (updatePayload.platoon !== undefined && updatePayload.platoon !== '' && updatePayload.platoon !== 'Command') {
          const chosen = String(updatePayload.platoon).trim();
          const region = String(updatePayload.division ?? target.division ?? '').trim();
          if (!region) return Response.json({error:'Assign a Region before selecting a Platoon'},{status:400});
          const configured = await base44.asServiceRole.entities.CompanyPlatoon.filter({region},'-created_date',1000).catch(()=>[]);
          const valid = (configured||[]).some((row:any)=>String(row.name||'').toLowerCase()===chosen.toLowerCase()&&row.active!==false);
          const legacy = chosen===String(target.platoon||'').trim() && region===String(target.division||'').trim();
          if (!valid && !legacy) return Response.json({error:'Create this Platoon under the selected Region in Company Structure before assigning officers.'},{status:409});
        }
        if (updatePayload.role !== undefined && !['user', 'admin'].includes(String(updatePayload.role))) {
            return Response.json({ error: 'Role must be user or admin' }, { status: 400 });
        }
        if (updatePayload.additional_roles !== undefined && !Array.isArray(updatePayload.additional_roles)) {
            return Response.json({ error: 'additional_roles must be an array' }, { status: 400 });
        }

        // Personnel assignment policy: badge is permanent on first Officer grant;
        // rank changes allocate within the configured rank series and reset rank pay.
        const oldRoles = new Set((target.additional_roles || []).map((v:any)=>String(v).toLowerCase()));
        const newRoles = new Set((Array.isArray(updatePayload.additional_roles) ? updatePayload.additional_roles : target.additional_roles || []).map((v:any)=>String(v).toLowerCase()));
        const officerNow = newRoles.has('officer');
        const officerNewlyGranted = officerNow && !oldRoles.has('officer');
        const operational = officerNow || newRoles.has('cad_access') || newRoles.has('supervisor');
        const rank = normalizeRank(updatePayload.rank || target.rank || 'Officer');
        const rankChanged = normalizeRank(target.rank) !== rank;
        if (updatePayload.rank !== undefined) updatePayload.rank = rank;
        if (operational) {
          if (!String(updatePayload.rank || target.rank || '').trim()) updatePayload.rank = rank;
          const payRange = PAY_RANGES[rank];
          if (payRange && (rankChanged || officerNewlyGranted)) {
            const requested = Number(updatePayload.hourly_rate);
            const intentionalRate = updatePayload.hourly_rate !== undefined && Number.isFinite(requested) && requested !== Number(target.hourly_rate);
            updatePayload.hourly_rate = intentionalRate ? Math.min(payRange.max, Math.max(payRange.min, requested)) : payRange.min;
          } else if (payRange && updatePayload.hourly_rate !== undefined) {
            const requested = Number(updatePayload.hourly_rate);
            if (!Number.isFinite(requested) || requested < 0) return Response.json({error:'Hourly rate must be a non-negative number'},{status:400});
            updatePayload.hourly_rate = Math.max(payRange.min, requested);
          }
          const reserved:Record<string,string> = {
            '6ae7d733d4b1a647cd3e6f38':'4001', // Colonel Hiers
            '6a406e7f5968db44ad597d61':'4002', // Lt Colonel Sherrill
            '6ac889ba810b2036456a6d24':'4003', // Lt Colonel Jones
            '6ad1a4589148f235c2c15623':'4004', // Sergeant Robinson
            '6ad1ab9d4b2e4e06c9916653':'4005', // Lieutenant Cook
          };
          const originalBadge = String(target.badge_number || '').trim();
          const usedBadges = new Set((targetUsers || []).filter((person:any)=>person.id !== userId).map((person:any)=>String(person.badge_number || '').trim()).filter(Boolean));
          if (reserved[userId]) {
            // Explicit one-time migration of the five founding badge identities.
            if (usedBadges.has(reserved[userId])) return Response.json({error:`Reserved badge ${reserved[userId]} is already assigned to another employee`},{status:409});
            updatePayload.badge_number = reserved[userId];
          } else if (originalBadge) {
            // All other issued badge numbers are immutable, including on promotion.
            updatePayload.badge_number = originalBadge;
          } else if (officerNewlyGranted) {
            const issued = (targetUsers || []).map((person:any)=>Number(String(person.badge_number || '').trim())).filter((n:number)=>Number.isSafeInteger(n) && n >= 4001);
            let next = Math.max(4005,...issued) + 1;
            while (usedBadges.has(String(next))) next++;
            updatePayload.badge_number = String(next);
          }
          const series = RANK_SERIES[rank];
          const oldUnit = Number(target.unit_number);
          const repairUnit = updates.rank !== undefined && series && (!Number.isSafeInteger(oldUnit) || oldUnit < series.start || oldUnit > series.end);
          if (rankChanged || repairUnit || (officerNewlyGranted && !String(target.unit_number || '').trim())) {
            try { updatePayload.unit_number = nextUnitNumber(rank, targetUsers, userId); }
            catch (error) { return Response.json({error:error.message},{status:409}); }
          } else if (String(target.unit_number || '').trim()) {
            updatePayload.unit_number = target.unit_number;
          }
        }
        // The hierarchy is automatic: an officer reports to the nearest
        // higher rank within their own Region and Platoon. When multiple
        // candidates share that rank, prefer local coverage, then balance
        // existing reports and use badge number for a stable tie-breaker.
        const reportingChanges=['rank','platoon','division','subdivision','substation','supervisor_id','supervisor_email','supervisor_name','next_level_supervisor_id'];
        if ((isSystemManager||roles.has('hr')) && reportingChanges.some(field=>updates[field]!==undefined)) {
          const merged={...target,...updatePayload};
          if (!companyRanks.includes(String(merged.rank||'').trim().toLowerCase())) {
            Object.assign(updatePayload,reportingFields(autoReportingSelection(merged,targetUsers)));
          }
        }
        const mergedAccount={...target,...updatePayload};
        // Changing Admin ↔ User must not silently move an existing approved
        // employee to Pending. Onboarding status is a separate operation.
        const accountTypeOnly = updates.role !== undefined && updates.additional_roles === undefined && updates.ps_role === undefined;
        if (accountTypeOnly) {
          if (updates.role === 'admin') {
            updatePayload.portal_approved = true;
            updatePayload.account_status = 'approved';
          } else if (target.account_status === 'approved' || target.portal_approved === true || target.role === 'admin') {
            updatePayload.portal_approved = true;
            updatePayload.account_status = 'approved';
          }
        } else if (updates.additional_roles !== undefined || updates.ps_role !== undefined) {
          updatePayload.portal_approved = mergedAccount.role === 'admin' || (mergedAccount.additional_roles || []).length > 0 || ['investigator','reviewer'].includes(mergedAccount.ps_role);
          updatePayload.account_status = updatePayload.portal_approved ? 'approved' : 'pending';
        }
        if(isClientIdentity(mergedAccount)&&updatePayload.role==='admin')return Response.json({error:'Client accounts cannot be granted administrator access from the client profile.'},{status:400});
        Object.assign(updatePayload,clientOperationalPatch(mergedAccount));
        // A nonessential IA audit write must not block account role changes.
        // Permanent user audit is recorded after the verified write below.
        if(updates.ps_role!==undefined||updates.additional_roles!==undefined||updates.role!==undefined){
          try { await base44.asServiceRole.entities.PSAudit.create({actor_id:user.id,actor_name:user.email,action:'account_permission_change_requested',details:JSON.stringify({user_id:userId,ps_role:updatePayload.ps_role,additional_roles:updatePayload.additional_roles,role:updatePayload.role})}); }
          catch (error) { console.warn('Role change intake audit delayed:',String(error?.message||error)); }
        }
        // Every actual profile change gets an attributable event. Retain safe
        // old/new values for operational fields, but redact sensitive fields.
        const comparable=(v:any)=>v===''||v==null?null:v;
        const equalField=(field:string,a:any,b:any)=>{
          if(['hourly_rate','overtime_rate_override','holiday_rate_override'].includes(field)&&a!=null&&b!=null&&a!==''&&b!=='')return Number(a)===Number(b);
          if(field==='additional_roles'&&Array.isArray(a)&&Array.isArray(b))return JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
          return JSON.stringify(comparable(a))===JSON.stringify(comparable(b));
        };
        Object.assign(updatePayload,derivePrivateRecordGrants({...target,...updatePayload}));
        const auditFields = Object.keys(updatePayload).filter(field => !equalField(field,target[field],updatePayload[field]));
        const writePayload=Object.fromEntries(auditFields.map(field=>[field,updatePayload[field]]));
        // Changing the system role should not require unrelated personnel,
        // platoon or identity synchronization to succeed. Return a specific
        // error when the platform itself rejects the role write.
        try { if(auditFields.length)await base44.asServiceRole.entities.User.update(userId, writePayload); }
        catch (error) {
          const detail=String(error?.response?.data?.error||error?.response?.data?.message||error?.message||'User service unavailable');
          const status=Number(error?.response?.status||error?.status||0);
          console.error('User profile write rejected', {userId,fields:Object.keys(updatePayload),status,detail});
          return Response.json({error: updatePayload.role!==undefined?'Unable to change account type. '+detail:'Unable to save account changes. '+detail,code:'USER_WRITE_FAILED'}, {status:[400,401,403,404,409,422,429].includes(status)?status:503});
        }
        const privateField = (field:string) => /ssn|social|bank|tax|routing|account_number|password|token|credential|secret|date_of_birth|drivers_license_number|address|mobile_phone|emergency_contact|photo|cert_file|signature|file_url|document_url/i.test(field);
        const safeAuditValue = (field:string,value:any) => privateField(field) ? (value?'[confidential value recorded in employee file]':'[no value]') : JSON.stringify(value??null).slice(0,700);
        const now=new Date().toISOString();
        let auditFailures=0;
        for(const field of auditFields){
          try{
            await base44.asServiceRole.entities.AuditLog.create({
              entity_type:'User',entity_id:userId,
              action:['employment_status','termination_date','account_status','role','ps_role','additional_roles','dispatch_role'].includes(field)?'status_change':'update',
              field_changed:field,actor_id:user.id,actor_name:String(user.email||''),
              before_value:safeAuditValue(field,target[field]),after_value:safeAuditValue(field,updatePayload[field]),
              timestamp:now,description:`Employee profile change: ${field}`,
            });
          }catch(error){auditFailures++;console.error('Personnel audit event could not be saved:',field,String(error));}
        }
        if(auditFailures)console.error(`${auditFailures} personnel audit events require reconciliation for account ${userId}`);
        // Confirm edits to identity/contact/onboarding fields reached persistent User.
        // A successful SDK call alone is not proof that every field was retained.
        const verifiedFields = ['role','ps_role','additional_roles','dispatch_role',...auditFields.filter(field=>!['role','ps_role','additional_roles','dispatch_role'].includes(field))].filter(field=>Object.prototype.hasOwnProperty.call(writePayload,field));
        let verifiedUser = await base44.asServiceRole.entities.User.get(userId);
        let missingWrites = verifiedFields.filter(field => !equalField(field,verifiedUser?.[field],writePayload[field]));
        // The user service may briefly return the previous record after writes.
        for(let attempt=0;missingWrites.length&&attempt<2;attempt++){
          await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
          verifiedUser=await base44.asServiceRole.entities.User.get(userId);
          missingWrites=verifiedFields.filter(field=>!equalField(field,verifiedUser?.[field],writePayload[field]));
        }
        if (missingWrites.length) return Response.json({ error: 'Account data was not confirmed saved: ' + missingWrites.join(', '), unsaved_fields: missingWrites }, { status: 503 });
        const warnings:string[]=[];
        try { await notifyPlatoonChange(base44.asServiceRole.entities, target, verifiedUser); }
        catch (error) { warnings.push('Assignment saved, but reassignment notification needs retry.'); }
        // Role-only changes do not alter an officer's identity or command
        // hierarchy, so skip expensive officer/dispatch sync reads entirely.
        const identityChanged = ['rank','unit_number','badge_number','email','first_name','last_name','profile_photo_url','additional_roles'].some(field=>auditFields.includes(field));
        if(identityChanged) {
          try { warnings.push(...await synchronizeOfficerIdentity(base44.asServiceRole.entities, { ...target, ...verifiedUser, id:userId }, target)); }
          catch(error) { warnings.push('Identity synchronization needs retry.'); }
        }
        if ((isSystemManager||roles.has('hr')) && [...reportingChanges,'employment_status','termination_date','additional_roles'].some(field=>auditFields.includes(field))){
          try{await syncPersonnelReporting(base44.asServiceRole.entities,target,verifiedUser);}
          catch(error){warnings.push('Reporting synchronization needs review: '+String(error?.message||error));}
        }

        // On the first admin approval of an officer, create an actionable
        // certification review for trainers without changing employee roles.
        const approvedRoles = Array.isArray(updatePayload.additional_roles) ? updatePayload.additional_roles.map((item:any) => String(item).toLowerCase()) : [];
        const officerJustApproved = isSystemManager && !targetRoles.has('officer') && approvedRoles.includes('officer');
        if (officerJustApproved) {
          try {
            const approvedOfficer = { ...target, ...updatePayload };
            const officerName = [approvedOfficer.first_name, approvedOfficer.last_name].filter(Boolean).join(' ').trim() || approvedOfficer.full_name || approvedOfficer.email || `Account ${userId}`;
            const trainers = (targetUsers || []).filter((person:any) => (person.additional_roles || []).includes('trainer'));
            const pending = await base44.asServiceRole.entities.Task.filter({ related_id: userId, related_type: 'general' }, '-created_date', 30);
            for (const trainer of trainers) {
              if (!trainer.id || (pending || []).some((task:any) => task.assigned_to === trainer.id && task.status !== 'completed')) continue;
              await base44.asServiceRole.entities.Task.create({
                title: 'Review new officer certifications',
                description: `Verify credentials, DCJS registration, firearm qualifications, expiration dates, and supporting files for ${officerName} (${approvedOfficer.email || userId}).`,
                status: 'open', priority: 'high', assigned_to: trainer.id,
                assigned_name: [trainer.first_name, trainer.last_name].filter(Boolean).join(' ').trim() || trainer.full_name || trainer.email || `Account ${trainer.id}`,
                related_type: 'general', related_id: userId,
                related_name: officerName,
              });
            }
          } catch (reviewError) {
            console.warn('Officer approved; trainer certification task creation needs retry', reviewError?.message);
          }
        }

        let coverage=null;
        if(oooFields.some(field=>updates[field]!==undefined)) {
          try { coverage=await reconcileAbsences(base44.asServiceRole.entities); }
          catch(error) { warnings.push('Out-of-office coverage synchronization needs retry.'); }
        }
        console.log('✅ User updated successfully');
        
        return Response.json({
            success: true,
            message: 'User updated successfully',
            warnings,
            coverage,
            user: {id:userId, rank:updatePayload.rank || target.rank, unit_number:updatePayload.unit_number ?? target.unit_number, hourly_rate:updatePayload.hourly_rate ?? target.hourly_rate}
        });
        
    } catch (error) {
        console.error('Error updating user:', error);
        return Response.json({
            error: 'Account update failed: '+String(error?.message||'Unexpected server error').slice(0,300),
            code:'ACCOUNT_UPDATE_FAILED'
        }, { status: 503 });
    }
});