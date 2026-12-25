import {createContext,useContext} from 'react';
import {Link} from 'react-router-dom';
import {workspacePreviewHref} from '@/lib/workspaceRolePreview';

export const WorkspaceRolePreviewContext=createContext(null);
export default function WorkspaceDestination({tool,to,children,...props}){
 const preview=useContext(WorkspaceRolePreviewContext);
 return <Link {...props} to={workspacePreviewHref(to,preview?.role,preview?.module)} data-preview-tool={preview?.role?tool.page:undefined}>{children}</Link>;
}
