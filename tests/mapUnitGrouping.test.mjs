import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {groupMapUnits,mapUnitPresentation,unitDistanceMeters,UNIT_GROUP_RADIUS_METERS} from '../src/lib/mapUnitGrouping.js';
const unit=(id,meters=0,extra={})=>({id:String(id),unit_number:String(id),latitude:37.5+meters/111195,longitude:-77.4,session_active:true,status:'Available',...extra});
test('two adjacent officers remain separate and centered side by side; three become one counted vehicle',()=>{
 const rows=[unit(101),unit(102,2),unit(103,4)];
 const copy=JSON.stringify(rows);
 const pair=mapUnitPresentation(groupMapUnits(rows.slice(0,2)));
 assert.equal(pair.length,2);assert.deepEqual(pair.map(x=>x.offset),[-42,42]);assert.deepEqual(pair.map(x=>x.unit.unit_number),['101','102']);
 const cluster=mapUnitPresentation(groupMapUnits(rows));
 assert.equal(cluster.length,1);assert.equal(cluster[0].kind,'group');assert.equal(cluster[0].count,3);
 assert.deepEqual(cluster[0].members.map(u=>u.unit_number),['101','102','103']);assert.equal(JSON.stringify(rows),copy);
 assert.equal(mapUnitPresentation(groupMapUnits([rows[0],rows[1],unit(103,30)])).length,3);
});
test('privacy, sign-out, duplicates, self, and distant chain members are handled',()=>{
 const rows=[unit(101,0,{self:true}),unit(101),unit(102,2),unit(103,3,{live_location_hidden:true}),unit(104,2,{session_active:false}),unit(105,2,{latitude:null})];
 assert.deepEqual(groupMapUnits(rows)[0].members.map(u=>u.id),['101','102']);
 assert.equal(groupMapUnits(rows)[0].members[0].self,true);
 const chain=[unit(101,0),unit(102,6),unit(103,12)];
 assert.ok(unitDistanceMeters(chain[0],chain[2])>UNIT_GROUP_RADIUS_METERS);
 assert.deepEqual(groupMapUnits(chain).map(g=>g.count),[2,1]);
});
test('both live map engines use shared grouping and open group unit lists',()=>{
 const t=readFileSync('src/components/map/TomTomSdkMapPreview.jsx','utf8'),l=readFileSync('src/components/map/OtherUnitsLayer.jsx','utf8'),v=readFileSync('src/components/map/MapView.jsx','utf8');
 for(const code of [t,l]){assert.match(code,/groupMapUnits\(/);assert.match(code,/mapUnitPresentation\(/);assert.match(code,/<MapUnitGroupDetails/);}
 assert.match(t,/'icon-offset':\['get','iconOffset'\]/);
 assert.match(t,/setSelectedUnitKey\(String\(key\)\)/);
 assert.match(l,/scaledUnitIcon\(icon,scale,entry.offset\)/);
 assert.match(v,/selfUnit=\{currentUserId&&safeCurrentLocation&&!ownLocationHidden/);
});

test('patrol vehicles scale down at city zoom and up at street zoom',async()=>{
 const {unitZoomScale,unitZoomExpression,NAVIGATION_PATROL_ZOOM}=await import('../src/lib/mapUnitGrouping.js');
 assert.ok(unitZoomScale(12)<.4);assert.ok(unitZoomScale(16)>.7);
 assert.equal(unitZoomScale(18),1);assert.ok(unitZoomScale(19)>1);
 assert.equal(NAVIGATION_PATROL_ZOOM,16.5);
 assert.equal(unitZoomExpression()[2][0],'zoom');
});
