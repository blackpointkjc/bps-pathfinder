import {createClientFromRequest} from 'npm:@base44/sdk';
import {portalSessionState} from '../../shared/portalLoginGuard.ts';
import {canManageDispatchDuty,hasDispatchRole,hasActiveFieldAssignments,linkedDutyRows} from '../../shared/dispatchDuty.ts';
import {isOutOfOffice} from '../updateOfficerStatus/absencePolicy.ts';
const view=(u:any)=>({id:u.id,email:u.email,rank:u.rank,last_name:u.last_name,full_name:u.full_name,unit_number:u.unit_number,status:u.status,status_since:u.status_since||u.last_updated,dispatch_duty_active:u.dispatch_duty_active===true||String(u.status||'').toLowerCase()==='dispatch',dispatch_duty_locked:u.dispatch_duty_locked===true,field_role:[u.role,...(u.additional_roles||[])].some((r:any)=>String(r).toLowerCase()==='officer')});
Deno.serve(async(req)=>{
 try{
  const api=createClientFromRequest(req), raw=await api.auth.me().catch(()=>null);
  if(!raw||raw.is_service)return Response.json({error:'Sign in required'},{status:401});
  const session=await portalSessionState(req,api,raw);
  if(session.state!=='current')return Response.json({error:'Unable to verify your Pathfinder session'},{status:session.state==='unknown'?503:401});
  const db=api.asServiceRole.entities, actor=await db.User.get(raw.id);
  if(String(actor.id)==='6a72bbee2842d6338cbae513'&&String(actor.rank).toLowerCase()==='support staff'||!canManageDispatchDuty(actor))return Response.json({error:'Supervisor permission required'},{status:403});
  const body=await req.json(), action=body.action;
  const sameTenant=(u:any)=>String(actor.tenant_id||'')===String(u.tenant_id||'');
  if(action==='list'){
   const all=await db.User.list('-updated_date',1000);
   return Response.json({users:all.filter((u:any)=>sameTenant(u)&&(hasDispatchRole(u)||u.dispatch_duty_active===true)).map(view)});
  }
  if(!['assign','release'].includes(action)||!body.officer_id)return Response.json({error:'Choose an eligible person and action'},{status:400});
  const target=await db.User.get(String(body.officer_id));
  if(!target||!sameTenant(target))return Response.json({error:'Person not found'},{status:404});
  if(action==='assign'&&!hasDispatchRole(target))return Response.json({error:'This person does not have the dispatch role'},{status:403});
  if(action==='release'&&!view(target).dispatch_duty_active)return Response.json({success:true,user:view(target)});
  const assign=action==='assign';
  if(assign&&await hasActiveFieldAssignments(db,target))return Response.json({error:'Clear or transfer active field calls before assigning this person to dispatch duty.'},{status:409});
  const {units,sessions}=await linkedDutyRows(db,target);
  const now=new Date().toISOString();
  let status='Dispatch';
  if(!assign){
   const [clock,overrides]=await Promise.all([db.TimeEntry.filter({officer_email:target.email,archived:{$ne:true},$or:[{clock_out:null},{clock_out:''},{clock_out:{$exists:false}}]},'-clock_in',1),db.OfficerStatusOverride.filter({officer_id:target.id,active:true,forced_out_of_service:true},'-forced_at',1)]);
   status=clock.length&&!overrides.length&&!isOutOfOffice(target)&&view(target).field_role?'Available':'Out of Service';
  }
  const patch={dispatch_duty_active:assign,dispatch_duty_locked:assign,dispatch_duty_assigned_by:actor.id,dispatch_duty_at:now,status,status_since:now,last_updated:now,current_call_id:'',current_call_info:''};
  const saved=await db.User.update(target.id,patch);
  const results=await Promise.allSettled([...units.map((u:any)=>db.Unit.update(u.id,{status,last_update_at:now})),...sessions.map((a:any)=>db.ActiveOfficer.update(a.id,{status,dispatch_duty_active:assign,last_update:now,current_call_id:'',current_call_info:'',show_lights:false}))]);
  const syncPending=results.some(r=>r.status==='rejected');
  await db.Notification.create({recipient_email:target.email,type:'system_issue',title:assign?'Dispatch duty assigned':'Dispatch duty released',message:assign?'A supervisor assigned you to dispatch duty. You are excluded from field assignments until released.':'A supervisor released your dispatch duty.',source_name:'Dispatch Duty',is_read:false,priority:'normal'}).catch(()=>null);
  return Response.json({success:true,user:view({...target,...saved,...patch}),sync_pending:syncPending});
 }catch(error:any){console.error('Dispatch duty management failed',error?.message);return Response.json({error:'Unable to verify or save dispatch duty. Retry shortly.'},{status:503});}
});
