import {useEffect} from 'react';
import {recordToolVisit,usageStorage} from '@/lib/workspaceToolUsage';
import {Link,Navigate} from 'react-router-dom';
import {GraduationCap,Home,LogOut,UserRound} from 'lucide-react';
import {canAccessPage,workspaceTitle,exclusiveIdentity} from '@/lib/workspaceAccess';
import {useMobileFieldLayout} from '@/hooks/useMobileFieldLayout';
import AcceptableUseGate from '../AcceptableUseGate.jsx';

// Approved student/visitor accounts use the same Home directory without
// mounting the staff shell, operational monitors or staff-only navigation.
export default function RestrictedWorkspaceLayout({user,logout,currentPageName,children}){
 const mobileField=useMobileFieldLayout();
 const identity=exclusiveIdentity(user);
 useEffect(()=>{if(canAccessPage(user,currentPageName))recordToolVisit(usageStorage(),user,currentPageName);},[user?.id,currentPageName]);
 const Icon=identity==='student'?GraduationCap:UserRound;
 const label=workspaceTitle(user);
 if(!canAccessPage(user,currentPageName)){
  if(canAccessPage(user,'Home'))return <Navigate to="/Home" replace/>;
  return <div className="fixed inset-0 grid place-items-center bg-slate-950 text-slate-100"><div className="text-center"><h1 className="text-lg font-semibold">No workspace access</h1><button type="button" onClick={()=>logout(true)} className="mt-4 rounded border px-4 py-2">Sign out</button></div></div>;
 }
 const home=currentPageName==='Home';
 return <AcceptableUseGate user={user}><div data-mobile-field={mobileField?'true':undefined} className="cad-app fixed inset-0 flex overflow-hidden bg-[#0b1420] text-slate-100">
  <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
   <header className="flex min-h-14 flex-none items-center justify-between gap-3 border-b border-slate-700 bg-[#0d1726] px-3 md:px-5">
    <Link to="/Home" aria-current={home?'page':undefined} className="inline-flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-blue-400/60 bg-blue-600/20 px-3 text-sm font-semibold text-blue-50"><Home size={17}/><span>{label}</span></Link>
    <div className="flex flex-none items-center gap-2">{!home&&<span className="hidden items-center gap-2 text-sm text-slate-300 sm:flex"><Icon size={17}/>{identity==='student'?'My training':'Visitor services'}</span>}<button type="button" onClick={()=>logout(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-600 px-3 text-sm" aria-label="Sign out"><LogOut size={16}/><span className="hidden sm:inline">Sign out</span></button></div>
   </header>
   <main data-page={currentPageName} className={'mobile-field-content min-h-0 min-w-0 flex-1 overflow-y-auto '+(home?'bg-[#0b1420] text-slate-100':'bg-slate-50 text-slate-900')} style={{containerType:'inline-size'}}>{children}</main>
  </section>
 </div></AcceptableUseGate>;
}
