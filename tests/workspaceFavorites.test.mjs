import {test} from 'node:test';
import assert from 'node:assert/strict';
import {favoriteAccountKey,normalizeFavoritePages,readFavoritePages,writeFavoritePages,toggleFavoritePage,favoriteTools} from '../src/lib/workspaceFavorites.js';
const mem=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}};
test('star adds most recent to the front, supports more than eight, and unstar removes only selected item',()=>{
 let pages=[];
 for(let i=0;i<14;i++)pages=toggleFavoritePage(pages,'Tool'+i);
 assert.equal(pages.length,14);assert.equal(pages[0],'Tool13');assert.equal(pages[13],'Tool0');
 const after=toggleFavoritePage(pages,'Tool7');assert.equal(after.length,13);assert.ok(!after.includes('Tool7'));assert.equal(after[0],'Tool13');
 const again=toggleFavoritePage(after,'Tool7');assert.equal(again[0],'Tool7');assert.equal(again.length,14);
 assert.deepEqual(toggleFavoritePage(again,''),again);
});
test('existing pins migrate in newest-first order and remain saved per account, including clearing all',()=>{
 const storage=mem(),account=favoriteAccountKey({id:'a',email:'a@example.test'});
 storage.setItem('pf-workspace-pins:a',JSON.stringify(['TimeClock','Schedule','IncidentReports','TimeClock']));
 const old=readFavoritePages(storage,account);
 assert.deepEqual(old,['IncidentReports','Schedule','TimeClock']);
 const next=toggleFavoritePage(old,'OfficerDispatchQueue');
 assert.equal(writeFavoritePages(storage,account,next),true);
 assert.deepEqual(readFavoritePages(storage,account),next);
 assert.deepEqual(readFavoritePages(storage,'b'),[]);
 writeFavoritePages(storage,account,[]);
 assert.deepEqual(readFavoritePages(storage,account),[]);
 assert.equal(writeFavoritePages(storage,'',next),false);
});
test('only authorized tools are rendered, while account favorites stay independent of role changes',()=>{
 const saved=['CADCenter','TimeClock','DispatchCenter','Schedule','Unknown'];
 const tools=[{page:'TimeClock',label:'Clock in'},{page:'Schedule',label:'My schedule'}];
 assert.deepEqual(favoriteTools(saved,tools).map(t=>t.page),['TimeClock','Schedule']);
 assert.equal(saved.length,5);
 assert.deepEqual(normalizeFavoritePages(['A','A',null,1,'',' B ']),['A','B']);
});
test('malformed or inaccessible storage does not crash the workspace',()=>{
 const storage=mem();
 storage.setItem('pf-workspace-favorites:v1:x','{bad-json');
 assert.deepEqual(readFavoritePages(storage,'x'),[]);
 const blocked={getItem:()=>{throw Error('blocked')},setItem:()=>{throw Error('blocked')}};
 assert.deepEqual(readFavoritePages(blocked,'x'),[]);
 assert.equal(writeFavoritePages(blocked,'x',['TimeClock']),false);
});
