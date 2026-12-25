// Check the real Vite HTTP responses, not just Rollup's production build.
// By default, check the application entry, critical pages and their complete
// static module graph. Additional paths, including cached Vite URLs, may be
// provided on the command line.
import ts from 'typescript';
const origin = new URL(process.env.PATHFINDER_PREVIEW_URL || 'http://127.0.0.1:5173');
const start = ['/src/main.jsx','/src/pages/Home.jsx','/src/lib/workspaceUnread.jsx','/src/pages/CADCenter.jsx','/src/pages/DispatchCenter.jsx','/src/pages/OutlookMail.jsx','/src/pages/OfficerInbox.jsx',...process.argv.slice(2)];
const visited=new Set(),parentByPath=new Map(),failures=[],pending=[];
function enqueue(value,parent=origin.href){
 if(!value||(!value.startsWith('.')&&!value.startsWith('/')))return;
 const url = new URL(value,parent);
 if(url.origin!==origin.origin || visited.has(url.href))return;
 visited.add(url.href);pending.push(url);parentByPath.set(url.href,parent);
}
for(const path of start)enqueue(path);
let loaded=0;
async function inspect(url){
 try {
  const response=await fetch(url,{headers:{accept:'*/*'},signal:AbortSignal.timeout(25000)});
  const type = response.headers.get('content-type') || '';
  const body = await response.text();
  if(!response.ok || !/javascript|ecmascript/i.test(type) || /^\s*<!doctype html/i.test(body)){
   throw new Error('HTTP '+response.status+' '+type+' '+body.slice(0,140).replace(/\s+/g,' '));
  }
  loaded++;
  // Avoid parsing inline source maps, but check all transformed static imports.
  const js=body.split('\n//# sourceMappingURL=')[0];
  const source=ts.createSourceFile(url.pathname,js,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
  for(const statement of source.statements){
   if((ts.isImportDeclaration(statement)||ts.isExportDeclaration(statement)) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)){
    enqueue(statement.moduleSpecifier.text,url.href);
   }
  }
 } catch(error){failures.push({url:url.pathname+url.search,via:parentByPath.get(url.href),error:error.message});}
}
while(pending.length)await Promise.all(pending.splice(0,8).map(inspect));
console.log('Preview static module graph:',loaded,'JavaScript responses,',failures.length,'failures;',visited.size,'distinct URLs checked.');
for(const error of failures)console.error(JSON.stringify(error));
if(failures.length)process.exitCode=1;
