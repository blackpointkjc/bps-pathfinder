import test from 'node:test';
import assert from 'node:assert/strict';
import {gpsResponseProgress} from '../base44/functions/logLocation/responseProgress.ts';
import {derivePrivateRecordGrants} from '../base44/shared/businessRolePolicy.ts';
const at=100000,target={lat:37.55,lng:-77.45,accuracy:0,at:0};
const fix=(delta,time,accuracy=8)=>({lat:target.lat+delta,lng:target.lng,at:time,accuracy});
test('verified movement toward assignment triggers response; two accurate fixes near target confirm arrival',()=>{
 assert.equal(gpsResponseProgress(fix(.002,at),fix(.001,at+15000),target,at,'pending',false).status,'enroute');
 assert.equal(gpsResponseProgress(fix(.001,at),fix(.0001,at+15000),target,at,'enroute',false).status,'on_scene');
 assert.equal(gpsResponseProgress(fix(.00015,at),fix(.00010,at+15000),target,at,'accepted',false).status,'on_scene');
});
test('no fabricated response on jitter, away movement, stale fixes, approximate pin, inaccurate GPS or pre-assignment samples',()=>{
 for(const [previous,current,assigned,approximate] of [[fix(.002,at),fix(.00199,at+15000),at,false],[fix(.001,at),fix(.002,at+15000),at,false],[fix(.002,at),fix(.001,at+180000),at,false],[fix(.002,at),fix(.001,at+15000),at,true],[fix(.002,at,80),fix(.001,at+15000),at,false],[fix(.002,at),fix(.001,at+15000),at+1000,false]])assert.equal(gpsResponseProgress(previous,current,target,assigned,'pending',approximate),null);
});
test('private fields exclude clients, unapproved, and suspended users; officers lack command permission',()=>{
 assert.deepEqual(derivePrivateRecordGrants({role:'user',portal_approved:true,additional_roles:['officer']}),{pathfinder_staff_access:true,pathfinder_command_access:false});
 assert.equal(derivePrivateRecordGrants({role:'user',portal_approved:true,additional_roles:['supervisor']}).pathfinder_command_access,true);
 for(const u of [{role:'user',portal_approved:true,additional_roles:['client','officer']},{role:'user',additional_roles:['supervisor']},{role:'admin',portal_approved:false},{role:'admin',account_status:'suspended'}])assert.equal(derivePrivateRecordGrants(u).pathfinder_staff_access,false);
});
