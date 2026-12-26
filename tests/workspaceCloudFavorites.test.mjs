import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readAccountFavoritePages,writeFavoritePages,readFavoritePending,writeFavoritePending,cloudFavoritePages,applyFavoritePending,migrateFavoritePages,favoriteRowsByPage,isFavoriteSynced,markFavoriteSynced} from '../src/lib/workspaceFavorites.js';
const mem=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}};
const iso=t=>new Date(t).toISOString();
const change=(selected,t,token='change:'+t)=>({selected,at:iso(t),token});
const row=(page,selected,t,id=page)=>({id,page,selected,position_at:iso(t),updated_date:iso(t)});
test('recovers favorites from the authenticated email alias after a stable account-ID change',()=>{
 const local=mem();
 local.setItem('pf-workspace-pins:old@example.test',JSON.stringify(['TimeClock','CADCenter','IncidentReports']));
 local.setItem('pf-workspace-pins:other@example.test',JSON.stringify(['AdminDashboard']));
 const user={id:'hiers-account',email:'work@example.test',auth_email:'old@example.test'};
 assert.deepEqual(readAccountFavoritePages(local,user),['IncidentReports','CADCenter','TimeClock']);
 assert.deepEqual(readAccountFavoritePages(local,{id:'different',email:'different@example.test'}),[]);
 // Explicitly unstarred all must not resurrect old email aliases.
 writeFavoritePages(local,user.id,[]);
 assert.deepEqual(readAccountFavoritePages(local,user),[]);
});
test('a fresh device hydrates account selections, stable order, and removed-tool tombstones',()=>{
 const rows=[row('CADCenter',true,5000),row('TimeClock',true,4000),row('AdminDashboard',true,1000,'old'),row('AdminDashboard',false,6000,'new')];
 assert.deepEqual(cloudFavoritePages(rows),['CADCenter','TimeClock']);
 assert.equal(favoriteRowsByPage(rows).get('AdminDashboard').selected,false);
 const local=mem();
 const pending=migrateFavoritePages(['AdminDashboard','TimeClock','Schedule'],rows,{},20000);
 assert.deepEqual(Object.keys(pending),['Schedule']);
 assert.deepEqual(cloudFavoritePages(rows,pending),['Schedule','CADCenter','TimeClock']);
 markFavoriteSynced(local,'account');assert.equal(isFavoriteSynced(local,'account'),true);assert.equal(isFavoriteSynced(local,'another'),false);
});
test('pending add and removal survive remount, override stale server data and never affect another account',()=>{
 const local=mem(),rows=[row('CADCenter',true,100),row('Schedule',true,200)];
 const pending={CADCenter:change(false,300),IncidentReports:change(true,400)};
 assert.ok(writeFavoritePending(local,'account',pending));
 const restored=readFavoritePending(local,'account');
 assert.deepEqual(restored,pending);
 assert.deepEqual(cloudFavoritePages(rows,restored),['IncidentReports','Schedule']);
 assert.deepEqual(readFavoritePending(local,'other'),{});
 assert.deepEqual(applyFavoritePending(['Schedule'],{CADCenter:change(true,500)}),['CADCenter','Schedule']);
});
test('account model is private; favorites use a per-tool durable server write, never a whole-list overwrite',()=>{
 const schema=JSON.parse(readFileSync('base44/entities/WorkspaceFavorite.jsonc','utf8'));
 assert.ok(schema.rls.read.$and.some(rule=>rule.created_by_id==='{{user.id}}'));assert.ok(schema.rls.read.$and.some(rule=>rule.$or?.every(item=>['user','admin'].includes(item.user_condition?.role))));
 assert.deepEqual(schema.rls.update,schema.rls.read);assert.deepEqual(schema.rls.delete,schema.rls.read);
 assert.ok(schema.rls.create.$and.some(rule=>rule['data.owner_user_id']==='{{user.id}}'));
 const hook=readFileSync('src/lib/useWorkspaceFavorites.js','utf8');
 assert.ok(hook.includes('entity.update(existing.id,fields)'));
 assert.ok(hook.includes('entity.create({owner_user_id:session.account,page,...fields})'));
 assert.ok(hook.includes('session.pending[page]?.token===change.token'));
 assert.ok(hook.includes("session.cacheOkay?'retry':'retry-memory'"));
 assert.ok(hook.includes('writeOnly&&session.verified'));
});
test('CAD selected incident and tactical popup share an inline center pane while unit rail stays separate',()=>{
 const deck=readFileSync('src/components/dispatch/cad/CadOperations.jsx','utf8');
 const css=readFileSync('src/components/dispatch/cad/cad-command-deck.css','utf8');
 const shell=readFileSync('src/pages/CADCenter.jsx','utf8');
 const fit=readFileSync('src/components/dispatch/cad/cad-workstation-fit.css','utf8');
 assert.ok(deck.includes("setSelectedId(key(call));setPanel('incident');setMapOpen(false)"));
 assert.ok(deck.includes('onClick={showTactical}'));
 assert.ok(deck.includes('onClick={closeTactical}'));
 assert.ok(deck.includes('Back to incident'));
 const center=deck.indexOf('className="pf-deck-center"'),details=deck.indexOf('className="pf-deck-detail pf-deck-pane"'),map=deck.indexOf('className="pf-deck-map pf-deck-pane"'),units=deck.indexOf('className="pf-deck-units pf-deck-pane"');
 assert.ok(center<details&&details<map&&map<units);
 assert.ok(css.includes('.pf-deck-center{grid-area:map'));
 assert.ok(css.includes('.pf-deck-deck[data-map-open=true] .pf-deck-map{position:absolute;inset:0'));
 assert.ok(!css.includes('[data-panel=incident] .pf-deck-units{display:none}'));
 assert.ok(shell.includes('<CadHeaderTarget.Provider value={null}>'));
 assert.ok(!shell.includes('cad-current-page-tools'));
 assert.ok(fit.includes('min-height:360px!important'));
});
