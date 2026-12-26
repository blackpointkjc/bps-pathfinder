import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {base44} from '@/api/base44Client';
import {Button} from '@/components/ui/button';
export default function AdminContactInquiries({user}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const client=useQueryClient();
 const query=useQuery({queryKey:['adminContactInquiries',user?.id],enabled:open&&user?.role==='admin',queryFn:()=>base44.entities.ContactInquiry.filter({notification_status:{$in:['pending','failed']}},'-created_date',100),staleTime:60000,retry:false});
 if(user?.role!=='admin')return null;
 async function deliver(id){setBusy(id);setError('');try{const result=await base44.functions.invoke('notifyNewInquiry',{inquiryId:id});const data=result.data||result;if(!data.success)throw Error(data.error||'Delivery failed');await client.invalidateQueries({queryKey:['adminContactInquiries',user.id]});}catch(e){setError(e.message||'Delivery failed. Try again.');}finally{setBusy('');}}
 return <section className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-slate-100"><div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-sm">Website inquiries</h2><Button size="sm" variant="outline" onClick={()=>setOpen(v=>!v)}>{open?'Close':'Review pending'}</Button></div>{open&&<div className="mt-3 space-y-2">{error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}{query.isLoading?<p>Loading inquiries…</p>:query.error?<p>Could not load inquiries.</p>:!(query.data||[]).length?<p className="text-slate-400 text-sm">No pending inquiries.</p>:(query.data||[]).map(row=><div key={row.id} className="rounded-md border border-slate-700 p-3"><div className="flex flex-wrap justify-between gap-2"><strong>{row.name}</strong><Button size="sm" disabled={!!busy} onClick={()=>deliver(row.id)}>{busy===row.id?'Sending…':'Send to management'}</Button></div><p className="text-sm text-slate-300">{row.email} · {row.service_interest}</p><p className="text-sm whitespace-pre-wrap break-words">{row.message}</p></div>)}</div>}</section>;
}
