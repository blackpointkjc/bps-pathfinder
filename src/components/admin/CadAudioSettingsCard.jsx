import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { announceVoiceAsync, cancelVoiceEvent, setVoiceRuntimeConfig } from '@/utils/voiceAnnouncer';

import {buildCadVoiceTestScenario,spokenZone} from '../../../base44/shared/cadVoiceWording';
import {runCadVoiceTestScenario} from '@/lib/cadVoiceTestRunner';

const EVENT_TYPES = [
  ['new_call', 'New call'],
  ['priority_call', 'New priority call'],
  ['bolo_published', 'New BOLO'],
  ['unit_dispatched', 'Unit dispatched'],
  ['unit_enroute', 'Unit en route'],
  ['unit_on_scene', 'Unit on scene'],
  ['additional_unit', 'Additional unit'],
  ['unit_reassigned', 'Unit reassigned'],
  ['backup_requested', 'Backup requested'],
  ['officer_emergency', 'Officer emergency'],
  ['welfare_requested', 'Welfare requested'],
  ['welfare_overdue', 'Welfare overdue'],
  ['supervisor_task', 'Supervisor task assigned'],
  ['property_alert', 'Property alert'],
  ['priority_upgraded', 'Priority upgraded'],
  ['call_cancelled', 'Call cancelled'],
  ['call_cleared', 'Call cleared'],
  ['unit_available', 'Officer available'],
  ['no_eligible_unit', 'No eligible unit'],
];

const DEFAULTS = {
  settings_key: 'global',
  enabled: true,
  call_updates_enabled:true,
  acknowledgement_audio_enabled:true,
  volume: 1,
  voice_profile: 'american_ai',
  cancelled_terminology: 'Return 10-8',
  enabled_event_types: EVENT_TYPES.map(([value]) => value),
};

