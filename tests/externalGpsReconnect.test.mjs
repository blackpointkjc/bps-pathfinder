import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
const source=await readFile('src/lib/externalGpsService.js','utf8');
test('approved GPS hotplug and stream EOF recover without page reload or a new permission chooser',async()=>{
 const events=new Map(),documentEvents=new Map(),windowEvents=new Map();
 const storage=new Map([['bps:external-gps-selector',JSON.stringify({usbVendorId:1,usbProductId:2})],['bps:external-gps-locked','1'],['bps:external-gps-baud','9600'],['bps:external-gps-source-preference','external']]);
 let ports=[],opens=0,controller,choosers=0;
 const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),readable:null,writable:null,async open(options){assert.equal(options.baudRate,9600);opens++;this.readable=new ReadableStream({start(c){controller=c;}});},async close(){this.readable=null;}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{getPorts:async()=>ports,requestPort:async()=>{choosers++;throw Error('permission prompt not expected');},addEventListener:(type,fn)=>events.set(type,fn)}}});
 globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 globalThis.document={visibilityState:'visible',addEventListener:(type,fn)=>documentEvents.set(type,fn)};
 globalThis.window={setTimeout,clearTimeout,addEventListener:(type,fn)=>windowEvents.set(type,fn)};
 globalThis.BroadcastChannel=undefined;
 globalThis.Worker=undefined;
 globalThis.__gpsTestFixes=[];
 const code=source.replace("import { publishLiveLocation } from '@/lib/liveLocationService';","const publishLiveLocation=fix=>globalThis.__gpsTestFixes.push(fix);");
 const gps=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const waitFor=async fn=>{const deadline=Date.now()+3500;while(Date.now()<deadline){if(fn())return;await new Promise(r=>setTimeout(r,25));}assert.fail('receiver did not recover');};
 try{
  await gps.startExternalGpsAutoReconnect();assert.equal(gps.getExternalGpsStatus().connected,false);
  ports=[port];events.get('connect')({port});
  await waitFor(()=>gps.getExternalGpsStatus().connected);assert.equal(opens,1);
  controller.enqueue(new TextEncoder().encode('$GPGGA,123519,3728.000,N,07725.000,W,1,08,0.9,0,M,0,M,,\r\n'));
  await waitFor(()=>globalThis.__gpsTestFixes.length===1);
  controller.close();await waitFor(()=>opens===2&&gps.getExternalGpsStatus().connected);
  assert.equal(choosers,0);
  await gps.disconnectExternalGps();events.get('connect')({port});await new Promise(r=>setTimeout(r,200));
  assert.equal(opens,2,'manual device preference suppresses reconnect');
 }finally{await gps.disconnectExternalGps();}
});

test('serial silence policy protects paused tabs, recent data, and resume grace',async()=>{
 const code=source.replace("import { publishLiveLocation } from '@/lib/liveLocationService';","const publishLiveLocation=()=>{};");
 const gps=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// policy test').toString('base64'));
 const now=200000,base={connected:true,recoverStale:true,visible:true,connectedAt:1000,dataAt:1000,now};
 assert.equal(gps.WORKER_OPEN_TIMEOUT_MS,30000);
 assert.equal(gps.serialRecoveryNeeded({...base,dataAt:now-18001}),false);
 assert.equal(gps.serialRecoveryNeeded({...base,visible:false}),false);
 assert.equal(gps.serialRecoveryNeeded({...base,graceUntil:now+1000}),false);
 assert.equal(gps.serialRecoveryNeeded({...base,connectedAt:now-10000}),false);
 assert.equal(gps.serialRecoveryNeeded({...base,dataAt:now-89999}),false);
 assert.equal(gps.serialRecoveryNeeded(base),true);
});

test('slow worker connection stays single-flight and timeout retires owner before page fallback',async()=>{
 const storage=new Map([['bps:external-gps-selector',JSON.stringify({usbVendorId:1,usbProductId:2})],['bps:external-gps-locked','1'],['bps:external-gps-source-preference','external']]);
 let workers=[],pageOpens=0,mode='slow',seenTimeouts=[];
 const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),readable:null,writable:null,
  async open(){assert.ok(workers.at(-1).terminated,'worker must be terminated before page opens');pageOpens++;this.readable=new ReadableStream({});},
  async close(){this.readable=null;}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{getPorts:async()=>[port],addEventListener(){}}}});
 globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 globalThis.document={visibilityState:'visible',addEventListener(){}};
 globalThis.window={setTimeout:(fn,ms)=>{seenTimeouts.push(ms);return setTimeout(fn,ms===30000?90:ms===5000?15:ms===8000?100:ms);},clearTimeout,addEventListener(){}};
 globalThis.BroadcastChannel=undefined;
 globalThis.Worker=class{
  constructor(){workers.push(this);this.terminated=false;}
  postMessage(data){
   if(data.type==='start'&&mode==='slow')setTimeout(()=>{if(!this.terminated)this.onmessage?.({data:{type:'status',connected:true,backgroundReader:true,portGranted:true}})},40);
   if(data.type==='stop')setTimeout(()=>this.onmessage?.({data:{type:'status',connected:false,stopped:true}}),1);
  }
  terminate(){this.terminated=true;}
 };
 const code=source.replace("import { publishLiveLocation } from '@/lib/liveLocationService';","const publishLiveLocation=()=>{};").replace("new URL('./externalGpsWorker.js', import.meta.url)","'mock-worker'");
 const gps=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// worker startup test').toString('base64'));
 try{
  const results=await Promise.all([gps.startExternalGpsAutoReconnect(),gps.startExternalGpsAutoReconnect({recoverStale:true})]);
  assert.ok(results.every(r=>r.connected&&r.backgroundReader));assert.equal(workers.length,1);assert.equal(pageOpens,0);
  assert.ok(seenTimeouts.includes(30000));assert.ok(!seenTimeouts.includes(5000));
  await gps.disconnectExternalGps();assert.equal(workers[0].terminated,true);
  // A fresh module simulates the next session with an actually stalled worker.
  mode='timeout';storage.set('bps:external-gps-source-preference','external');
  const next=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// timeout test').toString('base64'));
  try{const result=await next.startExternalGpsAutoReconnect();assert.equal(result.connected,true);assert.equal(result.backgroundReader,false);assert.equal(pageOpens,1);assert.equal(workers.at(-1).terminated,true);}
  finally{await next.disconnectExternalGps();}
 }finally{await gps.disconnectExternalGps();}
});

