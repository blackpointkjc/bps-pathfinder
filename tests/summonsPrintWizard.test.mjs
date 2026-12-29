import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildVirginiaSummonsHtml} from '../src/utils/virginiaSummonsPrint.js';

const settle = () => new Promise(resolve=>setImmediate(resolve));
function setup({failDecode=false,overflow=false}={}) {
 const handlers = () => ({ events:{},addEventListener(k,fn){this.events[k]=fn},click(){return this.events.click?.()},setAttribute(k,v){this[k]=v} });
 const fitField={dataset:{baseSize:'9',fitLabel:'Charge'},classList:{remove(){},add(){}},style:{},get scrollWidth(){return overflow?100:10},clientWidth:10,scrollHeight:10,clientHeight:10};
 const sheet=(key)=>({dataset:{group:key,label:key+' copy'},hidden:false,classList:{toggle(){}},querySelectorAll(query){return query==='img'?[{decode:async()=>{if(failDecode)throw Error('image')}}]:[fitField]}});
 const sheets=['court','defendant','agency','officer'].map(sheet);
 const tabs=sheets.map(()=>handlers());
 const ids=Object.fromEntries(['print-copies','confirm-next','cancel-confirmation','print-progress','fit-warning'].map(k=>[k,handlers()]));
 const printJobs=[],alerts=[];
 const document={title:'Summons',getElementById:id=>ids[id],querySelectorAll:q=>q.startsWith('.sheet')?sheets:tabs};
 const window={print:()=>{printJobs.push(sheets.filter(s=>!s.hidden).map(s=>s.dataset.group))},addEventListener(){}};
 const html=buildVirginiaSummonsHtml({});
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(script,{document,window,alert:msg=>alerts.push(msg),getComputedStyle:()=>({fontSize:'9'})});
 return {sheets,tabs,ids,printJobs,alerts,visible:()=>sheets.filter(s=>!s.hidden).map(s=>s.dataset.group)};
}
test('each separate job requires user click and explicit physical print confirmation',async()=>{
 const {ids,visible,printJobs}=setup();
 assert.equal(ids['print-copies'].disabled,true);
 await settle();
 assert.deepEqual(visible(),['court']);
 assert.deepEqual(printJobs,[]);
 for(const [i,key] of ['court','defendant','agency','officer'].entries()){
  assert.deepEqual(visible(),[key]);
  await settle();
  ids['print-copies'].click();
  assert.deepEqual(printJobs[i],[key]);
  assert.deepEqual(visible(),[key]);
  assert.equal(ids['confirm-next'].hidden,false);
  ids['confirm-next'].click();
  assert.equal(printJobs.length,i+1);
 }
 assert.match(ids['print-progress'].textContent,/All copies confirmed printed/);
});
test('cancel or retry never advances or records a successful print automatically',async()=>{
 const {ids,visible,printJobs,tabs}=setup();
 await settle();
 await ids['print-copies'].click();
 tabs[2].click();
 assert.deepEqual(visible(),['court']);
 await ids['print-copies'].click();
 assert.deepEqual(printJobs,[['court'],['court']]);
 ids['cancel-confirmation'].click();
 assert.match(ids['print-progress'].textContent,/0 confirmed/);
 tabs[2].click();
 assert.deepEqual(visible(),['agency']);
 assert.equal(printJobs.length,2);
});
test('unloaded artwork and overflowing fields prevent print',async()=>{
 const fail=setup({failDecode:true});
 await settle();
 assert.equal(fail.ids['print-copies'].disabled,true);
 fail.ids['print-copies'].click();
 assert.deepEqual(fail.printJobs,[]);
 assert.equal(fail.ids['confirm-next'].hidden,true);
 assert.match(fail.ids['fit-warning'].textContent,/Artwork did not load/);
 const overflow=setup({overflow:true});
 await settle();
 assert.equal(overflow.ids['print-copies'].disabled,true);
 await overflow.ids['print-copies'].click();
 assert.deepEqual(overflow.printJobs,[]);
});
