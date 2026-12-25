import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fieldNavigation,mobileFieldZoom,FIELD_TASKS,FIELD_VIEWPORT_QUERY} from '../src/lib/mobileFieldLayout.js';
import {canAccessPage} from '../src/lib/workspaceAccess.js';
const nav=user=>fieldNavigation(page=>canAccessPage(user,page)).map(item=>item.page);
test('phone and touch tablet use native pixels without altering desktop zoom',()=>{
 assert.match(FIELD_VIEWPORT_QUERY,/max-width: 799px/);
 assert.match(FIELD_VIEWPORT_QUERY,/max-width: 1366px.*pointer: coarse/);
 for(const scale of [.55,.85,1,1.5,2]){
  assert.equal(mobileFieldZoom(true,scale),1);
  assert.equal(mobileFieldZoom(false,scale),scale);
 }
});
test('field tabs preserve explicit officer, dispatch, CAD and HR access',()=>{
 const officer={role:'officer'},dispatch={role:'dispatch'},cad={role:'cad_access'},hr={role:'hr'};
 assert.deepEqual(nav(officer),['Home','OfficerDispatchQueue','TimeClock','QRPatrolScan']);
 assert.deepEqual(nav(dispatch),['Home','DispatchCenter']);
 assert.deepEqual(nav(cad),['Home','CADCenter','Navigation']);
 assert.deepEqual(nav(hr),['Home','ManageTimeEntries','AdminSupportStaffClock']);
 for(const role of [officer,dispatch,cad,hr,{role:'admin',additional_roles:['officer','cad_access','dispatch']},{role:'client'}]){
  assert.ok(nav(role).every(page=>canAccessPage(role,page)));
  assert.equal(new Set(nav(role)).size,nav(role).length);
 }
 assert.ok(FIELD_TASKS.every(([page])=>typeof page==='string'));
});
test('desktop header remains original and field-only layout controls are isolated',()=>{
 const layout=readFileSync('src/Layout.jsx','utf8'),css=readFileSync('src/mobile-field-workspace.css','utf8'),queue=readFileSync('src/pages/OfficerDispatchQueue.jsx','utf8'),prefs=readFileSync('src/components/DisplayPreferences.jsx','utf8');
 assert.ok(layout.includes("mobileField?'div':React.Fragment"));
 assert.ok(layout.includes("mobileFieldZoom(mobileField,currentPageName==='Home'?Math.min(1,desktopWorkspaceScale):desktopWorkspaceScale)"));
 assert.ok(layout.includes('data-mobile-field={mobileField?'));
 assert.ok(css.includes('.cad-app[data-mobile-field=true] main[data-page].mobile-field-content{zoom:1!important'));
 assert.ok(css.includes('.pf-deck-deck[data-panel=map] .pf-deck-map{position:relative!important'));
 for(const name of ['call','activity','queue','reports']){
  assert.ok(queue.includes('data-field-section="'+name+'"'));
  assert.ok(css.includes('data-field-tab='+name+']'));
 }
 assert.match(prefs,/mobileField\?<fieldset/);
});
