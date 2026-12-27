import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceTitle,canAccessPage} from '../src/lib/workspaceAccess.js';
import {clampCadWindow,initialCadWindow,updateCadWindows} from '../src/lib/cadWindowModel.js';
const read=path=>readFileSync(path,'utf8');
test('workspace heading follows the highest authorized rank or role without granting access',()=>{
 const cases=[
  [{role:'admin',rank:'Colonel',additional_roles:['officer','dispatch']},'Admin workspace'],
  [{role:'user',rank:'Sergeant',additional_roles:['officer','cad_access']},'Supervisor workspace'],
  [{role:'officer'},'Officer workspace'],
  [{role:'user',additional_roles:['hr']},'Human Resources workspace'],
  [{role:'user',rank:'Sergeant',additional_roles:['hr','officer','supervisor','dispatch']},'Human Resources workspace'],
  [{role:'dispatch'},'Dispatch workspace'],
  [{role:'cad_access'},'CAD workspace'],
  [{role:'admin',additional_roles:['client']},'Client workspace'],
  [{role:'admin',disabled:true},'Workspace'],
 ];
 for(const [user,title] of cases)assert.equal(workspaceTitle(user),title);
 assert.equal(canAccessPage({role:'officer'},'DispatchCenter'),false);
 assert.equal(canAccessPage({role:'admin'},'DispatchCenter'),false);
 assert.ok(read('src/pages/Home.jsx').includes('<h1>{workspaceTitle(user)}</h1>'));
});
test('windows open large, clamp after resize and stay independent',()=>{
 for(const [w,h] of [[1920,1080],[1280,720],[390,600],[800,350]])for(const id of ['map','dispatch']){
  const r=initialCadWindow(id,w,h);
  assert.ok(r.width>=Math.min(540,w)&&r.height>=Math.min(360,h));
  assert.ok(r.left>=0&&r.top>=0&&r.left+r.width<=w&&r.top+r.height<=h);
 }
 assert.deepEqual(clampCadWindow({left:9999,top:-50,width:1200,height:900},800,600),{left:0,top:0,width:800,height:600});
 const windows=[{id:'map',order:1,minimized:false},{id:'dispatch',order:2,minimized:false}];
 const next=updateCadWindows(windows,'map',{minimized:true});
 assert.equal(next[0].minimized,true);assert.equal(next[1],windows[1]);assert.equal(windows[0].minimized,false);
});
test('command overview styling cannot inherit legacy four-column and flex-search collisions',()=>{
 const css=read('src/components/dispatch/cad/cad-command-deck.css'),deck=read('src/components/dispatch/cad/CadOperations.jsx');
 assert.ok(css.includes('grid-template-columns:repeat(5,minmax(112px,1fr))'));
 assert.ok(css.includes('grid-template-areas:"queue map units"'));
 assert.ok(css.includes('.pf-deck-search{flex:none;height:36px'));
 assert.ok(css.includes('.pf-deck-map-content .tac-map-surface{flex:1 1 0!important;min-height:220px'));
 assert.ok(!deck.includes('pf-cad-metrics')&&!deck.includes('pf-cad-search'));
 assert.ok(!css.includes('grid-template-areas:"queue map units" "queue details units"'));
});
test('map opens inline while dispatch remains its separate authorized page',()=>{
 const shell=read('src/pages/CADCenter.jsx'),dispatch=read('src/pages/DispatchCenter.jsx'),navigation=read('src/pages/Navigation.jsx'),windows=read('src/components/dispatch/cad/CadFloatingWindows.jsx');
 assert.ok(!shell.includes("openWindow('dispatch'"));
 assert.ok(shell.includes("openWindow('map')"));
 assert.ok(!shell.includes('window.open('));
 assert.ok(shell.includes("requestedTool==='dispatch'&&dispatchAllowed"));
 assert.ok(!shell.includes('DispatchWindow'));
 assert.ok(dispatch.includes('inAppWindow?windowRequest?.callId'));
 assert.ok(navigation.includes('onWindowMaximize||toggleMapFullscreen'));
 assert.ok(windows.includes('createPortal(')&&windows.includes('hidden={minimized}'));
});
