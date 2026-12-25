import {createContext,useContext} from 'react';
import {Link} from 'react-router-dom';

// A role preview has no navigable live-tool URLs. The exact same UI can
// inspect a destination and its subfunctions without mounting that page.
export const WorkspaceRolePreviewContext=createContext(null);
export default function WorkspaceDestination({tool,to,children,...props}){
 const preview=useContext(WorkspaceRolePreviewContext);
 if(preview)return <button type="button" {...props} data-preview-tool={tool.page} onClick={()=>preview.inspect(tool)}>{children}</button>;
 return <Link {...props} to={to}>{children}</Link>;
}
