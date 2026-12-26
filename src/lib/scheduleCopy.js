import { canLinkShifts, isOvernightShift, shiftEndDate, chronologicalShifts } from './scheduleLinks.js';
const DAY=86400000;
const email=value=>String(value||'').trim().toLowerCase();
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?Date.parse(value+'T00:00:00Z'):NaN;
const add=(value,days)=>new Date(date(value)+days*DAY).toISOString().slice(0,10);
const minutes=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value||''))?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
const site=value=>String(value||'').split(':')[0].trim().toLowerCase();
const usable=row=>row?.id&&row.archived!==true&&Number.isFinite(date(row.shift_date))&&Number.isFinite(minutes(row.start_time))&&Number.isFinite(minutes(row.end_time))&&row.start_time!==row.end_time&&!!site(row.location);
const interval=row=>[date(row.shift_date)+minutes(row.start_time)*60000,date(row.shift_date)+(minutes(row.end_time)+(isOvernightShift(row)?1440:0))*60000];
const overlaps=(a,b)=>{const[as,ae]=interval(a),[bs,be]=interval(b);return as<be&&bs<ae;};
const same=(a,b)=>email(a.officer_email)===email(b.officer_email)&&a.shift_date===b.shift_date&&a.start_time===b.start_time&&a.end_time===b.end_time&&site(a.location)===site(b.location);
export const scheduleCopyWindow=start=>{
 if(!Number.isFinite(date(start))||add(start,0)!==start)throw Error('Choose a valid destination week.');
 return {sourceStart:add(start,-7),sourceEnd:add(start,-1),targetStart:start,targetEnd:add(start,6),readStart:add(start,-8),readEnd:add(start,8)};
};
export const canCopyOfficer=person=>!!person?.email&&!person.termination_date&&person.disabled!==true&&person.portal_approved!==false&&
 !['inactive','terminated','suspended','archived','former','not_employee'].includes(email(person.employment_status))&&
 !['pending','denied','terminated','suspended','disabled','inactive'].includes(email(person.account_status))&&
 ![person.user_type,person.rank,...(person.additional_roles||[])].map(email).some(role=>['client','student','visitor','pending','support staff','human resources'].includes(role));
export function scheduleCopyIdentity(people=[]){
 const map=new Map();
 for(const p of people) {
  if(!p?.email)continue;
  for(const value of [p.email,p.work_email,p.pathfinder_email,p.microsoft_email,p.outlook_email,...(Array.isArray(p.email_aliases)?p.email_aliases:[])]) {
   if(!email(value))continue;
   const key=email(value), canonical=email(p.email);
   if(map.has(key)&&map.get(key)!==canonical)map.set(key,null);else map.set(key,canonical);
  }
 }
 return value=>email(value)==='open'?'OPEN':map.has(email(value))?(map.get(email(value))||''):email(value);
}
export function previousWeekSource(rows,targetStart,people=[]){
 const w=scheduleCopyWindow(targetStart),canonical=scheduleCopyIdentity(people);
 const all=rows.filter(usable).map(r=>({...r,officer_email:canonical(r.officer_email)})).filter(r=>r.officer_email);
 const base=all.filter(r=>r.shift_date>=w.sourceStart&&r.shift_date<=w.sourceEnd);
 // The explicit contiguous next-morning segment belongs to the prior
 // Saturday assignment, even if it is stored on Sunday of the next week.
 const continuation=all.filter(r=>r.shift_date===w.targetStart&&!r.is_open&&base.some(parent=>
  (String(r.linked_shift_id||'')===String(parent.id)||String(parent.linked_shift_id||'')===String(r.id))&&
  isOvernightShift(parent)&&shiftEndDate(parent)===r.shift_date&&parent.end_time===r.start_time&&canLinkShifts(parent,r)));
 return [...base,...continuation].sort(chronologicalShifts);
}
export function planPreviousWeekCopy(rows,targetStart,selectedEmails,people=[],{includeOpen=false}={}){
 const w=scheduleCopyWindow(targetStart),canonical=scheduleCopyIdentity(people);
 const selected=new Set(selectedEmails.map(canonical).filter(e=>e&&e!=='OPEN'));
 // A selected user is allowed only if the directory still recognizes an
 // eligible account. Calls with no directory may use explicit email scope.
 const allowed=new Set(people.filter(canCopyOfficer).map(p=>email(p.email)));
 const chosen=previousWeekSource(rows,targetStart,people).filter(r=>
  r.is_open||r.officer_email==='OPEN'?includeOpen:selected.has(r.officer_email)&&(!people.length||allowed.has(r.officer_email)));
 const all=rows.filter(usable).map(r=>({...r,officer_email:canonical(r.officer_email)}));
 const byId=new Map(all.map(r=>[String(r.id),r]));
 const targets=new Map(), toCreate=[], duplicates=[], conflicts=[];
 for(const source of chosen){
  const open=source.is_open||source.officer_email==='OPEN';
  const copy={officer_email:open?'OPEN':source.officer_email,shift_date:add(source.shift_date,7),start_time:source.start_time,end_time:source.end_time,location:source.location,shift_type:source.shift_type||'normal',is_open:open,is_split_shift:isOvernightShift(source),linked_shift_id:'',_copy_source_id:String(source.id),_copy_link_source_id:''};
  for(const field of ['site_details','special_instructions'])if(source[field]!=null)copy[field]=source[field];
  // Never carry leave/attendance, call-out lineage, history or an unrelated partner's assignment into a new week.
  const exact=all.find(r=>same(r,copy))||toCreate.find(r=>same(r,copy));
  if(exact){duplicates.push({source,copy,existing:exact});targets.set(String(source.id),exact);continue;}
  const clash=!open&&[...all,...toCreate].find(r=>!r.is_open&&email(r.officer_email)===email(copy.officer_email)&&overlaps(r,copy));
  if(clash){conflicts.push({source,copy,existing:clash});continue;}
  targets.set(String(source.id),copy);toCreate.push(copy);
 }
 for(const row of toCreate){
  const source=byId.get(row._copy_source_id);
  if(!source||source.is_open)continue;
  const relationships=[byId.get(String(source.linked_shift_id||'')),...chosen.filter(other=>String(other.linked_shift_id||'')===String(source.id))];
  for(const other of relationships){
   if(!other||!canLinkShifts(source,other))continue;
   const target=targets.get(String(other.id));
   if(!target||!canLinkShifts(row,target))continue;
   if(target.id)row.linked_shift_id=target.id;
   else row._copy_link_source_id=target._copy_source_id;
   break;
  }
 }
 return {window:w,sourceCount:chosen.length,toCreate,duplicates,conflicts};
}
