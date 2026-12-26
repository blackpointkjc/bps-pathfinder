import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useQuery } from '@tanstack/react-query';
import { listDirectoryUsers } from '@/lib/appDirectory';
import VehicleManagement from '@/components/admin/VehicleManagement';
import MaintenanceTracking from '@/components/dispatch/MaintenanceTracking';
import AdminEquipment from '@/pages/AdminEquipment';
import InlineSection from './InlineSection';
export default function AssetsWorkspace(){
 const {user,isLoadingAuth}=useAuth();
 const [params,setParams]=useSearchParams();
 const view=['maintenance','equipment'].includes(params.get('asset_view'))?params.get('asset_view'):'vehicles';
 const change=id=>{const next=new URLSearchParams(params);next.set('asset_view',id);setParams(next,{replace:true});};
 const allowed=user?.role==='admin'||(user?.additional_roles||[]).some(role=>['full_access','fleet_manager'].includes(role));
 const {data:users=[]}=useQuery({queryKey:['assetPersonnel'],queryFn:()=>listDirectoryUsers('last_name',1000),staleTime:300000,enabled:allowed&&view==='maintenance'});
 if(isLoadingAuth)return <p className="p-4 text-slate-400">Checking asset access…</p>;
 if(!allowed)return <p className="p-4 text-slate-300">Asset management access required.</p>;
 return <div className="space-y-4 p-4 text-white md:p-5">
  <header><h1 className="text-2xl font-bold">Company Assets</h1><p className="mt-1 text-sm text-slate-400">Vehicles, assigned equipment and maintenance in one inventory workspace.</p></header>
  <nav aria-label="Asset management views" className="flex flex-wrap gap-2">{[['vehicles','Vehicles'],['maintenance','Maintenance & service'],['equipment','Equipment & issued property']].map(([id,label])=><button type="button" aria-pressed={view===id} key={id} onClick={()=>change(id)} className="min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold aria-pressed:border-cyan-500 aria-pressed:bg-cyan-950">{label}</button>)}</nav>
  {view==='vehicles'&&<section className="rounded-xl border border-slate-700 bg-slate-900 p-3"><VehicleManagement/></section>}
  {view==='maintenance'&&<MaintenanceTracking units={users}/>}
  {view==='equipment'&&<AdminEquipment embedded/>}
 </div>;
}
