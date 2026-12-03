import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {navigationManeuver} from '../src/lib/navigationManeuver.js';
const js=ts.transpileModule(readFileSync('base44/functions/routeNavigation/tomtomManeuver.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {tomtomManeuver}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
test('TomTom highway exit is not an intersection turn; exit number preserved',()=>{
 for(const side of ['LEFT','RIGHT']){
  const m=tomtomManeuver({maneuver:'MOTORWAY_EXIT_'+side,exitNumber:'75'});
  assert.equal(m.type,'off ramp');assert.equal(m.exit_number,'75');
  assert.equal(navigationManeuver({maneuver:m}).glyph,'exit');
  assert.equal(navigationManeuver({maneuver:m}).side,side.toLowerCase());
  assert.equal(navigationManeuver({maneuver:tomtomManeuver({maneuver:'TURN_'+side})}).glyph,'turn');
 }
 assert.equal(navigationManeuver({maneuver:tomtomManeuver({maneuver:'TAKE_EXIT',exitNumber:'76B',message:'Take the left exit'})}).side,'left');
 assert.equal(navigationManeuver({maneuver:tomtomManeuver({maneuver:'TAKE_EXIT'})}).side,'ahead');
});
test('fallback OSRM and TomTom map distinct maneuver families',()=>{
 for(const [type,modifier,glyph] of [['off ramp','right','exit'],['on ramp','right','ramp'],['merge','left','merge'],['fork','right','fork'],['turn','slight right','bear'],['turn','sharp left','sharp'],['turn','uturn','uturn'],['arrive','right','arrive'],['roundabout','right','roundabout']]){
  assert.equal(navigationManeuver({maneuver:{type,modifier}}).glyph,glyph);
 }
 for(const [code,glyph] of [['ENTER_MOTORWAY','ramp'],['ENTRANCE_RAMP','ramp'],['KEEP_RIGHT','fork'],['BEAR_RIGHT','bear'],['SHARP_LEFT','sharp'],['ROUNDABOUT_RIGHT','roundabout'],['ARRIVE_RIGHT','arrive']]){
  assert.equal(navigationManeuver({maneuver:tomtomManeuver({maneuver:code})}).glyph,glyph);
 }
});
test('both navigation panels use the same renderer rather than generic right-turn arrows',()=>{
 const page=readFileSync('src/pages/Navigation.jsx','utf8');
 assert.match(page,/<ManeuverIcon step=\{activeNavStep\}/);
 assert.match(page,/<ManeuverIcon step=\{nextNavStep\}/);
 assert.doesNotMatch(page,/CornerUpRight|CornerUpLeft/);
 assert.match(page,/exitNumber\?'exit '\+exitNumber/);
 const icon=readFileSync('src/components/navigation/ManeuverIcon.jsx','utf8');
 assert.match(icon,/exit:\{other:/);assert.match(icon,/turn:\{main:/);
});
test('OSRM exit metadata and normal unnumbered turns render different categories',()=>{
 assert.equal(navigationManeuver({maneuver:{type:'turn',modifier:'right'},exits:'75B'}).glyph,'exit');
 assert.equal(navigationManeuver({maneuver:{type:'turn',modifier:'left'},name:'Farrells West Avenue'}).category,'TURN');
 assert.equal(navigationManeuver({maneuver:{type:'off ramp',modifier:'right'},exits:'75B'}).exitNumber,'75B');
 assert.equal(navigationManeuver({maneuver:{type:'roundabout',modifier:'right',exit:2}}).glyph,'roundabout');
});
test('TomTom gets priority over a quick fallback with a bounded grace window',async()=>{
 const {preferTomTomRoute}=await import('../src/lib/preferredNavigationRoute.js');
 const tomtom={provider:'TomTom'},fallback={provider:'Fallback routing'};
 assert.equal(await preferTomTomRoute(new Promise(resolve=>setTimeout(()=>resolve(tomtom),10)),Promise.resolve(fallback),100),tomtom);
 assert.equal(await preferTomTomRoute(Promise.reject(Error('unavailable')),Promise.resolve(fallback),100),fallback);
 assert.equal(await preferTomTomRoute(new Promise(()=>{}),Promise.resolve(fallback),10),fallback);
});
