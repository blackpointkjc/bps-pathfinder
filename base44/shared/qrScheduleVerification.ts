const zone='America/New_York';
const norm=v=>String(v||'').trim().toLowerCase();
export const siteKey=v=>norm(String(v||'').split(' - ')[0].split(':')[0]);
export const easternDate=(ms=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
export const addDays=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
export const stamp=v=>{const s=String(v||'');return s?Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(s)?s:s+'Z'):NaN;};
function wall(day,time){
 const m=/^(\d{2}):(\d{2})/.exec(String(time||''));if(!m||+m[1]>23||+m[2]>59||!/^\d{4}-\d{2}-\d{2}$/.test(day))return NaN;
 const target=Date.parse(day+'T'+m[1]+':'+m[2]+':00Z');let t=target;
 for(let i=0;i<4;i++){const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t));const get=k=>+parts.find(p=>p.type===k)?.value;const local=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'),get('second'));if(local===target)return t;t+=target-local;}
 return NaN;
}
export function shiftInterval(s){const start=wall(s.shift_date,s.start_time);const end=wall(String(s.end_time||'')<String(s.start_time||'')?addDays(s.shift_date,1):s.shift_date,s.end_time);return {start,end};}
export function publishedShift(s,statuses){
 if(!s?.id||!s.officer_email||norm(s.officer_email)==='open'||s.archived||s.is_open||['called_out','sent_home','reassigned'].includes(norm(s.attendance_status)))return false;
 const w=statuses.find(x=>s.shift_date>=x.week_start_date&&s.shift_date<=x.week_end_date);
 return !!w?.is_ready&&!(w.unpublished_officer_emails||[]).some(x=>norm(x)===norm(s.officer_email));
}
export function verifySchedule(s, rule, checkpoints, scans, entries, now=Date.now()){
 const {start,end}=shiftInterval(s);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||start>now)return null;
 const site=siteKey(s.location),email=norm(s.officer_email),name=rule?.property_site||checkpoints.find(c=>siteKey(c.property_site)===site)?.property_site||String(s.location).split(':')[0].split(' - ')[0];
 const duration=Math.round((end-start)/60000);
 const override=(rule?.qr_schedule_requirements||[]).find(r=>Number(r.duration_minutes)===duration);
 const settings={...rule,...override};
 if(rule && (rule.active===false || (rule.effective_date&&s.shift_date<rule.effective_date)))return null;
 const active=checkpoints.filter(c=>siteKey(c.property_site)===site&&c.is_active!==false&&(!Number.isFinite(stamp(c.created_date))||stamp(c.created_date)<=end));
 const ids=new Set((settings.required_checkpoint_ids||[]).map(String));
 const labels=new Set((settings.mandatory_location_labels||[]).map(norm));
 const required=active.filter(c=>ids.size?ids.has(String(c.id)):labels.size?labels.has(norm(c.location_label)):c.is_required!==false);
 if(settings.qr_required===false||(!rule&&!required.length))return null;
 const missingIds=[...ids].filter(id=>!required.some(c=>String(c.id)===id));
 const issue=!required.length||missingIds.length>0;
 const overlaps=e=>!e.archived&&norm(e.officer_email)===email&&siteKey(e.location)===site&&stamp(e.clock_in)<end&&(e.clock_out?stamp(e.clock_out):now)>=start;
 const worked=entries.filter(overlaps);
 const actualScan=scan=>{const at=stamp(scan.scanned_at);return entries.some(e=>!e.archived&&norm(e.officer_email)===norm(scan.officer_email)&&siteKey(e.location)===site&&stamp(e.clock_in)<=at&&(!e.clock_out||stamp(e.clock_out)>=at));};
 const eligible=scans.filter(x=>{const at=stamp(x.scanned_at);return siteKey(x.property_site)===site&&at>=start&&at<end&&(norm(x.officer_email)===email||((x.team_schedule_ids||[]).map(String).includes(String(s.id))&&(x.attached_officer_emails||[]).map(norm).includes(email)));});
 const success=eligible.filter(x=>x.scan_status==='success'&&actualScan(x)&&worked.some(e=>stamp(e.clock_in)<=stamp(x.scanned_at)&&(!e.clock_out||stamp(e.clock_out)>=stamp(x.scanned_at))));
 const frequency=Math.max(1,Math.min(1440,Number(settings.qr_frequency_minutes)||60));
 const window=Math.max(1,Math.min(frequency,Number(settings.qr_window_minutes)||30));
 const rounds=[];let due=0,completed=0,pending=0;const missing=[];
 if(!issue)for(let at=start,i=1;at<end&&i<=1440;at+=frequency*60000,i++){
   const until=Math.min(end,at+window*60000),closed=now>=until;
   const applicable=required.filter(c=>!Number.isFinite(stamp(c.created_date))||stamp(c.created_date)<=at);
   if(!applicable.length)continue;
   let items=applicable.map(c=>{const event=success.find(x=>String(x.checkpoint_id)===String(c.id)&&stamp(x.scanned_at)>=at&&stamp(x.scanned_at)<until);return {checkpoint_id:c.id,checkpoint_name:c.checkpoint_name,scan_id:event?.id||'',scanned_at:event?.scanned_at||'',status:event?'verified':closed?'missed':'pending'};});
   if(settings.require_all_required_checkpoints===false){const found=items.find(x=>x.status==='verified');items=[found||{checkpoint_id:'any',checkpoint_name:'Any required checkpoint',scan_id:'',scanned_at:'',status:closed?'missed':'pending'}];}
   for(const item of items){if(item.status==='pending')pending++;else{due++;if(item.status==='verified')completed++;else missing.push('Round '+i+' — '+item.checkpoint_name);}}
   rounds.push({round:i,window_start:new Date(at).toISOString(),window_end:new Date(until).toISOString(),items});
 }
 const minimum=Math.max(0,Number(settings.qr_scans_per_shift)||0),validCount=success.filter(x=>required.some(c=>String(c.id)===String(x.checkpoint_id))).length;
 const shortfall=now>=end&&!issue?Math.max(0,minimum-validCount):0;
 const verification_status=issue?'configuration_issue':!worked.length&&now>=Math.min(end,start+window*60000)?'attendance_unverified':missing.length||shortfall?'missed':now<end?'pending':'compliant';
 return {schedule_id:String(s.id),verification_version:1,officer_email:s.officer_email,officer_name:s.officer_email,property_site:name,report_date:s.shift_date,shift_start:new Date(start).toISOString(),shift_end:new Date(end).toISOString(),total_required_checkpoints:due+pending,total_scanned:eligible.length,total_successful_scans:validCount,total_duplicates:eligible.filter(x=>x.scan_status==='duplicate').length,total_missed_required:missing.length,successful_required:completed,pending_required:pending,minimum_scans:minimum,minimum_shortfall:shortfall,scan_event_ids:JSON.stringify(eligible.map(x=>x.id)),missed_checkpoint_names:JSON.stringify(missing),required_rounds:rounds,attendance_verified:worked.length>0,verification_status,configuration_note:issue?'Required checkpoints missing or inactive; review configuration before assigning a missed patrol.':'',report_status:now<end?'draft':'complete'};
}
