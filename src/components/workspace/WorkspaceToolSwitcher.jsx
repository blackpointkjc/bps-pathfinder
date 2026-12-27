import {Link,useLocation} from 'react-router-dom';
import {createPageUrl} from '@/utils';
import {roleDirectoryForPage} from '@/lib/roleWorkspaceDirectory';
import {workspacePreviewHref} from '@/lib/workspaceRolePreview';
import './tool-family-tabs.css';

export default function WorkspaceToolSwitcher({user,page,previewRole,previewModule}){
 const location=useLocation();
 if(['Home','CADCenter','DispatchCenter'].includes(page))return null;
 const params=new URLSearchParams(location.search);
 const source=params.get('source_page')||page;
 const area=roleDirectoryForPage(user,source,params.get('area'));
 if(!area)return null;
 const to=workspacePreviewHref(createPageUrl('Home')+'?area='+encodeURIComponent(area),previewRole,previewModule);
 return <nav className="pf-tool-family-bar" aria-label="Workspace directory"><Link to={to}>← {area==='admin'?'Administration':area==='supervisor'?'Supervisor tools':area==='officer'?'Officer tools':area==='cad'?'CAD':area==='dispatch'?'Dispatch':'Workspace'} directory</Link></nav>;
}
