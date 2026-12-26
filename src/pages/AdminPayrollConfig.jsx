import {useState,useEffect} from 'react';
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {Settings,Save} from 'lucide-react';
import {base44} from '@/api/base44Client';
import {accountingCreate,accountingUpdate} from '@/lib/accountingRecordsApi';
import {canAccessAccounting} from '@/lib/accountingAccess';
import {useAuth} from '@/lib/AuthContext';
const defaults={overtime_threshold_hours:40,overtime_multiplier:1.5,holiday_multiplier:2};
const fields=[['overtime_threshold_hours','Weekly overtime threshold (hours)',1,168,.25],['overtime_multiplier','Overtime multiplier',1,10,.05],['holiday_multiplier','Holiday multiplier',1,10,.05]];
export default function AdminPayrollConfig(){
 const {user}=useAuth();const qc=useQueryClient();const [draft,setDraft]=useState(defaults);const [saved,setSaved]=useState(false);
 const query=useQuery({queryKey:['grossPayrollSettings'],enabled:canAccessAccounting(user),queryFn:async()=>{const result=await base44.functions.invoke('getAccountingData',{scope:'payroll_settings'});const p=result?.data||result||{};if(p.error||p.load_errors?.length)throw new Error(p.error||'Payroll settings unavailable');return p.config||null;},staleTime:60000});
 useEffect(()=>{if(query.isSuccess)setDraft(Object.fromEntries(Object.entries(defaults).map(([key,fallback])=>[key,query.data?.[key]??fallback])));},[query.isSuccess,query.data]);
 const save=useMutation({mutationFn:async()=>{const data=Object.fromEntries(fields.map(([key])=>[key,Number(draft[key])]));for(const [key,label,min,max] of fields)if(!Number.isFinite(data[key])||data[key]<min||data[key]>max)throw new Error(label+' is outside the allowed range.');return query.data?.id?accountingUpdate('PayrollConfig',query.data.id,data):accountingCreate('PayrollConfig',{config_name:'Default',...data});},onSuccess:()=>{setSaved(true);qc.invalidateQueries({queryKey:['grossPayrollSettings']});qc.invalidateQueries({queryKey:['accountingPayroll']});}});
 if(!canAccessAccounting(user))return <div className="p-4">Accounting permission required.</div>;
 return <section className="mx-auto w-full max-w-3xl p-4 text-slate-200"><header className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h1 className="flex items-center gap-2 text-xl font-bold"><Settings size={20}/> Gross payroll settings</h1><p className="text-sm text-slate-400">Calculation rules for payroll transfers. Deductions and tax filing are handled by the external payroll provider.</p></div><Link to="/AccountingPayroll" className="text-sm text-blue-300 underline">Payroll transfer</Link></header>
 {query.isError?<div role="alert" className="rounded-md border border-red-700 p-3">Unable to load payroll settings. <button onClick={()=>query.refetch()} className="underline">Retry</button></div>:<form onSubmit={e=>{e.preventDefault();setSaved(false);save.mutate();}} className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
 {fields.map(([key,label,min,max,step])=><label key={key} className="block space-y-1"><span className="text-sm font-semibold">{label}</span><input required type="number" min={min} max={max} step={step} disabled={query.isPending||save.isPending} value={draft[key]} onChange={e=>{setSaved(false);setDraft(old=>({...old,[key]:e.target.value}));}} className="block w-full max-w-xs rounded-md border border-slate-600 bg-slate-950 px-3 py-2 text-white"/></label>)}
 <button type="submit" disabled={query.isPending||save.isPending} className="inline-flex items-center gap-2 rounded-md bg-blue-200 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"><Save size={16}/>{save.isPending?'Saving…':'Save payroll rules'}</button>{saved&&<p role="status" className="text-sm text-emerald-300">Saved.</p>}{save.isError&&<p role="alert" className="text-sm text-red-300">{save.error.message}</p>}
 </form>}</section>;
}