test('worker queues stop behind a pending COM open and acknowledges only after close',async()=>{
 const workerSource=await readFile('src/lib/externalGpsWorker.js','utf8');
 const messages=[];let finishOpen,closed=0,opening=false;
 const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),readable:null,writable:null,
 async open(){opening=true;await new Promise(resolve=>{finishOpen=resolve});this.readable=new ReadableStream({});},
 async close(){closed++;this.readable=null;}};
 globalThis.self={navigator:{serial:{getPorts:async()=>[port]}},postMessage:data=>messages.push(data)};
 await import('data:text/javascript;base64,'+Buffer.from(workerSource).toString('base64'));
 self.onmessage({data:{type:'start',selector:{usbVendorId:1,usbProductId:2}}});
 const waitFor=async fn=>{const deadline=Date.now()+2000;while(Date.now()<deadline){if(fn())return;await new Promise(r=>setTimeout(r,10));}assert.fail('worker did not finish');};
 await waitFor(()=>opening);
 self.onmessage({data:{type:'stop'}});
 await new Promise(r=>setTimeout(r,20));
 assert.ok(!messages.some(x=>x.stopped));
 finishOpen();
 await waitFor(()=>messages.some(x=>x.stopped));
 assert.equal(closed,1);assert.equal(messages.at(-1).stopped,true);
 delete globalThis.self;
});

test('automatic baud detection requires actual malformed or unrecognized serial data, not a satellite outage',async()=>{
 const code=source.replace("import { publishLiveLocation } from '@/lib/liveLocationService';","const publishLiveLocation=()=>{};");
 const gps=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// auto baud policy').toString('base64'));
 const now=200000,base={connected:true,connectedAt:100000,lastNmeaAt:0,lastDataAt:now-1000,lastFramingAt:now-2000,now};
 assert.equal(gps.shouldAutoDetectBaud(base),true);
 assert.equal(gps.shouldAutoDetectBaud({...base,lastNmeaAt:now-5000}),false);
 assert.equal(gps.shouldAutoDetectBaud({...base,lastDataAt:0,lastFramingAt:0}),false);
 assert.equal(gps.shouldAutoDetectBaud({...base,visible:false}),false);
 assert.equal(gps.shouldAutoDetectBaud({...base,nextAllowedAt:now+500}),false);
});
test('baud scan stays on approved receiver and verifies messages before saving a working rate',async()=>{
 const storage=new Map([['bps:external-gps-selector',JSON.stringify({usbVendorId:1,usbProductId:2})],['bps:external-gps-locked','1'],['bps:external-gps-source-preference','external'],['bps:external-gps-baud','9600']]);
 const rates=[];let chooser=0;
 const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),readable:null,writable:null,async open({baudRate}){
  rates.push(baudRate);assert.equal(storage.get('bps:external-gps-baud'),'9600');
  this.readable=new ReadableStream({start(c){if(baudRate===4800)setTimeout(()=>{try{c.enqueue(new TextEncoder().encode('$GPGGA,123519,3728.000,N,07725.000,W,1,08,0.9,0,M,0,M,,\r\n$GPGGA,123520,3728.000,N,07725.000,W,1,08,0.9,0,M,0,M,,\r\n'));}catch{}},10);}});
 },async close(){this.readable=null;}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{getPorts:async()=>[port],requestPort:async()=>{chooser++;throw Error('not permitted');},addEventListener(){}}}});
 globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 globalThis.document={visibilityState:'visible',addEventListener(){}};
 globalThis.window={setTimeout,clearTimeout,addEventListener(){}};
 globalThis.BroadcastChannel=undefined;globalThis.Worker=undefined;
 const code=source.replace("import { publishLiveLocation } from '@/lib/liveLocationService';","const publishLiveLocation=()=>{};").replace('const BAUD_SAMPLE_MS=12000;','const BAUD_SAMPLE_MS=40;');
 const gps=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// scan integration').toString('base64'));
 try{
 const result=await gps.detectExternalGpsBaud();
 assert.equal(result.verifiedBaudRate,4800);assert.equal(storage.get('bps:external-gps-baud'),'4800');
 assert.deepEqual(rates,[9600,4800]);assert.equal(chooser,0);assert.ok(result.lastFixAt);
 }finally{await gps.disconnectExternalGps();}
});
