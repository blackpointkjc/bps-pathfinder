import assert from 'node:assert/strict';import fs from 'node:fs';import{transform,build}from'esbuild';import{webcrypto}from'node:crypto';if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
let tables={},serial=0,advanceAtOfficerLookup=null;const current=new Date().toISOString(),clockIn=new Date(Date.now()-3600000).toISOString();
const match=(row,q)=>Object.entries(q||{}).every(([k,v])=>k==='$or'?v.some(c=>match(row,c)):v&&typeof v==='object'?'$exists'in v?(v.$exists?row[k]!==undefined:row[k]===undefined):'$gte'in v?row[k]>=v.$gte:'$lte'in v?row[k]<=v.$lte:'$gt'in v?row[k]>v.$gt:true:row[k]===v);
const db=new Proxy({},{get:(_,name)=>{tables[name]??=[];return{list:async()=>tables[name],filter:async q=>tables[name].filter(r=>match(r,q)),get:async id=>{if(name==="User"&&advanceAtOfficerLookup!==null){const advance=advanceAtOfficerLookup;advanceAtOfficerLookup=null;Date.now=()=>advance;}return tables[name].find(r=>r.id===id);},create:async p=>{const r={...p,id:name+(++serial)};tables[name].push(r);return r;},update:async(id,p)=>Object.assign(tables[name].find(r=>r.id===id),p),updateMany:async(q,p)=>{const rows=tables[name].filter(r=>match(r,q));rows.forEach(r=>Object.assign(r,p.$set));return{updated:rows.length};}};}});
function reset(){tables={DispatchCall:[{id:'public-call',source:'public_helpme',incident:'Security assistance',location:'100 Test Street',latitude:37.54,longitude:-77.43,time_received:current,status:'New',priority:'medium',assigned_units:[]}],User:[{id:'eligible',email:'field@example.test',rank:'Officer',additional_roles:['officer'],status:'Available'},{id:'offclock',email:'offclock@example.test',rank:'Officer',additional_roles:['officer'],status:'Available'}],ActiveOfficer:[{id:'live',officer_email:'field@example.test',session_active:true,last_update:current,gps_updated_at:current,clock_in_time:clockIn,latitude:37.541,longitude:-77.43,accuracy:10,status:'Available'}],TimeEntry:[{officer_email:'field@example.test',clock_in:clockIn,clock_in_latitude:37.541,clock_in_longitude:-77.43}]};}
const sdk={auth:{me:async()=>null},entities:db,asServiceRole:{entities:db}};let handler;
const noticeBundle=await build({entryPoints:['base44/shared/operationalNoticePolicy.ts'],bundle:true,write:false,format:'esm',platform:'neutral'});const noticePolicy=await import('data:text/javascript;base64,'+Buffer.from(noticeBundle.outputFiles[0].text).toString('base64'));
const dutyModule=(await transform(fs.readFileSync('base44/shared/dispatchDuty.ts','utf8'),{loader:'ts',format:'esm'})).code;const duty=await import('data:text/javascript;base64,'+Buffer.from(dutyModule).toString('base64'));const source=fs.readFileSync('base44/functions/geofenceDispatchAssignment/entry.ts','utf8').replace(/^import .*;\n/gm,'');const code=(await transform(source,{loader:'ts',format:'esm'})).code;new Function('createClientFromRequest','Deno','isDispatchDuty','commandDispatchNoticeRecipient',code)(()=>sdk,{serve:fn=>handler=fn},duty.isDispatchDuty,noticePolicy.commandDispatchNoticeRecipient);
async function call(){sdk.auth.me=async()=>({id:'verified-service',role:'dispatch',is_service:true});const r=await handler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer service-test','content-type':'application/json'},body:JSON.stringify({call_id:'public-call',public_fallback:true})}));return{status:r.status,...await r.json()};}

const assignmentCount=()=>tables.CallAssignment?.length||0;
reset();tables.TimeEntry=[];let r=await call();assert.equal(assignmentCount(),1,'online officer can be assigned without a payroll clock-in');
reset();tables.ActiveOfficer[0].status='Enroute';tables.CallAssignment=[{call_id:'other',unit_id:'eligible',status:'pending'}];tables.DispatchCall.push({id:'other',status:'Dispatched'});r=await call();assert.equal(tables.CallAssignment.filter(a=>a.call_id==='public-call').length,1,'existing calls do not block additional calls');
reset();tables.ActiveOfficer[0].status='Out of Service';r=await call();assert.equal(assignmentCount(),0,'OOS cannot be dispatched');
reset();tables.ActiveOfficer[0].session_active=false;r=await call();assert.equal(assignmentCount(),0,'offline cannot be dispatched');
reset();tables.ActiveOfficer[0].last_update=new Date(Date.now()-3600000).toISOString();r=await call();assert.equal(assignmentCount(),0,'stale heartbeat cannot count as online');
reset();tables.ActiveOfficer[0].latitude=null;tables.ActiveOfficer[0].longitude=null;tables.TimeEntry[0].location='100 Test Street';r=await call();assert.equal(assignmentCount(),0,'clock-in site cannot substitute for distance');
reset();tables.User[0].dispatch_duty_active=true;r=await call();assert.equal(assignmentCount(),0,'dispatch-duty flag blocks assignment even with stale Available status');
reset();tables.User[0].additional_roles=['dispatch'];r=await call();assert.equal(assignmentCount(),0,'dispatch-only accounts cannot receive field calls');
reset();tables.User[0].dispatch_hold_new_calls=true;r=await call();assert.equal(assignmentCount(),0,'explicit dispatch holds remain enforced');
reset();tables.User.push({id:'closer',email:'closer@example.test',rank:'Officer',additional_roles:['officer'],status:'Available'});tables.ActiveOfficer.push({...tables.ActiveOfficer[0],id:'closer-live',officer_email:'closer@example.test',latitude:37.5401});r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','closest online officer wins even without clock-in');
console.log('PASS: closest online officer; no payroll or existing-call blocker; offline/OOS/stale/hold excluded; GPS required for nearest ranking.');


// Property alerts prefer the actual open payroll site, not assigned region or
// the nearest officer at another property. The existing public-call policy is unchanged.
function propertyReset(){
 reset();tables.DispatchCall[0].source='richmond';
 tables.Location=[{id:'armstrong',site_name:'Armstrong',address:'100 Test Street',latitude:37.54,longitude:-77.43,active:true,auto_dispatch_enabled:true,auto_dispatch_mode:'live',auto_dispatch_live_approved_at:current,auto_dispatch_live_approved_by:'admin'}];
 tables.PropertyAlert=[{id:'alert-property',callId:'public-call',propertyId:'armstrong',lifecycle_status:'active',created_date:current}];
 tables.TimeEntry[0].location='Armstrong - 100 Test Street';tables.TimeEntry[0].clock_in_latitude=37.541;tables.TimeEntry[0].clock_in_longitude=-77.43;
 tables.User.push({id:'closer',email:'closer@example.test',rank:'Officer',additional_roles:['officer'],status:'Available'});
 tables.ActiveOfficer.push({...tables.ActiveOfficer[0],id:'closer-live',officer_email:'closer@example.test',latitude:37.54001});
 tables.TimeEntry.push({officer_email:'closer@example.test',clock_in:clockIn,location:'Armstrong Annex - 200 Test Street'});
}
propertyReset();tables.DispatchCall[0].time_received=new Date(Date.now()-103*60000).toISOString();r=await call();assert.equal(assignmentCount(),0,'late upstream call cannot create a new automatic assignment');assert.match(r.reason,/Late upstream/);
// An alert received promptly is not permission to assign it after expiry.
const realNow=Date.now;const fixedNow=realNow();
try{
 Date.now=()=>fixedNow;
 for(const [ageMs,allowed] of [[14*60000+59000,true],[15*60000,false],[15*60000+1,false],[103*60000,false]]){
  propertyReset();tables.DispatchCall[0].time_received=new Date(fixedNow-ageMs).toISOString();
  tables.PropertyAlert[0].created_date=new Date(fixedNow-ageMs+30000).toISOString();
  r=await call();assert.equal(assignmentCount()>0,allowed,'age boundary '+ageMs);
  if(!allowed){assert.equal(tables.User[0].status,'Available');assert.equal(tables.Notification?.length||0,0);assert.equal(tables.CallStatusLog?.length||0,0);}
 }
 propertyReset();tables.DispatchCall[0].source='grac_rva';tables.DispatchCall[0].time_received=new Date(fixedNow-16*60000).toISOString();tables.PropertyAlert[0].created_date=new Date(fixedNow-15*60000).toISOString();r=await call();assert.equal(assignmentCount(),0,'legacy source cannot bypass cutoff');
 propertyReset();tables.DispatchCall[0].source='unknown';tables.DispatchCall[0].source_channel='grac_api_live';delete tables.DispatchCall[0].time_received;tables.PropertyAlert[0].callTime=current;r=await call();assert.equal(assignmentCount(),0,'missing authoritative source receipt cannot fall back to fresh alert');
 propertyReset();tables.DispatchCall[0].time_received=new Date(fixedNow-16*60000).toISOString();tables.PropertyAlert[0].created_date=new Date(fixedNow-15*60000).toISOString();tables.DispatchCall[0].assigned_units=['eligible'];tables.CallAssignment=[{id:'original',call_id:'public-call',unit_id:'eligible',status:'enroute',role:'primary'}];const before=JSON.stringify(tables.CallAssignment);r=await call();assert.equal(JSON.stringify(tables.CallAssignment),before,'existing assignment preserved; no new backup');
 propertyReset();tables.DispatchCall[0].time_received=new Date(fixedNow-(15*60000-1000)).toISOString();tables.PropertyAlert[0].created_date=new Date(fixedNow-14*60000).toISOString();advanceAtOfficerLookup=fixedNow+1000;r=await call();assert.equal(assignmentCount(),0,'cutoff checked after final read, directly before assignment');
 assert.equal(tables.Notification?.length||0,0);
}finally{Date.now=realNow;advanceAtOfficerLookup=null;}
console.log('PASS: strict 15-minute age boundary, early detection/retry, missing receive time, legacy GRAC, existing record preservation, race at write');
propertyReset();r=await call();assert.equal(r.status,200,JSON.stringify(r));assert.equal(tables.CallAssignment[0].unit_id,'eligible');assert.equal(tables.CallAssignment[0].role,'primary');
propertyReset();tables.ActiveOfficer[0].latitude=null;tables.ActiveOfficer[0].longitude=null;r=await call();assert.equal(tables.CallAssignment[0].unit_id,'eligible','on-site open clock-in is adequate for site preference even without a fresh GPS fix');
propertyReset();tables.ActiveOfficer[0].status='Out of Service';r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','OOS site officer never wins');
propertyReset();tables.TimeEntry[0].clock_out=current;r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','clocked out officer is no longer preferred');
propertyReset();tables.Location[0].auto_dispatch_required_units=2;r=await call();assert.equal(tables.CallAssignment[0].unit_id,'eligible');assert.equal(tables.CallAssignment[0].role,'primary');assert.equal(tables.CallAssignment[1].unit_id,'closer');assert.equal(tables.CallAssignment[1].role,'backup');
propertyReset();tables.ActiveOfficer[0].status='On Scene';tables.ActiveOfficer[0].current_call_id='other';r=await call();assert.equal(tables.CallAssignment[0].unit_id,'eligible');assert.equal(tables.ActiveOfficer[0].current_call_id,'other','site officer receives queued assignment without losing current incident');
console.log('PASS: exact clock-in site primary, nearest eligible backup, similar names not matched, closed punches excluded, active-call queue preserved.');
propertyReset();tables.TimeEntry[1].location='Armstrong - 100 Test Street';tables.CallAssignment=[{call_id:'prior',unit_id:'eligible',status:'cleared',assigned_at:current}];r=await call();assert.equal(tables.CallAssignment.find(a=>a.call_id==='public-call').unit_id,'closer','rotate to officer least recently assigned at same site');
propertyReset();tables.TimeEntry[1].location='Armstrong - 100 Test Street';tables.ActiveOfficer[0].status='Busy';r=await call();assert.equal(tables.CallAssignment.find(a=>a.call_id==='public-call').unit_id,'closer','available site officer precedes busy site officer');
console.log('PASS: same-site rotation and availability preference');

// Management Units 101/102 are restricted to their site group and one-mile live-GPS radius.
propertyReset();tables.User[0].unit_number='101';tables.ActiveOfficer[0].unit_number='101';
r=await call();assert.equal(tables.CallAssignment[0].unit_id,'eligible','Unit 101 can receive an Armstrong alert while clocked in at Armstrong and within one mile');
propertyReset();tables.User[0].unit_number='101';tables.ActiveOfficer[0].unit_number='101';tables.Location[0].id='chippenham';tables.Location[0].site_name='Chippenham';tables.Location[0].address='200 Chippenham Road';tables.PropertyAlert[0].propertyId='chippenham';tables.TimeEntry[0].location='Armstrong - 100 Test Street';
r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','Unit 101 clocked in at Armstrong cannot receive a Chippenham alert');
propertyReset();tables.User[0].unit_number='102';tables.ActiveOfficer[0].unit_number='102';tables.ActiveOfficer[0].latitude=37.56;
r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','Unit 102 outside the one-mile live-GPS radius is excluded');
propertyReset();tables.User[0].unit_number='101';tables.ActiveOfficer[0].unit_number='101';tables.ActiveOfficer[0].latitude=37.53;tables.TimeEntry[0].clock_in_latitude=37.55;
r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','Unit 101 must remain within one mile of the actual clock-in GPS position, not just the call');
propertyReset();tables.User[0].unit_number='102';tables.ActiveOfficer[0].unit_number='102';delete tables.TimeEntry[0].clock_in_latitude;delete tables.TimeEntry[0].clock_in_longitude;
r=await call();assert.equal(tables.CallAssignment[0].unit_id,'closer','Unit 102 with no GPS captured at clock-in is excluded');
console.log('PASS: management units 101/102 site-group and one-mile GPS restrictions');

// Full independent matrix: each management unit is tested from each of the
// four actual clock-in sites against every destination site.
const managementSites=[
 {name:'Creighton',address:'10 Creighton Road',group:'north'},
 {name:'Armstrong',address:'100 Test Street',group:'north'},
 {name:'Oliver Crossing',address:'20 Oliver Road',group:'oliver'},
 {name:'Chippenham',address:'30 Chippenham Road',group:'chippenham'},
];
for(const unit of ['101','102']){
 for(const clockSite of managementSites){
  for(const targetSite of managementSites){
   propertyReset();
   tables.User[0].unit_number=unit;
   tables.ActiveOfficer[0].unit_number=unit;
   tables.ActiveOfficer.find(o=>o.officer_email==='closer@example.test').latitude=37.56;
   tables.TimeEntry[0].location=`${clockSite.name} - ${clockSite.address}`;
   tables.Location[0].id=targetSite.name.toLowerCase().replace(/\\s+/g,'-');
   tables.Location[0].site_name=targetSite.name;
   tables.Location[0].address=targetSite.address;
   tables.PropertyAlert[0].propertyId=tables.Location[0].id;
   r=await call();
   const shouldBeEligible=clockSite.group===targetSite.group;
   const assignedManagement=tables.CallAssignment.some(a=>a.call_id==='public-call'&&a.unit_id==='eligible');
   assert.equal(assignedManagement,shouldBeEligible,
    `Unit ${unit}: clocked in at ${clockSite.name}, call at ${targetSite.name}; expected ${shouldBeEligible?'eligible':'excluded'}`);
  }
 }
}
// A session's current_location is never a substitute for a real open TimeEntry.
for(const unit of ['101','102']){
 propertyReset();
 tables.User[0].unit_number=unit;
 tables.ActiveOfficer[0].unit_number=unit;
 tables.ActiveOfficer[0].current_location='Armstrong - 100 Test Street';
 tables.TimeEntry=[];
 r=await call();
 assert.equal(tables.CallAssignment[0].unit_id,'closer',`Unit ${unit} without an open clock-in cannot borrow session.current_location`);
}
// A closed or invalid punch also cannot establish the management site.
for(const unit of ['101','102']){
 propertyReset();
 tables.User[0].unit_number=unit;
 tables.ActiveOfficer[0].unit_number=unit;
 tables.TimeEntry[0].clock_out=current;
 tables.ActiveOfficer[0].current_location='Armstrong - 100 Test Street';
 r=await call();
 assert.equal(tables.CallAssignment[0].unit_id,'closer',`Unit ${unit} with a closed punch cannot borrow session.current_location`);
}
console.log('PASS: 32 management site matrix cases plus no-clock-in and closed-clock-in fallback rejection');

propertyReset();
tables.CallAssignment=[{id:'interrupted',call_id:'public-call',unit_id:'eligible',role:'primary',status:'pending',description:'Automatically assigned from verified property alert alert-property'}];
r=await call();
assert.equal(r.status,200,JSON.stringify(r));
assert.equal(tables.CallAssignment.length,1,'finish the existing assignment without creating a duplicate');
assert.equal(tables.Notification.filter(row=>row.type==='call_assignment').length,1);
assert.equal(tables.CallStatusLog.filter(row=>row.event_type==='unit_dispatched').length,1);
assert.deepEqual(tables.DispatchCall[0].assigned_units,['eligible']);
