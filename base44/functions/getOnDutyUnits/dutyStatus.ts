// User duty state is authoritative; GPS timestamps describe presence only.
const lower=(v:unknown)=>String(v||'').trim().toLowerCase();
const time=(v:unknown)=>Date.parse(String(v||''))||0;
export function resolveDutyStatus(user:any,active:any,assignment:any,assignmentStatus:string,verifiedAction:any,absent=false){
  if(absent)return {status:'Out of Service',source:'user_duty_status'};
  const status=user.status||active?.status||'Out of Service';
  if(['out of service','distress','emergency'].includes(lower(status)))return {status,source:'user_duty_status'};
  const dutyAt=Math.max(time(user.status_since),time(user.last_updated));
  const assignmentAt=Math.max(time(assignment?.assigned_at),time(assignment?.updated_date),time(verifiedAction?.created_date));
  // Newer explicit duty selections win. A subsequent verified assignment
  // or incident action can still change the operational state.
  if(assignment&&(!user.status||assignmentAt>dutyAt))return {status:assignmentStatus,source:'confirmed_cad_assignment',at:new Date(assignmentAt).toISOString()};
  return {status,source:'user_duty_status'};
}