export default function CadAudioSettingsCard({ user }) {
  const [recordId, setRecordId] = useState('');
  const [form, setForm] = useState(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testSteps,setTestSteps]=useState([]);
  const [testResult,setTestResult]=useState('');
  const [testing,setTesting]=useState(false);
  const testSession=useRef(null);
  useEffect(()=>()=>{const session=testSession.current;testSession.current=null;if(session){session.cancelled=true;if(session.eventId)cancelVoiceEvent(session.eventId);}},[]);
  const stopTest=()=>{const session=testSession.current;if(session){session.cancelled=true;if(session.eventId)cancelVoiceEvent(session.eventId);}};
  const runTest=async(beatOnly=false)=>{
    if(testSession.current&&!testSession.current.cancelled)return;
    if(Number(form.volume)<=0){toast.error('Raise the audio volume before testing.');return;}
    const steps=beatOnly?[{id:'beat-pronunciation',label:'Richmond beat pronunciation',message:['112 A','113 B','212 C'].map(beat=>'Zone '+spokenZone(beat)+'.').join(' ')}]:buildCadVoiceTestScenario();
    const session={id:String(Date.now()),cancelled:false,eventId:null};
    testSession.current=session;setTesting(true);setTestResult(beatOnly?'Testing beat pronunciation…':'Running isolated test call…');
    setTestSteps(steps.map(step=>({...step,state:'waiting'})));
    setVoiceRuntimeConfig({volume:form.volume,voiceProfile:form.voice_profile});
    const result=await runCadVoiceTestScenario(steps,{
      isCancelled:()=>session.cancelled,
      onStep:(step,state)=>{if(!session.cancelled)setTestSteps(previous=>previous.map(item=>item.id===step.id?{...item,state}:item));},
      play:async step=>{
        const eventId='cad-voice-test:'+session.id+':'+step.id;
        session.eventId=eventId;
        // Low-priority test traffic never preempts an operational announcement.
        // Timeouts/cancellation affect only this test event, not the CAD queue.
        const timer=window.setTimeout(()=>cancelVoiceEvent(eventId),45000);
        try{return await announceVoiceAsync('Test only. '+step.message,{eventId,force:true,priority:'low',managedRecovery:true,dedupeMs:0,volume:form.volume,voiceProfile:form.voice_profile});}
        finally{window.clearTimeout(timer);session.eventId=null;}
      }
    });
    if(testSession.current!==session)return;
    testSession.current=null;setTesting(false);
    setTestResult(result.passed?(beatOnly?'Beat pronunciation playback completed. Confirm that you heard the grouped radio numbers and phonetic letters.':('Speech engine completed '+result.played+' announcements; '+result.silent+' feed-removal step correctly stayed silent. Confirm that you heard the audio.')):result.stopped?'Test stopped. No operational records were created.':'Speech did not complete at '+(steps.find(step=>step.id===result.failedStep)?.label||'a test step')+'. Check this device’s audio permissions, output and volume, then run again.');
  };

  useEffect(() => {
    let active = true;
    base44.entities.CadAudioSettings.filter({ settings_key: 'global' }, '-updated_date', 1)
      .then(rows => {
        if (!active || !rows?.[0]) return;
        setRecordId(rows[0].id);
        setForm({ ...DEFAULTS, ...rows[0], enabled_event_types: rows[0].enabled_event_types || [] });
      })
      .catch(error => toast.error(error?.message || 'Unable to load CAD audio settings.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const toggleType = value => {
    setForm(current => ({
      ...current,
      enabled_event_types: current.enabled_event_types.includes(value)
        ? current.enabled_event_types.filter(item => item !== value)
        : [...current.enabled_event_types, value],
    }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        settings_key: 'global',
        enabled: form.enabled,
        call_updates_enabled:form.call_updates_enabled!==false,
        acknowledgement_audio_enabled:form.acknowledgement_audio_enabled!==false,
        volume: Number(form.volume),
        voice_profile: form.voice_profile,
        cancelled_terminology: form.cancelled_terminology.trim() || 'Return 10-8',
        enabled_event_types: form.enabled_event_types,
        updated_by: user?.email || user?.id || 'admin',
        updated_at: new Date().toISOString(),
      };
      if (recordId) {
        await base44.entities.CadAudioSettings.update(recordId, payload);
      } else {
        const created = await base44.entities.CadAudioSettings.create(payload);
        setRecordId(created.id);
      }
      setVoiceRuntimeConfig({ volume: payload.volume, voiceProfile: payload.voice_profile });
      toast.success('CAD audio settings saved.');
    } catch (error) {
      toast.error(error?.message || 'Unable to save CAD audio settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Card><CardContent className="p-6 text-sm text-slate-500">Loading CAD audio settings…</CardContent></Card>;

  return (
    <Card className="border-none shadow-xl">
      <CardHeader className="bg-gradient-to-r from-slate-50 to-blue-50">
        <CardTitle className="flex items-center gap-2"><Volume2 className="h-5 w-5 text-blue-600" />CAD Audio Announcements</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 p-6">
        <div className="flex items-center gap-3">
          <Checkbox id="cad-audio-enabled" checked={form.enabled} onCheckedChange={value => setForm({ ...form, enabled: value === true })} />
          <Label htmlFor="cad-audio-enabled">Enable operational audio announcements</Label>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-2 text-sm font-medium">Voice
            <select value={form.voice_profile} onChange={event => setForm({ ...form, voice_profile: event.target.value })} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3">
              <option value="american_ai">American female voice</option>
              <option value="system_default">Device system voice</option>
            </select>
          </label>
          <label className="space-y-2 text-sm font-medium">Volume: {Math.round(Number(form.volume) * 100)}%
            <input type="range" min="0" max="1" step="0.05" value={form.volume} onChange={event => setForm({ ...form, volume: Number(event.target.value) })} className="min-h-11 w-full" />
          </label>
        </div>
        <label className="block space-y-2 text-sm font-medium">Cancellation terminology
          <input value={form.cancelled_terminology} onChange={event => setForm({ ...form, cancelled_terminology: event.target.value })} maxLength={80} className="min-h-11 w-full rounded-md border border-slate-300 px-3" />
        </label>
        <div>
          <p className="mb-3 text-sm font-semibold">Enabled announcement types</p>
          <div className="grid gap-3 sm:grid-cols-2 mb-3">{[['call_updates_enabled','Meaningful active-call updates'],['acknowledgement_audio_enabled','Unit acknowledges assignment']].map(([key,label])=><label key={key} className="flex min-h-10 items-center gap-3 rounded-lg border border-slate-200 p-3 text-sm"><Checkbox checked={form[key]!==false} onCheckedChange={checked=>setForm({...form,[key]:checked===true})}/>{label}</label>)}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {EVENT_TYPES.map(([value, label]) => (
              <label key={value} className="flex min-h-10 items-center gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                <Checkbox checked={form.enabled_event_types.includes(value)} onCheckedChange={() => toggleType(value)} />
                {label}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save CAD Audio Settings'}</Button>
          <Button type="button" variant="outline" disabled={testing} onClick={()=>runTest(false)}><Volume2 className="mr-2 h-4 w-4" />{testing?'Test call running…':'Run test call'}</Button>
          <Button type="button" variant="outline" disabled={testing} onClick={()=>runTest(true)}><Volume2 className="mr-2 h-4 w-4" />Test beat pronunciation</Button>
          {testing&&<Button type="button" variant="outline" onClick={stopTest}>Stop test</Button>}
        </div>
        <p className="text-xs text-slate-500">Richmond radio pronunciation: 112 B — {spokenZone("112 B")}; 212 C — {spokenZone("212 C")}.</p>
        <p className="text-xs text-slate-500">Test call TEST-0001 is an isolated simulation. It uses the production voice queue on this device; it does not create a live CAD call, assign officers, or send alerts.</p>
        {testSteps.length>0&&<section className="rounded-lg border border-slate-200 p-4" aria-label="Test call results"><p role="status" className="mb-3 text-sm font-semibold">{testResult}</p><div className="space-y-2">{testSteps.map(step=><div key={step.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2"><div><p className="text-sm font-medium">{step.label}</p><p className="text-xs text-slate-500">{step.message||'No announcement expected'}</p></div><span className={'shrink-0 text-xs font-semibold '+(['completed','silent'].includes(step.state)?'text-emerald-700':step.state==='failed'?'text-red-700':'text-slate-500')}>{({waiting:'Waiting',playing:'Speaking',completed:'Completed',silent:'Silent — passed',failed:'Not completed'})[step.state]}</span></div>)}</div></section>}
      </CardContent>
    </Card>
  );
}
