import { useState, useEffect, useRef, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { getCurrentDirectoryUser } from '@/lib/appDirectory';
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { QrCode, CheckCircle2, AlertTriangle, MapPin, Clock, List, X, ScanLine, Camera, CameraOff, ChevronDown, ChevronUp, XCircle } from "lucide-react";
import { format, addMinutes } from "date-fns";
import { Html5Qrcode } from "html5-qrcode";
import { subscribeLiveLocation, getLiveLocation, requestFreshLiveLocation, startLiveLocationTracking } from '@/lib/liveLocationService';
import { useAuth } from '@/lib/AuthContext';
import { captureQrFix, scanGpsLabel, snapshotQrFix } from '@/lib/qrScanLocation';
import { stageQRScan, readPendingQRScans, mergeQRScanRows, syncQueuedQRScans } from '@/lib/qrScanOutbox';
import QRPatrolMap from '@/components/qr/QRPatrolMap';
import { readQRReportScans } from '@/lib/qrReportScans';
import { offlineGet, offlinePut } from '@/lib/offlineWork';

// Build rule-driven round slots from shift start.
function getHourlySlots(shiftStart, frequencyMinutes = 60, windowMinutes = 30) {
  const slots = [];
  const now = new Date();
  // First round starts at clock-in time, subsequent rounds every hour after that
  let cursor = new Date(shiftStart);
  let safetyCount = 0;
  while (cursor <= now && safetyCount < 24) {
    safetyCount++;
    const windowEnd = addMinutes(cursor, Math.max(1, Number(windowMinutes || 30)));
    slots.push({
      roundStart: new Date(cursor),
      windowEnd,
      label: format(cursor, 'h:mm a'),
      isOpen: now >= cursor && now <= windowEnd,
      isPast: now > windowEnd,
      isFuture: now < cursor,
    });
    cursor = new Date(cursor.getTime() + Math.max(1, Number(frequencyMinutes || 60)) * 60 * 1000);
  }
  return slots;
}

function HourlyRoundsTracker({ siteCheckpoints, todayScans, shiftStart, activeSiteName, dutyRule }) {
  const [expanded, setExpanded] = useState(true);

  if (!shiftStart) return null;

  const now = new Date();
  const frequencyMinutes = Number(dutyRule?.qr_frequency_minutes || 60);
  const windowMinutes = Number(dutyRule?.qr_window_minutes || 30);
  const slots = getHourlySlots(shiftStart, frequencyMinutes, windowMinutes);
  const explicitIds = new Set((dutyRule?.required_checkpoint_ids || []).map(String));
  const requiredCps = dutyRule
    ? (dutyRule.qr_required === true
        ? (siteCheckpoints || []).filter(c => explicitIds.size ? explicitIds.has(String(c.id)) : c.is_required !== false)
        : [])
    : (siteCheckpoints || []).filter(c => c.is_required !== false);
  const totalRequired = requiredCps.length;

  // For each slot: which required checkpoints were scanned within the 30-min window?
  const slotsWithStatus = slots.map((slot, idx) => {
    const windowScans = (todayScans || []).filter(s => {
      if (s.scan_status !== 'success') return false;
      const t = new Date(s.scanned_at);
      return t >= slot.roundStart && t <= slot.windowEnd;
    });
    const scannedIds = new Set(windowScans.map(s => s.checkpoint_id));
    const cpStatus = requiredCps.map(cp => ({ cp, done: scannedIds.has(cp.id) }));
    const doneCount = cpStatus.filter(x => x.done).length;
    const complete = totalRequired > 0 && doneCount >= totalRequired;
    const partial = doneCount > 0 && !complete;
    const missed = slot.isPast && !complete;
    return { ...slot, cpStatus, doneCount, complete, partial, missed, roundNumber: idx + 1 };
  });

  const completedRounds = slotsWithStatus.filter(s => s.complete).length;

  return (
    <Card className="border-blue-200">
      <CardHeader className="pb-2 cursor-pointer" onClick={() => setExpanded(!expanded)}>
        <CardTitle className="text-sm flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-600" />
          <span className="text-blue-900 font-bold">Patrol Rounds — {activeSiteName}</span>
          <span className="ml-auto text-xs font-semibold text-blue-700">
            {completedRounds}/{slotsWithStatus.length} complete
          </span>
          {expanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </CardTitle>
        <p className="text-xs text-slate-500 mt-0.5 pl-6">{totalRequired > 0 ? `Scan ${totalRequired} required checkpoint${totalRequired !== 1 ? 's' : ''} every ${frequencyMinutes} min within a ${windowMinutes}-min window${Number(dutyRule?.qr_scans_per_shift || 0) > 0 ? ` • minimum ${Number(dutyRule.qr_scans_per_shift)} successful scans this shift` : ''}` : 'No QR duty is currently required by this property rule'}</p>
      </CardHeader>
      {expanded && (
        <CardContent className="p-0">
          <div className="divide-y">
            {slotsWithStatus.map((slot) => (
              <div key={slot.roundNumber} className={`px-4 py-3 ${slot.isOpen ? 'bg-blue-50' : ''}`}>
                {/* Round header */}
                <div className="flex items-center gap-2 mb-2">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    slot.complete ? 'bg-green-500 text-white' :
                    slot.isOpen && slot.partial ? 'bg-amber-400 text-white' :
                    slot.isOpen ? 'bg-blue-500 text-white' :
                    slot.missed ? 'bg-red-400 text-white' :
                    'bg-slate-200 text-slate-500'
                  }`}>
                    {slot.complete ? '✓' : slot.roundNumber}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-slate-800">
                      Round {slot.roundNumber} — {slot.label}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        (until {format(slot.windowEnd, 'h:mm a')})
                      </span>
                    </p>
                    <p className={`text-xs font-medium ${
                      slot.complete ? 'text-green-600' :
                      slot.missed ? 'text-red-500' :
                      slot.isOpen ? 'text-blue-600' :
                      'text-slate-400'
                    }`}>
                      {slot.complete ? `✅ All ${totalRequired} checkpoints scanned` :
                       slot.missed ? `❌ Missed — ${slot.doneCount}/${totalRequired} done` :
                       slot.isOpen ? `🔵 Active now — ${slot.doneCount}/${totalRequired} done` :
                       `Upcoming`}
                    </p>
                  </div>
                </div>
                {/* Per-checkpoint rows for this round */}
                {totalRequired > 0 && (
                  <div className="ml-9 mt-1 divide-y border rounded-lg overflow-hidden">
                    {slot.cpStatus.map(({ cp, done }) => {
                      const scan = (todayScans || []).find(s =>
                        s.checkpoint_id === cp.id &&
                        s.scan_status === 'success' &&
                        new Date(s.scanned_at) >= slot.roundStart &&
                        new Date(s.scanned_at) <= slot.windowEnd
                      );
                      return (
                        <div key={cp.id} className={`flex items-center gap-2 px-3 py-1.5 ${done ? 'bg-white' : slot.missed ? 'bg-red-50' : 'bg-slate-50'}`}>
                          {done
                            ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                            : <XCircle className={`w-3.5 h-3.5 flex-shrink-0 ${slot.missed ? 'text-red-400' : 'text-slate-300'}`} />}
                          <span className={`text-xs flex-1 font-medium ${done ? 'text-green-800' : slot.missed ? 'text-red-700' : 'text-slate-500'}`}>
                            {cp.checkpoint_name}
                          </span>
                          {done && scan
                            ? <span className="text-[10px] text-green-700 font-semibold flex-shrink-0">{scan.scanned_time || format(new Date(scan.scanned_at), 'h:mm a')}</span>
                            : slot.missed
                              ? <span className="text-[10px] font-bold text-red-600 flex-shrink-0">MISSED</span>
                              : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            {slotsWithStatus.length === 0 && (
              <div className="px-4 py-4 text-sm text-slate-500 text-center">No rounds yet — clock in to start</div>
            )}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

export default function QRPatrolScan() {
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [lastScan, setLastScan] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [officerNote, setOfficerNote] = useState("");
  const [gps, setGps] = useState(null);
  const {user:authUser}=useAuth();
  const [pendingScans,setPendingScans]=useState([]);
  const [syncError,setSyncError]=useState('');
  const [offlineContext,setOfflineContext]=useState(null);
  const [connected,setConnected]=useState(()=>navigator.onLine);
  const owner=authUser?.id;
  const refreshPending=useCallback(async()=>{if(!owner)return;try{setPendingScans(await readPendingQRScans(owner));}catch{setPendingScans([]);}},[owner]);
  useEffect(()=>{
    const connectivity=()=>setConnected(navigator.onLine);
    window.addEventListener('online',connectivity);window.addEventListener('offline',connectivity);
    return ()=>{window.removeEventListener('online',connectivity);window.removeEventListener('offline',connectivity);};
  },[]);
  useEffect(()=>{
    setPendingScans([]);setOfflineContext(null);
    if(!owner)return;
    refreshPending();
    offlineGet(owner+':qr-context').then(saved=>{if(saved?.owner===owner&&Date.now()-saved.updatedAt<12*3600000)setOfflineContext(saved.data);}).catch(()=>{});
    window.addEventListener('bps-offline-work-changed',refreshPending);
    return ()=>window.removeEventListener('bps-offline-work-changed',refreshPending);
  },[owner,refreshPending]);

  const scannerRef = useRef(null);
  const html5Ref = useRef(null);
  const cooldownRef = useRef({});
  const processingRef = useRef(false);
  const handlerRef = useRef(null);

  const queryClient = useQueryClient();

  const { data: directoryUser } = useQuery({
    queryKey: ['currentUser'],
    queryFn: () => getCurrentDirectoryUser(),
  });

  const user=directoryUser||authUser;
  const preview=Boolean(user?.__officer_preview||user?.id!==owner);

  // Get active time entry to determine site (optional — used for site context only)
  const activeEntryQuery = useQuery({
    queryKey: ['activeTimeEntry', user?.email],
    queryFn: async () => {
      if (!user?.email) return null;
      const entries = await base44.entities.TimeEntry.filter({ officer_email: user.email }, '-clock_in', 100);
      return entries.find(e => !e.clock_out) || null;
    },
    enabled: !!user?.email,
    refetchInterval: 60000,
    placeholderData: (prev) => prev,
  });

  const activeEntry=connected?activeEntryQuery.data:(activeEntryQuery.data??offlineContext?.activeEntry??null);

  // Extract site name from active entry if available
  const activeSiteName = activeEntry?.location
    ? (activeEntry.location.includes(': ')
        ? activeEntry.location.split(': ')[0].trim()
        : activeEntry.location.split(' - ')[0].trim())
    : null;

  const { data: dutyRule = null } = useQuery({
    queryKey: ['jobDutyRule', activeSiteName],
    queryFn: async () => {
      if (!activeSiteName) return null;
      const rules = await base44.entities.JobDutyRule.filter({ property_site: activeSiteName }, '-updated_date', 20);
      return rules.find(rule => rule.active !== false) || null;
    },
    enabled: !!activeSiteName,
    staleTime: 0,
    refetchInterval: 60000,
  });

  const siteCheckpointsQuery = useQuery({
    queryKey: ['siteCheckpoints', activeSiteName],
    queryFn: async () => {
      if (!activeSiteName) return [];
      return await base44.entities.QRCheckpoint.filter({ property_site: activeSiteName, is_active: true });
    },
    enabled: !!activeSiteName,
    staleTime: 120000,
    placeholderData: (prev) => prev ?? [],
  });

  const siteCheckpoints=connected?(siteCheckpointsQuery.data||[]):(siteCheckpointsQuery.data?.length?siteCheckpointsQuery.data:offlineContext?.site===activeSiteName?offlineContext.checkpoints:[]);
  useEffect(()=>{
    if(!owner||preview||!connected||!activeEntryQuery.isSuccess)return;
    if(activeEntry&&!siteCheckpointsQuery.isSuccess)return;
    const context={activeEntry:activeEntry||null,site:activeSiteName,checkpoints:siteCheckpointsQuery.data||[]};
    setOfflineContext(context);
    offlinePut({key:owner+':qr-context',owner,kind:'snapshot',updatedAt:Date.now(),data:context}).catch(()=>{});
  },[owner,preview,connected,activeEntryQuery.isSuccess,activeEntry?.id,activeEntry?.location,activeSiteName,siteCheckpointsQuery.isSuccess,siteCheckpointsQuery.data]);

  const today = format(new Date(), 'yyyy-MM-dd');

  const { data: todayScans = [] } = useQuery({
    queryKey: ['todayQRScans', user?.email, today],
    queryFn: async () => {
      if (!user?.email) return [];
      return readQRReportScans(base44,{officer_email:user.email,scanned_date:today});
    },
    enabled: !!user?.email,
    refetchInterval: 60000,
    staleTime: 30000,
    placeholderData: (prev) => prev ?? [],
  });

  const { data: teamScans = [] } = useQuery({
    queryKey: ['teamQRScans', activeSiteName, today],
    queryFn: async () => {
      if (!activeSiteName) return [];
      const [siteScans, workEntries] = await Promise.all([
        base44.entities.QRScanEvent.filter({ property_site: activeSiteName, scanned_date: today }, '-scanned_at', 500),
        base44.entities.TimeEntry.list('-clock_in', 500),
      ]);
      const siteKey = value => String(value || '').split(' - ')[0].split(':')[0].trim().toLowerCase();
      const activeSiteKey = siteKey(activeSiteName);
      return (siteScans || []).filter(scan => {
        const stamp = new Date(scan.scanned_at).getTime();
        if (!Number.isFinite(stamp) || scan.scan_status !== 'success') return false;
        return (workEntries || []).some(entry => {
          if (!entry?.clock_in || String(entry.officer_email || '').trim().toLowerCase() !== String(scan.officer_email || '').trim().toLowerCase()) return false;
          if (siteKey(entry.location) !== activeSiteKey) return false;
          const start = new Date(entry.clock_in).getTime();
          const end = entry.clock_out ? new Date(entry.clock_out).getTime() : Date.now();
          return Number.isFinite(start) && Number.isFinite(end) && stamp >= start && stamp <= end;
        });
      });
    },
    enabled: !!activeSiteName,
    refetchInterval: 60000,
    staleTime: 0,
    placeholderData: (prev) => prev ?? [],
  });

  // Keep the device receiver active even before the camera reads the code.
  useEffect(()=>{
    const release=startLiveLocationTracking();
    const unsubscribe=subscribeLiveLocation(setGps);
    return ()=>{unsubscribe();release();};
  },[]);
  const ownDay=scan=>scan.scanned_date===today&&scan.officer_email===user?.email;
  const confirmedScans=todayScans.filter(ownDay);
  const visibleScans=mergeQRScanRows(confirmedScans,pendingScans.filter(ownDay));
  const lastScanEvent=visibleScans.find(s=>s.id===(lastScan?.event?.client_scan_id||lastScan?.event?.id))||lastScan?.event;
  const lastScanStatus=lastScanEvent?.scan_status||lastScan?.status;
  const syncPending=useCallback(async()=>{
    if(!owner||!navigator.onLine)return [];
    try{
      const {records}=await syncQueuedQRScans(base44,owner);
      for(const row of records){const key=['todayQRScans',row.officer_email,row.scanned_date];queryClient.setQueryData(key,old=>[row,...(old||[]).filter(s=>s.id!==row.id&&s.client_scan_id!==row.client_scan_id)]);}
      setSyncError('');
      if(records.length){queryClient.invalidateQueries({queryKey:['todayQRScans']});queryClient.invalidateQueries({queryKey:['teamQRScans']});}
      return records;
    }catch(error){setSyncError(error?.message||'Scan sync has not completed');return [];}
    finally{refreshPending();}
  },[owner,queryClient,refreshPending]);

  // Use subscription to append new scans directly to cache — avoids a full refetch (which causes flicker on 429)
  useEffect(() => {
    if (!user?.email) return;
    const unsub = base44.entities.QRScanEvent.subscribe((event) => {
      if (event.data?.property_site === activeSiteName) {
        queryClient.invalidateQueries({ queryKey: ['teamQRScans', activeSiteName, today] });
      }
      if (event.data?.officer_email !== user.email) return;
      const key = ['todayQRScans', user.email, today];
      if (event.type === 'create') {
        queryClient.setQueryData(key, (old) => {
          if (!old) return [event.data];
          if (old.find(s => s.id === event.data.id)) return old;
          return [event.data, ...old];
        });
      } else if (event.type === 'update') {
        queryClient.setQueryData(key, (old) => {
          if (!old) return old;
          return old.map(s => s.id === event.id ? event.data : s);
        });
      }
    });
    return unsub;
  }, [user?.email, activeSiteName, today, queryClient]);

  const stopCamera = useCallback(async () => {
    setScanning(false);
    if (html5Ref.current) {
      try {
        await html5Ref.current.stop();
        html5Ref.current.clear();
      } catch (_) {}
      html5Ref.current = null;
    }
  }, []);

  const handleScanResult = useCallback(async (decodedText) => {
    if(processingRef.current||!user?.email||!owner||preview)return;
    processingRef.current=true;
    setProcessing(true);
    // Freeze the timestamp and initiate the GPS observation before awaiting the
    // camera, network, checkpoint lookup, or offline synchronization.
    const scannedAt=Date.now(),when=new Date(scannedAt);
    const positionPromise=captureQrFix(scannedAt,getLiveLocation(5000),()=>requestFreshLiveLocation({timeoutMs:5000}));
    try{
      await stopCamera();
      let checkpoint=null;
      if(navigator.onLine){
        try{const records=await base44.entities.QRCheckpoint.filter({qr_unique_id:decodedText},'-created_date',2);checkpoint=records?.[0];}
        catch(error){checkpoint=siteCheckpoints.find(cp=>cp.qr_unique_id===decodedText);if(!checkpoint)throw error;}
      }else checkpoint=siteCheckpoints.find(cp=>cp.qr_unique_id===decodedText);
      if(!checkpoint){
        toast.error(navigator.onLine?'Invalid QR code — checkpoint not found.':'Checkpoint not cached. Reconnect and load the property checkpoints before scanning offline.');
        return;
      }
      let status='success';
      if(checkpoint.is_active===false)status='inactive_checkpoint';
      else if(!activeEntry||String(activeEntry.officer_email||'').toLowerCase()!==String(user.email).toLowerCase()||!activeSiteName||checkpoint.property_site?.trim()!==activeSiteName?.trim())status='outside_property';
      else if((cooldownRef.current[checkpoint.id]&&scannedAt-cooldownRef.current[checkpoint.id]<10*60*1000)||visibleScans.some(s=>s.checkpoint_id===checkpoint.id&&s.scan_status==='success'&&scannedAt-Date.parse(s.scanned_at)>=0&&scannedAt-Date.parse(s.scanned_at)<10*60*1000))status='duplicate';
      const captured=await positionPromise;
      const payload={
        client_scan_id:crypto.randomUUID(),shift_id:activeEntry?.id||'',officer_email:user.email,
        officer_name:[user.rank,user.last_name].filter(Boolean).join(' ')||user.full_name||user.email,
        property_site:activeSiteName||checkpoint.property_site,checkpoint_id:checkpoint.id,qr_unique_id:checkpoint.qr_unique_id,
        checkpoint_name_snapshot:checkpoint.checkpoint_name,location_label_snapshot:checkpoint.location_label,
        scanned_at:when.toISOString(),scanned_date:format(when,'yyyy-MM-dd'),scanned_time:format(when,'HH:mm'),
        device_timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,...captured,
        scan_status:status,duplicate_flag:status==='duplicate',officer_note:officerNote||'',
      };
      let pending;
      try{pending=await stageQRScan(owner,payload);}
      catch(error){
        // On a device that disallows local storage, an online scan can still be
        // sent directly. Do not claim an offline save when storage failed.
        if(!navigator.onLine)throw new Error('Device could not save the offline scan. Reconnect and try again.');
        const record=await base44.entities.QRScanEvent.create(payload);
        pending={...record,id:record.client_scan_id||record.id};
      }
      if(pending.pending_sync){setPendingScans(old=>mergeQRScanRows(old,[pending]));}
      if(status==='success')cooldownRef.current[checkpoint.id]=scannedAt;
      setLastScan({checkpoint,status,time:when,event:pending});
      setOfficerNote('');
      if(pending.pending_sync){
        // Display the recorded pin immediately; sync operates on that identical
        // payload and never queries GPS.
        toast.success('Scan saved on device'+(navigator.onLine?' · syncing':' · pending sync'));
        void syncPending().then(records=>{
          const confirmed=records.find(r=>r.client_scan_id===payload.client_scan_id);
          if(confirmed)setLastScan(previous=>previous?.event?.client_scan_id===payload.client_scan_id?{...previous,status:confirmed.scan_status,event:{...confirmed,id:confirmed.client_scan_id||confirmed.id}}:previous);
        });
      }else{queryClient.setQueryData(['todayQRScans',user.email,payload.scanned_date],old=>[pending,...(old||[]).filter(s=>s.id!==pending.id)]);queryClient.invalidateQueries({queryKey:['teamQRScans']});toast.success('Scan logged');}
      if(status==='outside_property')toast.warning('Scan recorded, but does not count toward this property or shift.');
      else if(status==='duplicate'||status==='inactive_checkpoint')toast.warning('Scan attempt recorded: '+status.replaceAll('_',' '));
      if(captured.gps_capture_status==='unavailable')toast.warning('GPS unavailable — this scan has no verified location pin.');
    }catch(error){toast.error(error?.message||'Scan could not be saved. Please try again.');}
    finally{processingRef.current=false;setProcessing(false);}
  },[activeEntry,activeSiteName,siteCheckpoints,user,owner,preview,officerNote,stopCamera,syncPending,queryClient,visibleScans]);

  handlerRef.current = handleScanResult;

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setLastScan(null);
    processingRef.current = false;

    if(!user?.email||!owner||preview){setCameraError('Sign in as the officer completing the patrol before scanning.');return;}
    if(!navigator.onLine&&(!activeEntry||!siteCheckpoints.length||activeEntry.officer_email!==user.email)){setCameraError('Reconnect and load your active shift and property checkpoints before scanning offline.');return;}
    setScanning(true);
  }, [user,owner,preview,activeEntry,siteCheckpoints]);

  useEffect(() => {
    if (!scanning || !scannerRef.current) return;

    const qr = new Html5Qrcode("qr-scanner-container");
    html5Ref.current = qr;

    qr.start(
      { facingMode: "environment" },
      { fps: 15, qrbox: { width: 250, height: 250 }, aspectRatio: 1.0 },
      (decodedText) => { handlerRef.current(decodedText); },
      () => {}
    ).catch(() => {
      setCameraError("Camera failed to start. Please check permissions and try again.");
      setScanning(false);
      html5Ref.current = null;
    });

    return () => {
      if (html5Ref.current) {
        html5Ref.current.stop().catch(() => {}).finally(() => {
          try { html5Ref.current?.clear(); } catch (_) {}
          html5Ref.current = null;
        });
      }
    };
  }, [scanning]);

  useEffect(() => {
    return () => {
      if (html5Ref.current) {
        html5Ref.current.stop().catch(() => {});
        html5Ref.current = null;
      }
    };
  }, []);

  const successScans = confirmedScans.filter(s=>s.scan_status==='success');
  const totalScans = visibleScans.length;

  const statusColor = (status) => {
    if (status === 'success') return 'border-green-400 bg-green-50';
    if (status === 'outside_property') return 'border-red-400 bg-red-50';
    return 'border-amber-400 bg-amber-50';
  };

  const statusIcon = (status) => {
    if (status === 'success') return <CheckCircle2 className="w-7 h-7 text-green-600 mt-0.5 flex-shrink-0" />;
    if (status === 'outside_property') return <AlertTriangle className="w-7 h-7 text-red-600 mt-0.5 flex-shrink-0" />;
    return <AlertTriangle className="w-7 h-7 text-amber-600 mt-0.5 flex-shrink-0" />;
  };

  return (
    <div className="pf-field-qr-page bps-command-page mx-auto max-w-3xl space-y-4 bg-[#080d16] p-4 pb-10 text-white md:p-6">
      <div className="pf-field-qr-heading flex items-center gap-3 mb-2">
        <div className="bg-blue-600 p-2 rounded-xl">
          <QrCode className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-black text-white">QR Patrol Scan</h1>
          <p className="text-sm text-slate-500">{format(new Date(), 'EEEE, MMMM d, yyyy')}</p>
        </div>
      </div>

      {cameraError && (
        <Alert className="border-red-200 bg-red-50">
          <CameraOff className="w-4 h-4 text-red-600" />
          <AlertDescription className="text-red-800 font-medium">{cameraError}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Card className="border-blue-100">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-blue-600">{successScans.length}</p>
            <p className="text-xs text-slate-500 mt-1">Successful Scans Today</p>
          </CardContent>
        </Card>
        <Card className="border-slate-100">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-slate-700">{totalScans}</p>
            <p className="text-xs text-slate-500 mt-1">Total Attempts Today</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200"><span>{snapshotQrFix(gps,Date.now())?scanGpsLabel(snapshotQrFix(gps,Date.now())):'Waiting for device GPS'}</span>{pendingScans.length>0&&<button type="button" onClick={()=>void syncPending()} className="rounded border border-amber-500 px-2 py-1 text-amber-200">{pendingScans.length} pending sync{connected?' · Retry':''}</button>}</div>
      {syncError&&pendingScans.length>0&&<p role="status" className="rounded-lg border border-amber-600 bg-amber-950 p-2 text-xs text-amber-100">Patrol scans are saved on this device and awaiting sync. {syncError}</p>}
      {/* Hourly rounds tracker — shows per-hour round with all checkpoints, 30-min window */}
      {activeEntry && activeSiteName && siteCheckpoints.length > 0 && (
        <HourlyRoundsTracker
          siteCheckpoints={siteCheckpoints}
          todayScans={teamScans}
          shiftStart={activeEntry.clock_in}
          activeSiteName={activeSiteName}
          dutyRule={dutyRule}
        />
      )}

      {!scanning && !processing && (
        <Button
          onClick={startCamera}
          className="pf-field-qr-primary w-full h-20 text-xl bg-blue-600 hover:bg-blue-700 rounded-2xl shadow-lg"
        >
          <Camera className="w-8 h-8 mr-3" />
          Scan QR Code
        </Button>
      )}

      {processing && (
        <Card className="pf-field-qr-primary border-2 border-blue-300 bg-blue-50">
          <CardContent className="p-6 text-center">
            <div className="w-8 h-8 border-4 border-blue-400 border-t-blue-700 rounded-full animate-spin mx-auto mb-3" />
            <p className="text-blue-800 font-semibold">Processing scan...</p>
          </CardContent>
        </Card>
      )}

      {scanning && (
        <Card className="pf-field-qr-primary border-2 border-blue-400 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between pb-2 bg-blue-600">
            <CardTitle className="text-white flex items-center gap-2 text-base">
              <ScanLine className="w-5 h-5" /> Point camera at QR code
            </CardTitle>
            <Button variant="ghost" size="sm" className="text-white hover:bg-blue-700" onClick={stopCamera}>
              <X className="w-5 h-5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div
              id="qr-scanner-container"
              ref={scannerRef}
              className="w-full bg-black"
              style={{ minHeight: 300 }}
            />
            <div className="p-3 space-y-2 bg-slate-50">
              <Label className="text-xs text-slate-600">Optional note for this scan</Label>
              <Input
                value={officerNote}
                onChange={e => setOfficerNote(e.target.value)}
                placeholder="e.g. Door secured, light out..."
              />
            </div>
          </CardContent>
        </Card>
      )}

      {lastScan && !scanning && !processing && (
        <Card className={`border-2 ${statusColor(lastScanStatus)}`}>
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              {statusIcon(lastScanStatus)}
              <div className="flex-1">
                <p className="font-bold text-slate-900 text-lg">{lastScan.checkpoint.checkpoint_name}</p>
                <p className="text-sm text-slate-600 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> {lastScan.checkpoint.location_label}
                </p>
                <p className="text-sm text-slate-600">{lastScan.checkpoint.property_site}</p>
                <p className="mt-1 text-xs font-semibold text-slate-700">{scanGpsLabel(lastScanEvent)}</p>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                  <Clock className="w-3 h-3" /> {format(lastScan.time, 'h:mm:ss a')}
                </p>
                <div className="flex items-center justify-between mt-3">
                  <Badge className={`${lastScanStatus === 'success' ? 'bg-green-100 text-green-800 border-green-300' : lastScanStatus === 'outside_property' ? 'bg-red-100 text-red-800 border-red-300' : 'bg-amber-100 text-amber-800 border-amber-300'}`}>
                    {lastScanEvent?.pending_sync ? 'Saved on device · pending sync' : lastScanStatus === 'success' ? 'Logged successfully' : lastScanStatus.replace(/_/g, ' ')}
                  </Badge>
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={startCamera}>
                    <Camera className="w-4 h-4 mr-1" /> Scan Next
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {!scanning&&!processing&&<QRPatrolMap scans={lastScanEvent&&!visibleScans.some(s=>s.id===(lastScanEvent.client_scan_id||lastScanEvent.id))?mergeQRScanRows(visibleScans,[lastScanEvent]):visibleScans} title="Today's patrol locations" initialSelected={lastScan?.event?.client_scan_id||lastScan?.event?.id} compact/>}

      {visibleScans.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <List className="w-4 h-4" /> Today's Scan Log ({visibleScans.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y max-h-64 overflow-y-auto">
              {visibleScans.map((scan) => (
                <div key={scan.id} className="flex items-center justify-between px-4 py-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{scan.checkpoint_name_snapshot}</p>
                    <p className="text-xs text-slate-500">{scan.location_label_snapshot}</p>
                    <p className="text-xs text-slate-600">{scanGpsLabel(scan)}{scan.pending_sync?' · pending sync':''}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-600">{scan.scanned_time}</p>
                    <Badge
                      variant="outline"
                      className={`text-xs ${
                        scan.scan_status === 'success'
                          ? 'text-green-700 border-green-300'
                          : scan.scan_status === 'outside_property'
                          ? 'text-red-700 border-red-300'
                          : 'text-amber-700 border-amber-300'
                      }`}
                    >
                      {scan.scan_status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}