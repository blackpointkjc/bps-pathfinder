import {createClientFromRequest} from 'npm:@base44/sdk';
import {isScheduledPlatformJob} from '../../shared/scheduledPlatformJob.ts';
import {easternDate,addDays,stamp,publishedShift,verifySchedule,siteKey} from '../../shared/qrScheduleVerification.ts';
import {findQRPerson,qrPersonnelLabel} from '../../shared/qrPersonnelDisplay.ts';
import {portalSessionState} from '../../shared/portalLoginGuard.ts';

async function pageAll(entity,query,sort){
 const out=[];for(let offset=0;offset<10000;offset+=500){const rows=await entity.filter(query,sort,500,offset);out.push(...rows);if(rows.length<500)return out;}
 throw Error('Verification data exceeds safe pagination limit');
}
Deno.serve(async(req)=>{
 try{
  const sdk=createClientFromRequest(req),body=await req.json().catch(()=>({})),user=await sdk.auth.me().catch(()=>null);
  const scheduled=isScheduledPlatformJob(user,body);
  if(!scheduled){if(!user||user.role!=='admin'||user.disabled||user.termination_date||['suspended','terminated','denied'].includes(String(user.account_status||'').toLowerCase()))return Response.json({error:'Administrator access required'},{status:403});const session=await portalSessionState(req,sdk,user);if(session.state!=='current')return Response.json({error:'Please sign in again'},{status:401});}
  const db=sdk.asServiceRole.entities,now=Date.now(),today=easternDate(now);
  if(body.action==='review'){
   if(scheduled)return Response.json({error:'Manual review only'},{status:403});
   const report=await db.QRPatrolReport.get(String(body.report_id||'')).catch(()=>null);
   if(!report?.schedule_id)return Response.json({error:'Verification report not found'},{status:404});
   const disposition=String(body.disposition||''),notes=String(body.notes||'').trim().slice(0,4000);
   if(!['unreviewed','verified','excused','follow_up'].includes(disposition)||!notes)return Response.json({error:'Select a disposition and enter review notes'},{status:400});
   const event={disposition,notes,by:user.email,by_display:qrPersonnelLabel(user),at:new Date().toISOString()};
   const saved=await db.QRPatrolReport.update(report.id,{review_disposition:disposition,review_notes:notes,reviewed_by:user.email,reviewed_at:event.at,review_history:[...(report.review_history||[]),event],report_status:disposition==='unreviewed'?(stamp(report.shift_end)<=now?'complete':'draft'):'reviewed'});
   return Response.json({success:true,report:saved});
  }
  const date=scheduled?today:String(body.date||today);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today)return Response.json({error:'Choose a valid current or past date'},{status:400});
  const days=[addDays(date,-1),date],from=addDays(date,-2),to=addDays(date,2);
  const [schedule,statuses,rules,checkpoints,scans,entries,reports,locations,alertRules,users]=await Promise.all([
   pageAll(db.Schedule,{shift_date:{$in:days}},'shift_date'),pageAll(db.ScheduleWeekStatus,{week_start_date:{$lte:date},week_end_date:{$gte:days[0]}},'-week_start_date'),
   pageAll(db.JobDutyRule,{},'-updated_date'),pageAll(db.QRCheckpoint,{},'property_site'),pageAll(db.QRScanEvent,{scanned_date:{$gte:from,$lte:to}},'-scanned_at'),pageAll(db.TimeEntry,{clock_in:{$gte:from+'T00:00:00Z',$lte:to+'T23:59:59Z'}},'-clock_in'),
   pageAll(db.QRPatrolReport,{report_date:{$in:days}},'-generated_at'),pageAll(db.Location,{},'site_name'),pageAll(db.PropertyCheckpointRules,{},'property_site'),db.User.list('-created_date',500)
  ]);
  let created=0,updated=0,alerts=0,failures=0;
  const bySchedule=new Map(reports.filter(r=>r.schedule_id).map(r=>[String(r.schedule_id),r]));
  for(const shift of schedule){
   if(!publishedShift(shift,statuses))continue;
   const rule=rules.find(r=>siteKey(r.property_site)===siteKey(shift.location));
   const computed=verifySchedule(shift,rule,checkpoints,scans,entries,now);if(!computed)continue;
   const person=findQRPerson(users,shift.officer_email);
   computed.officer_rank=person?.rank||'';computed.officer_last_name=person?.last_name||'';
   computed.officer_name=qrPersonnelLabel(person);
   const old=bySchedule.get(String(shift.id));let report;
   // Do not silently preserve a reviewer decision when underlying evidence has changed.
   const evidenceChanged=old&&JSON.stringify(old.required_rounds||[])!==JSON.stringify(computed.required_rounds);
   if(old){const patch={...computed,generated_at:new Date().toISOString(),report_status:old.review_disposition&&old.review_disposition!=='unreviewed'&&!evidenceChanged?'reviewed':computed.report_status,...(evidenceChanged&&old.review_disposition&&old.review_disposition!=='unreviewed'?{review_disposition:'unreviewed'}:{})};
    report=await db.QRPatrolReport.update(old.id,patch);updated++;
   }else{report=await db.QRPatrolReport.create({...computed,generated_at:new Date().toISOString(),review_disposition:'unreviewed'});created++;}
   // Only current/recent shifts nudge management, never a manual historical refresh.
   if(!scheduled||!['missed','attendance_unverified'].includes(computed.verification_status)||stamp(computed.shift_end)<now-2*3600000)continue;
   const loc=locations.find(x=>siteKey(x.site_name)===siteKey(computed.property_site)),ar=alertRules.find(x=>siteKey(x.property_site)===siteKey(computed.property_site));
   if(ar?.alert_on_missed===false)continue;
   const permitted=new Set(users.filter(u=>!u.disabled&&!u.termination_date&&!['terminated','suspended','denied'].includes(String(u.employment_status||'').toLowerCase())&&(u.role==='admin'||(u.additional_roles||[]).some(r=>['supervisor','support_staff','hr','support'].includes(r)))).map(u=>String(u.email).toLowerCase()));
   const recipients=[...new Set([...users.filter(u=>u.role==='admin').map(u=>u.email),...(loc?.assigned_supervisors||[]),...(ar?.alert_recipients||[])].map(e=>String(e).toLowerCase()))].filter(e=>permitted.has(e));
   for(const email of recipients){try{const event_key='qr-verification:'+shift.id+':'+(now>=stamp(computed.shift_end)?'final':'first-miss')+':'+email;const exists=await db.Notification.filter({event_key},'-created_date',1);if(exists.length)continue;await db.Notification.create({recipient_email:email,type:'qr_patrol_report',title:'QR verification requires review — '+computed.property_site,message:computed.officer_name+' · '+computed.report_date+' · '+computed.total_missed_required+' missed checkpoint obligations. '+(computed.attendance_verified?'':'Attendance not verified. ')+'Review Site Operations → Verification reports; report remains linked to the schedule.',related_id:report.id,event_key,priority:'high',is_read:false});alerts++;}catch(e){failures++;console.warn('QR verification notification failed',e?.message);}}
  }
  return Response.json({success:failures===0,created,updated,alerts,notification_failures:failures,date});
 }catch(error){console.error('QR scheduled verification failed',error?.message);return Response.json({error:error?.message||'Verification failed'},{status:500});}
});
