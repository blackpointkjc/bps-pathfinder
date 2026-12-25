import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {teamsChatUnread,teamsUnreadCount} from '../src/lib/teamsUnread.js';
import {effectiveCadScale,readCadDisplaySettings,writeCadDisplaySettings} from '../src/lib/cadDisplaySettings.js';

const before='2026-12-24T12:00:00Z',after='2026-12-24T13:00:00Z';
const chat={id:'chat',lastUpdatedDateTime:'2026-12-24T20:00:00Z',viewpoint:{lastMessageReadDateTime:before},lastMessagePreview:{createdDateTime:after,from:{user:{id:'other'}},messageType:'message'}};
test('Teams badges only count verified unread incoming chats, not updated chat metadata',()=>{
 assert.equal(teamsChatUnread(chat,'me'),true);
 assert.equal(teamsChatUnread({...chat,viewpoint:{lastMessageReadDateTime:after}},'me'),false);
 assert.equal(teamsChatUnread({...chat,viewpoint:{lastMessageReadDateTime:before,isHidden:true}},'me'),false);
 assert.equal(teamsChatUnread({...chat,viewpoint:{}},'me'),false);
 assert.equal(teamsChatUnread({...chat,lastMessagePreview:{...chat.lastMessagePreview,from:{user:{id:'me'}}}},'me'),false);
 assert.equal(teamsChatUnread(chat,'me',{chat:after}),false);
 assert.equal(teamsUnreadCount(Array.from({length:110},()=>({...chat,viewpoint:{lastMessageReadDateTime:after}})),'me'),0);
});
test('display settings are independent by user and auto fit responds to viewport and DPR',()=>{
 const data=new Map();globalThis.window={localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)}};
 try{writeCadDisplaySettings({scale:'fit85'},'one');writeCadDisplaySettings({scale:'150'},'two');assert.equal(readCadDisplaySettings('one').scale,'fit85');assert.equal(readCadDisplaySettings('two').scale,'150');assert.equal(readCadDisplaySettings('three').scale,'standard');}finally{delete globalThis.window;}
 assert.equal(effectiveCadScale('autoFit','ordinary',{dpr:1,width:1920,height:1080}),1);
 assert.equal(effectiveCadScale('autoFit','ordinary',{dpr:1.5,width:900,height:420}),420/720);
});
test('home loads from the application graph and mail panes reflow with workspace size',()=>{
 const routes=readFileSync('src/lib/lazyPages.js','utf8'),mail=readFileSync('src/pages/OutlookMail.jsx','utf8'),css=readFileSync('src/components/mail-center.css','utf8');
 assert.match(routes,/import Home from/);assert.match(routes,/loadedModules=new Map\(\[\['Home.jsx'/);
 assert.ok(!routes.includes('?t='));
 assert.match(css,/grid-template-areas:"folders messages reader"/);
 assert.match(css,/@container\(max-width:1100px\)/);
 assert.match(css,/@container\(max-width:680px\)/);
 assert.match(mail,/readerOpen && selected && createPortal/);
 assert.match(mail,/data-reading=/);
});
test('renamed unread module remains available at the previous Vite URL and uses a single context',()=>{
 const compat=readFileSync('src/lib/workspaceUnread.jsx','utf8');
 assert.match(compat,/export \* from ['"]\.\/workspaceUnread\.js['"]/);
 assert.ok(!compat.includes('createContext('));
 for(const file of ['src/Layout.jsx','src/pages/Home.jsx','src/pages/CADCenter.jsx','src/components/NotificationCenter.jsx','src/components/workspace/WorkspaceNav.jsx']){
  assert.match(readFileSync(file,'utf8'),/from ['"]@\/lib\/workspaceUnread\.js['"]/);
 }
});
