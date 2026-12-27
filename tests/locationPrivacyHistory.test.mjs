import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const dir='base44/functions/logLocation/';
const privacyModule={exports:{}};
new Function('module','exports',(await transform(await readFile(dir+'privacy.ts','utf8'),{loader:'ts',format:'cjs'})).code)(privacyModule,privacyModule.exports);
const privacy=privacyModule.exports;
const handlerSource=(await transform((await readFile(dir+'entry.ts','utf8')).replace(/^import .*;\n/gm,''),{loader:'ts',format:'esm'})).code;
async function fixture({hidden=false,changeAt=Date.now()-120000,afterRead,afterCreate,other=false}={}){
 let handler,created=0,deleted=0;
 const user={id:other?'other':privacy.LIVE_LOCATION_PRIVACY_USER_ID,email:'test@example.invalid',role:'admin',rank:'Colonel',is_service:true,status:'Available'};
 const setting={hidden,updated_date:new Date(changeAt).toISOString()};
 const live={id:'active',officer_email:user.email,status:'Available',session_active:true};
 const history=[{id:'existing',timestamp:new Date(Date.now()-3600000).toISOString(),latitude:37,longitude:-77}];
 const db={
  User:{get:async()=>user},
  LiveLocationPrivacy:{filter:async()=>[setting]},
  ActiveOfficer:{filter:async()=>[live],update:async(id,patch)=>Object.assign(live,patch)},
  LocationHistory:{
   filter:async()=>{afterRead?.(setting);return history.slice(-1);},
   create:async data=>{const row={id:'new-'+(++created),...data};history.push(row);afterCreate?.(setting);return row;},
   delete:async id=>{deleted++;history.splice(history.findIndex(x=>x.id===id),1);}
  }
 };
 const sdk={auth:{me:async()=>user},asServiceRole:{entities:db}};
 new Function('createClientFromRequest','gpsResponseProgress','isDispatchDuty','isOutOfOffice','canHideLiveLocation','readGpsPrivacy','allowsGpsFix','clearedLivePosition','isRateLimitError','rateLimitWaitMillis','withRateLimitRetry','Deno',handlerSource)(
  ()=>sdk,()=>null,()=>false,()=>false,privacy.canHideLiveLocation,privacy.readGpsPrivacy,privacy.allowsGpsFix,privacy.clearedLivePosition,()=>false,()=>0,async fn=>fn(),{serve:fn=>handler=fn});
 const invoke=async (body={})=>{
  const res=await handler(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({latitude:37.5,longitude:-77.4,accuracy:10,device_fix_at:new Date(Date.now()-1000).toISOString(),record_history:true,...body})}));
  const json=await res.json();assert.equal(res.status,200,JSON.stringify(json));return json;
 };
 return {setting,live,history,invoke,counts:()=>({created,deleted})};
}
test('hidden privacy rejects GPS and keeps presence, duty and existing history intact',async()=>{
 const x=await fixture({hidden:true});
 const a=await x.invoke();
 assert.equal(a.gps_accepted,false);assert.equal(a.history_recorded,false);assert.equal(a.latitude,null);
 assert.equal(x.live.latitude,null);assert.equal(x.live.status,'Available');assert.equal(x.live.session_active,true);
 assert.deepEqual(x.counts(),{created:0,deleted:0});assert.equal(x.history[0].id,'existing');
 await x.invoke({heartbeat_only:true});assert.equal(x.live.status,'Available');assert.equal(x.history.length,1);
});
test('visible privacy records fresh GPS, not cached fixes from before sharing resumed',async()=>{
 const x=await fixture({changeAt:Date.now()-10000});
 const stale=await x.invoke({device_fix_at:new Date(Date.now()-20000).toISOString()});
 assert.equal(stale.gps_accepted,false);assert.equal(stale.history_recorded,false);
 const fresh=await x.invoke();assert.equal(fresh.gps_accepted,true);assert.equal(fresh.history_recorded,true);assert.equal(x.history.length,2);
});
test('OFF during history lookup prevents pending insert; OFF during insert removes only racing point',async()=>{
 const hide=s=>{s.hidden=true;s.updated_date=new Date().toISOString();};
 const x=await fixture({afterRead:hide});assert.equal((await x.invoke()).history_recorded,false);assert.deepEqual(x.counts(),{created:0,deleted:0});
 const y=await fixture({afterCreate:hide});assert.equal((await y.invoke()).history_recorded,false);assert.deepEqual(y.counts(),{created:1,deleted:1});assert.equal(y.history[0].id,'existing');
});
test('other personnel keep normal GPS history and client skips private coordinate uploads',async()=>{
 const x=await fixture({hidden:true,other:true});assert.equal((await x.invoke()).history_recorded,true);
 const source=await readFile('src/components/BackgroundLocationTracker.jsx','utf8');
 assert.match(source,/if \(!shouldPublish \|\| ownLocationHiddenRef.current\) return/);
 assert.match(source,/heartbeat_only: true/);
});
