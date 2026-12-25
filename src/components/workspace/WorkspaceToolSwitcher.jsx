import {useMemo} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {createPageUrl} from '@/utils';
import {familyPages} from '@/lib/operationsToolFamilies';
import {departmentOperationsModules,isOperationalWorkspacePage,operationalRouteLinks} from '@/lib/departmentWorkspace';
import {UnreadBadge} from '@/lib/workspaceUnread';
import {workspacePreviewHref} from '@/lib/workspaceRolePreview';
import './tool-family-tabs.css';

// Every link is a real, independently permission-checked destination.
// No second sidebar, and no duplicate Teams/legacy tabs.
export default function WorkspaceToolSwitcher({user,page,previewRole,previewModule}){
 const location=useLocation();
 const previewHref=to=>workspacePreviewHref(to,previewRole,previewModule);
 const dispatchContext=new URLSearchParams(location.search).get('workspace')==='dispatch';
 const family=useMemo(()=>departmentOperationsModules(user).flatMap(m=>m.tools).find(t=>familyPages(t).includes(page)),[user,page]);
 if(isOperationalWorkspacePage(page)){
  const links=operationalRouteLinks(user,page,dispatchContext);
  if(links.length<2)return null;
  const dispatch=links[0].page==='DispatchCenter';
  return <nav className="pf-tool-family-bar" aria-label={dispatch?'Dispatch workspace':'CAD workspace'}><strong>{dispatch?'Dispatch':'CAD'}</strong><div className="pf-tool-family-tabs">{links.map(t=><Link key={t.page} to={previewHref(createPageUrl(t.page)+(dispatch&&t.page==='BOLOAlerts'?'?workspace=dispatch':''))} aria-current={page===t.page?'page':undefined}>{t.label}<UnreadBadge page={t.page}/></Link>)}</div></nav>;
 }
 if(!family||family.native||!family.sections||family.sections.length<2||page==='HRCenter')return null;
 const active=family.aliases?.[page]||page;
 return <nav className="pf-tool-family-bar" aria-label={family.label}>
  <strong>{family.label}</strong>
  <div className="pf-tool-family-tabs">{family.sections.map(t=><Link key={t.page} to={previewHref(createPageUrl(t.targetPage||t.page)+(t.query?'?'+t.query:''))} aria-current={active===t.page?'page':undefined}>{t.tabLabel}<UnreadBadge pages={[t.page,...Object.keys(family.aliases||{}).filter(p=>family.aliases[p]===t.page&&family.memberPages.includes(p))]}/></Link>)}</div>
 </nav>;
}
