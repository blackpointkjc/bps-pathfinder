import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from 'esbuild';
test('actual claim handler denies old departure logs and corrects old note wording for an assigned officer',async()=>{
 const user={id:'test-officer',email:'test@example.test',additional_roles:['officer']};
 const now=new Date().toISOString();let event,receipts=[];
 const entities={
 PortalAuthSession:{filter:async()=>[{id:'s',user_id:user.id,started_at:now,last_activity_at:now}]},
 CallStatusLog:{get:async()=>event},
 DispatchCall:{get:async()=>({id:'fixture',assigned_units:[user.id]})},
 CallAssignment:{filter:async()=>[]},
 CadAnnouncementReceipt:{filter:async q=>receipts.filter(r=>r.event_key===q.event_key&&r.user_email===q.user_email),create:async p=>{const r={...p,id:'receipt-'+receipts.length};receipts.push(r);return r;}}
 };
 globalThis.__testCadClaimSdk={auth:{me:async()=>user},asServiceRole:{entities}};
 globalThis.Deno={serve:fn=>globalThis.__testCadClaimHandler=fn};
 const input=fs.readFileSync('base44/functions/claimCadAnnouncement/entry.ts','utf8').replace(/^import .*from ['"]npm:@base44\/sdk['"];?$/m,'const createClientFromRequest=()=>globalThis.__testCadClaimSdk;');
 const compiled=await build({stdin:{contents:input,loader:'ts',resolveDir:process.cwd()+'/base44/functions/claimCadAnnouncement'},bundle:true,write:false,format:'esm',platform:'node',packages:'external'});
 await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
 const invoke=async()=>{const r=await globalThis.__testCadClaimHandler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer test-fixture-token','content-type':'application/json'},body:JSON.stringify({event_type:'call_updated',event_id:event.id,event_key:event.event_key})}));assert.equal(r.status,200);return r.json();};
 event={id:'departure',event_key:'fixture:departure',event_type:'call_updated',call_id:'fixture',triggering_action:'ingestGractivecalls.call_updated',new_status:'Not listed',announcement_text:'Old departure announcement',audio_enabled:true};
 assert.equal((await invoke()).claimed,false);assert.equal(receipts.length,0);
 event={id:'note',event_key:'fixture:note',event_type:'call_updated',call_id:'fixture',triggering_action:'sharedCadTimeline.note',new_status:'Dispatched',announcement_text:'Old note announcement',audio_enabled:true};
 const sent=await invoke();assert.equal(sent.claimed,true);assert.equal(sent.announcement_text,'Your call is updated. Review your mobile data terminal.');assert.equal(receipts.length,1);
 assert.equal((await invoke()).claimed,false);assert.equal(receipts.length,1);
});
