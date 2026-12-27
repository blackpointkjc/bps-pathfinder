import {Link} from 'react-router-dom';
import {createPageUrl} from '@/utils';
import {workspaceTitle} from '@/lib/workspaceAccess';
import {workspacePreviewHref} from '@/lib/workspaceRolePreview';
import './tool-family-tabs.css';

export default function WorkspaceToolSwitcher({user,page,previewRole,previewModule}){
 if(['Home','CADCenter','DispatchCenter'].includes(page))return null;
 const to=workspacePreviewHref(createPageUrl('Home'),previewRole,previewModule);
 return <nav className="pf-tool-family-bar" aria-label="Workspace directory"><Link to={to}>← {workspaceTitle(user)}</Link></nav>;
}
