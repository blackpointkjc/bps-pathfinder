// Realtime entity payloads contain complete rows, including unchanged status.
// Only meaningful duty/assignment changes warrant a new canonical roster read.
const norm=v=>String(v??'').trim().toLowerCase();
const idOf=r=>String(r?.user_id||r?.id||'');
export function rosterEventNeedsRead(rows,event){
 const r=event?.data||event?.record;
 if(['create','delete'].includes(String(event?.type)))return true;
 if(!r)return true;
 const email=norm(r.email||r.officer_email),id=String(event.id||r.id||'');
 const prior=rows.find(u=>(email&&norm(u.email||u.officer_email)===email)||(id&&[idOf(u),String(u.active_officer_id||'')].includes(id)));
 if(!prior)return true;
 if(!event.directory_profile)return r.session_active!==undefined&&r.session_active!==prior.session_active;
 return ['status','status_since','current_call_id','rank','unit_number','platoon','oversight_platoon','disabled','employment_status','dispatch_hold_new_calls'].some(k=>r[k]!==undefined&&norm(r[k])!==norm(prior[k]));
}
export function cadReadRetryDelay(health,now=Date.now()){
 return Math.max(0,(Date.parse(health?.criticalRetryAt||'')||0)-now);
}
