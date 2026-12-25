import WorkspaceHeader from '@/components/workspace/WorkspaceHeader';
import { canAccessAccounting } from '@/lib/accountingAccess';
import { comparePersonnel } from '@/utils/rankPolicy';
import { confirmInApp } from '@/lib/inAppDialog';
import { useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Clock, Plus, Trash2, Calendar, MapPin, Shield, Edit, X, Save, BadgeDollarSign } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { findDirectoryUser, listDirectoryLocations, listDirectoryUsers } from '@/lib/appDirectory';
import { useAuth } from '@/lib/AuthContext';
import { isOperationalOfficer } from '@/lib/directoryUtils';
import { calculatePaidHours } from '@/lib/payrollCalculations';
import { canManageEmployeeTime } from '@/lib/workspaceAccess';

// Date-range membership is based only on the clock-in calendar date as shown
// in the user's local time zone. An overnight clock-out must not pull a shift
// into the following day's report range.
const getClockInCalendarDate = (clockIn) => {
  if (!clockIn) return '';
  try {
    return format(parseISO(String(clockIn)), 'yyyy-MM-dd');
  } catch {
    return '';
  }
};

export default function ManageTimeEntries() {
  const location = useLocation();
  const navigate = useNavigate();
  const requestedEntryId = new URLSearchParams(location.search).get('entry_id') || '';
  const queueKind = new URLSearchParams(location.search).get('queue_kind') || '';
  const openedEntryRef = useRef('');
  const [entryStart,setEntryStart]=useState('');
  const [entryEnd,setEntryEnd]=useState('');
  const [entryState,setEntryState]=useState('all');
  const [entrySearch,setEntrySearch]=useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedOfficer, setSelectedOfficer] = useState("all");
  const [editingEntry, setEditingEntry] = useState(null);
  const [expandedEntryIds,setExpandedEntryIds]=useState(()=>new Set());
  const [payrollEntryId, setPayrollEntryId] = useState(null);
  const [payrollForm, setPayrollForm] = useState({
    decision: 'relief_delay_approved',
    approved_hours: '',
    reason: '',
    relief_officer_email: 'none',
  });
  const [editFormData, setEditFormData] = useState({
    clock_in: "",
    clock_out: "",
    location: "",
    notes: "",
  });
  const [newEntry, setNewEntry] = useState({
    officer_email: "",
    clock_in: "",
    clock_out: "",
    location: "",
    notes: "",
  });

  const queryClient = useQueryClient();

  const invalidatePayrollViews = () => {
    queryClient.invalidateQueries({ queryKey: ['accountingData'] });
    queryClient.invalidateQueries({ queryKey: ['payrollEntries'] });
    queryClient.invalidateQueries({ queryKey: ['payrollTimeEntries'] });
  };

  const clearTaskDeepLink = () => {
    const params = new URLSearchParams(location.search);
    const before = params.toString();
    ['entry_id', 'record_id', 'queue_task', 'queue_kind'].forEach(param => params.delete(param));
    const after = params.toString();
    if (after !== before) {
      navigate({ pathname: location.pathname, search: after ? `?${after}` : '' }, { replace: true });
    }
  };

  const { user, isLoadingAuth } = useAuth();

  const hasTimeAccess=canManageEmployeeTime(user);
  const hasPayrollAuthority = canAccessAccounting(user);

  // Saving is not a workspace navigation action. Keep the user in the exact
  // HR/direct time-entry surface, even if their highest rank is administrator.
  const finishEntryAction = () => {
    clearTaskDeepLink();
    queryClient.invalidateQueries({ queryKey: ['adminDashboardWorkQueue'] });
    queryClient.invalidateQueries({ queryKey: ['hrOverviewSnapshot'] });
  };

  const { data: allUsers = [], isLoading: usersLoading, error: usersError } = useQuery({
    queryKey: ['appDirectoryUsers', 'manageTimeEntries',user?.id],
    queryFn: () => listDirectoryUsers('last_name', 1000),
    enabled: hasTimeAccess,
    placeholderData: [],
    staleTime: 5 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const { data: locations = [] } = useQuery({
    queryKey: ['activeLocations'],
    queryFn: async () => {
      try {
        const allLocations = await listDirectoryLocations('site_name', 1000);
        if (Array.isArray(allLocations) && allLocations.length) return allLocations.filter(loc => loc.active !== false);
      } catch {}
      const direct = await base44.entities.Location.list('site_name', 1000);
      return (direct || []).filter(loc => loc.active !== false);
    },
    enabled: hasTimeAccess,
    placeholderData: [],
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: hrTimeSnapshot = { entries: [], call_outs: [] }, isPending: timeEntriesPending, error: timeEntriesError, refetch: retryTimeEntries } = useQuery({
    queryKey: ['hrTimeEntriesSnapshot',user?.id],
    queryFn: async () => {
      const result = await base44.functions.invoke('manageHRTimeEntries', { action: 'list' });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      return { entries: payload.entries || [], call_outs: payload.call_outs || [] };
    },
    enabled: hasTimeAccess,
    staleTime: 2 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const allTimeEntries = hrTimeSnapshot.entries || [];
  const timeEntries = allTimeEntries.filter(entry=>{
    const day = getClockInCalendarDate(entry.clock_in);
    const officer=allUsers.find(person=>person.email===entry.officer_email);
    return (selectedOfficer==='all'||entry.officer_email===selectedOfficer)
      &&(!entryStart||day>=entryStart)&&(!entryEnd||day<=entryEnd)
      &&(entryState==='all'||(entryState==='active'?!entry.clock_out:!!entry.clock_out))
      &&[entry.officer_email,officer?.rank,officer?.last_name,officer?.unit_number,entry.location].join(' ').toLowerCase().includes(entrySearch.toLowerCase());
  });

  useEffect(() => {
    if (!hasTimeAccess) return undefined;
    let refreshTimer;
    let unsubscribe;
    const scheduleRefresh = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['hrTimeEntriesSnapshot'] });
      }, 500);
    };
    try { unsubscribe = base44.entities.TimeEntry.subscribe(scheduleRefresh); } catch {}
    return () => {
      window.clearTimeout(refreshTimer);
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [hasTimeAccess, queryClient]);

  const createEntryMutation = useMutation({
    mutationFn: async (data) => {
      const result = await base44.functions.invoke('manageHRTimeEntries', { action: 'create', data });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      const entry = payload.entry;
      
      // Recalculate PTO for the officer if this is a completed shift
      if (data.clock_out && data.officer_email) {
        try {
          await base44.functions.invoke('calculatePTOForOfficer', {
            officer_email: data.officer_email
          });
        } catch (error) {
          console.error('Failed to recalculate PTO:', error);
        }
      }
      
      return entry;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hrTimeEntriesSnapshot'] });
      queryClient.invalidateQueries({ queryKey: ['currentUser'] });
      invalidatePayrollViews();
      setShowAddForm(false);
      setNewEntry({
        officer_email: "",
        clock_in: "",
        clock_out: "",
        location: "",
        notes: "",
      });
    },
  });

  const updateEntryMutation = useMutation({
    mutationFn: async ({ id, data }) => {
      const result = await base44.functions.invoke('manageHRTimeEntries', { action: 'update', id, data });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      const entry = payload.entry;
      
      // Recalculate PTO for the officer if this is a completed shift
      if (data.clock_out && data.officer_email) {
        try {
          await base44.functions.invoke('calculatePTOForOfficer', {
            officer_email: data.officer_email
          });
        } catch (error) {
          console.error('Failed to recalculate PTO:', error);
        }
      }
      
      return entry;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hrTimeEntriesSnapshot'] });
      queryClient.invalidateQueries({ queryKey: ['currentUser'] });
      invalidatePayrollViews();
      setEditingEntry(null);
      finishEntryAction();
      setEditFormData({
        clock_in: "",
        clock_out: "",
        location: "",
        notes: "",
      });
    },
  });

  const deleteEntryMutation = useMutation({
    mutationFn: async (id) => {
      const result = await base44.functions.invoke('manageHRTimeEntries', { action: 'delete', id });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hrTimeEntriesSnapshot'] });
      invalidatePayrollViews();
    },
  });

  const payrollDecisionMutation = useMutation({
    mutationFn: async ({ id, ...decisionData }) => {
      const result = await base44.functions.invoke('manageHRTimeEntries', {
        action: 'payroll_decision',
        id,
        ...decisionData,
      });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hrTimeEntriesSnapshot'] });
      queryClient.invalidateQueries({ queryKey: ['myPerformanceData'] });
      queryClient.invalidateQueries({ queryKey: ['companyAnalyticsData'] });
      queryClient.invalidateQueries({ queryKey: ['roleWorkQueue'] });
      queryClient.invalidateQueries({ queryKey: ['adminDashboardWorkQueue'] });
      queryClient.invalidateQueries({ queryKey: ['hrOverviewSnapshot'] });
      invalidatePayrollViews();
      setPayrollEntryId(null);
      finishEntryAction();
    },
    onError: (error) => {
      alert(error?.message || 'Unable to save the payroll decision');
    },
  });

  const handleAddEntry = (e) => {
    e.preventDefault();

    if (!newEntry.officer_email || !newEntry.clock_in || !newEntry.location) {
      alert("Please fill in all required fields (Officer, Clock In, Location)");
      return;
    }

    createEntryMutation.mutate({
      officer_email: newEntry.officer_email,
      clock_in: new Date(newEntry.clock_in).toISOString(),
      clock_out: newEntry.clock_out ? new Date(newEntry.clock_out).toISOString() : null,
      location: newEntry.location,
      notes: newEntry.notes || "",
    });
  };

  const handleStartEdit = (entry) => {
    setEditingEntry(entry.id);
    setExpandedEntryIds(current=>new Set([...current,String(entry.id)]));
    setEditFormData({
      clock_in: format(parseISO(entry.clock_in), "yyyy-MM-dd'T'HH:mm"),
      clock_out: entry.clock_out ? format(parseISO(entry.clock_out), "yyyy-MM-dd'T'HH:mm") : "",
      location: entry.location,
      notes: entry.notes || "",
    });
  };

  const handleCancelEdit = () => {
    setEditingEntry(null);
    clearTaskDeepLink();
    setEditFormData({
      clock_in: "",
      clock_out: "",
      location: "",
      notes: "",
    });
  };

  const handleSaveEdit = (entry) => {
    if (!editFormData.clock_in || !editFormData.location) {
      alert("Clock In time and Location are required");
      return;
    }

    updateEntryMutation.mutate({
      id: entry.id,
      data: {
        officer_email: entry.officer_email,
        clock_in: new Date(editFormData.clock_in).toISOString(),
        clock_out: editFormData.clock_out ? new Date(editFormData.clock_out).toISOString() : null,
        location: editFormData.location,
        notes: editFormData.notes || "",
      }
    });
  };

  const calculateHours = (clockIn, clockOut) => {
    if (!clockOut) return "Active";
    const diff = parseISO(clockOut).getTime() - parseISO(clockIn).getTime();
    const hours = Math.floor(diff / 1000 / 60 / 60);
    const minutes = Math.floor((diff / 1000 / 60) % 60);
    return `${hours}h ${minutes}m`;
  };

  const getOfficerName = (email) => {
    const officer = findDirectoryUser(allUsers, email);
    if (officer?.last_name) return [officer.rank,officer.last_name].filter(Boolean).join(' ');
    return officer?.full_name || email;
  };

  const openPayrollDecision = (entry) => {
    const actualHours = calculatePaidHours(entry);
    setPayrollEntryId(entry.id);
    setPayrollForm({
      decision: entry.payroll_adjustment_decision || 'relief_delay_approved',
      approved_hours: String(entry.approved_hours_snapshot ?? actualHours.toFixed(2)),
      reason: entry.payroll_adjustment_reason || '',
      relief_officer_email: entry.relief_officer_email || 'none',
    });
  };

  useEffect(() => {
    if (!requestedEntryId) {
      openedEntryRef.current = '';
      return;
    }
    if (!Array.isArray(timeEntries)) return;
    // A queue/deep-link should be handled once. Previously every 30-second
    // time-entry refresh re-ran this effect and forced an HR user's officer
    // filter back to "All Officers".
    if (openedEntryRef.current.startsWith(`${location.search}:`)) return;
    if(!hasTimeAccess)return;
    const entry=allTimeEntries.find(item=>String(item.id)===String(requestedEntryId));
    if(!entry)return;
    if(selectedOfficer!=='all'||entryStart||entryEnd||entrySearch||entryState!=='all'){
      setSelectedOfficer('all');setEntryStart('');setEntryEnd('');setEntrySearch('');setEntryState('all');return;
    }
    const openKey = `${location.search}:${entry.id}`;
    if (openedEntryRef.current === openKey) return;
    openedEntryRef.current = openKey;
    setExpandedEntryIds(current=>new Set([...current,String(entry.id)]));
    if (hasPayrollAuthority && entry.clock_out && queueKind==='late_clock_out') openPayrollDecision(entry);
    else handleStartEdit(entry);
    window.requestAnimationFrame(() => {
      document.getElementById(`time-entry-${entry.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [requestedEntryId, location.search, allTimeEntries, selectedOfficer, entryStart, entryEnd, entrySearch, entryState, hasTimeAccess, hasPayrollAuthority, queueKind]);

  const groupByOfficer = (entries) => {
    const grouped = {};
    entries?.forEach(entry => {
      if (!grouped[entry.officer_email]) {
        grouped[entry.officer_email] = [];
      }
      grouped[entry.officer_email].push(entry);
    });
    return grouped;
  };

  if (isLoadingAuth) return <div className="p-8 text-center text-slate-500">Loading HR access…</div>;
  if (!hasTimeAccess) {
    return (
      <div className="p-8 text-center">
        <Shield className="w-16 h-16 mx-auto mb-4 text-slate-400" />
        <h2 className="text-2xl font-bold text-slate-100 mb-2">Access Required</h2>
        <p className="text-slate-400">You need Human Resources or Admin access to view this page.</p>
      </div>
    );
  }

  const groupedEntries = groupByOfficer(timeEntries);
  const activeOfficers = allUsers.filter(isOperationalOfficer).sort(comparePersonnel);

  return (
    <div className="bps-command-page min-h-screen bg-[#080d16] p-4 text-white md:p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        <WorkspaceHeader eyebrow="Human Resources / Employee time" title="Manage Time Entries" description="Review attendance, correct punches and document changes. Open an entry to edit its full record." metrics={[
          {label:'Entries shown',value:timeEntries.length},{label:'Active shifts',value:timeEntries.filter(e=>!e.clock_out).length},{label:'Completed paid hours',value:timeEntries.filter(e=>e.clock_out).reduce((sum,e)=>sum+calculatePaidHours(e),0).toFixed(2)+' h'}
        ]}><Button variant="outline" onClick={()=>retryTimeEntries()}>Refresh</Button><Button onClick={()=>setShowAddForm(true)} className="bg-cyan-700 hover:bg-cyan-600"><Plus className="mr-2 h-4 w-4"/>Add entry</Button></WorkspaceHeader>
        <div className="grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="text-xs text-slate-400">Find officer or site<Input aria-label="Search time entries" value={entrySearch} onChange={e=>setEntrySearch(e.target.value)} placeholder="Rank, name, unit or property" className="mt-1 bg-slate-950"/></label>
          <label className="text-xs text-slate-400">Officer<select value={selectedOfficer} onChange={e=>setSelectedOfficer(e.target.value)} className="mt-1 h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm"><option value="all">All officers</option>{activeOfficers.map(person=><option key={person.id} value={person.email}>{[person.rank,person.last_name].filter(Boolean).join(' ')}</option>)}</select></label>
          <label className="text-xs text-slate-400">From<Input type="date" value={entryStart} onChange={e=>setEntryStart(e.target.value)} className="mt-1 bg-slate-950"/></label>
          <label className="text-xs text-slate-400">Through<Input type="date" min={entryStart} value={entryEnd} onChange={e=>setEntryEnd(e.target.value)} className="mt-1 bg-slate-950"/></label>
          <label className="text-xs text-slate-400">Entry status<select aria-label="Filter time entry status" value={entryState} onChange={e=>setEntryState(e.target.value)} className="mt-1 h-10 w-full rounded border border-slate-600 bg-slate-950 px-3 text-sm"><option value="all">All entries</option><option value="active">Active shifts</option><option value="completed">Completed shifts</option></select></label>
        </div>

        {timeEntriesError && <div role="alert" className="rounded-xl border border-red-500/50 bg-red-950/40 p-4 text-red-200">Time entries could not load: {timeEntriesError.message}<Button variant="outline" size="sm" className="ml-3" onClick={() => retryTimeEntries()}>Retry</Button></div>}
        {updateEntryMutation.error&&<div role="alert" className="rounded-xl border border-red-500/50 bg-red-950/40 p-4 text-red-200">Time entry could not be saved: {updateEntryMutation.error.message}</div>}
        {showAddForm && (
          <Card className="border-slate-700 bg-slate-900 text-slate-100 shadow-xl">
            <CardHeader className="border-b border-slate-700 bg-slate-800">
              <CardTitle className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-blue-600" />
                Add Time Entry Manually
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6">
              <form onSubmit={handleAddEntry} className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="officer_email">Officer *</Label>
                    <Select
                      value={newEntry.officer_email}
                      onValueChange={(value) => setNewEntry({...newEntry, officer_email: value})}
                      required
                      disabled={usersLoading || !!usersError}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={usersLoading ? "Loading officers..." : usersError ? "Officer directory unavailable" : activeOfficers.length ? "Select officer..." : "No officers found"} />
                      </SelectTrigger>
                      <SelectContent>
                        {activeOfficers.map((u) => (
                          <SelectItem key={u.email} value={u.email}>
                            {u.first_name && u.last_name
                              ? `${u.first_name} ${u.last_name}`
                              : u.full_name || u.email}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {usersError && <p className="text-xs text-red-600">Officer directory failed to load: {usersError.message}</p>}
                    {!usersLoading && !usersError && activeOfficers.length === 0 && <p className="text-xs text-amber-600">No officer records were returned by the company directory.</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="location">Location *</Label>
                    <Select
                      value={newEntry.location}
                      onValueChange={(value) => setNewEntry({...newEntry, location: value})}
                      required
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select location..." />
                      </SelectTrigger>
                      <SelectContent>
                        {locations?.map((loc) => (
                          <SelectItem key={loc.id} value={loc.site_name}>
                            {loc.site_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="clock_in">Clock In *</Label>
                    <Input
                      id="clock_in"
                      type="datetime-local"
                      value={newEntry.clock_in}
                      onChange={(e) => setNewEntry({...newEntry, clock_in: e.target.value})}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="clock_out">Clock Out (Optional)</Label>
                    <Input
                      id="clock_out"
                      type="datetime-local"
                      value={newEntry.clock_out}
                      onChange={(e) => setNewEntry({...newEntry, clock_out: e.target.value})}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="notes">Notes (Optional)</Label>
                  <Textarea
                    id="notes"
                    placeholder="Any notes about this shift..."
                    value={newEntry.notes}
                    onChange={(e) => setNewEntry({...newEntry, notes: e.target.value})}
                    rows={2}
                  />
                </div>

                <div className="flex gap-3 justify-end">
                  <Button type="button" variant="outline" onClick={() => setShowAddForm(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={createEntryMutation.isPending}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {createEntryMutation.isPending ? 'Adding...' : 'Add Entry'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}


        <div className="space-y-6">
          {Object.entries(groupedEntries).map(([officer, entries]) => (
            <Card key={officer} className="border-slate-700 bg-slate-900 text-slate-100 shadow-lg">
              <CardHeader className="border-b border-slate-700 bg-slate-800">
                <CardTitle className="flex items-center justify-between">
                  <span>{getOfficerName(officer)}</span>
                  <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200">
                    {entries.length} entries
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6">
                <div className="space-y-3">
                  {entries.map((entry) => (
                    <details key={entry.id} id={`time-entry-${entry.id}`}  open={expandedEntryIds.has(String(entry.id))||editingEntry===entry.id||payrollEntryId===entry.id||String(entry.id)===String(requestedEntryId)} onToggle={event=>{const nextOpen=event.currentTarget.open;setExpandedEntryIds(current=>{const key=String(entry.id);if(current.has(key)===nextOpen)return current;const next=new Set(current);if(nextOpen)next.add(key);else next.delete(key);return next;});}} className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 hover:bg-slate-800"><div><strong className="text-sm text-white">{entry.location||"Location unavailable"}</strong><p className="mt-1 text-xs text-slate-400">{format(parseISO(entry.clock_in),"MMM d, yyyy h:mm a")} · {entry.clock_out?format(parseISO(entry.clock_out),"h:mm a"):"Still clocked in"}</p></div><div className="text-right"><strong className="text-sm text-cyan-200">{entry.clock_out?calculatePaidHours(entry).toFixed(2)+" paid h":"Active shift"}</strong><p className="mt-1 text-xs text-slate-400">Open record / edit</p></div></summary><div className="border-t border-slate-700 p-3">
                      {editingEntry === entry.id ? (
                        <div className="p-4 bg-blue-50 rounded-lg border-2 border-blue-400">
                          <div className="space-y-3">
                            <div className="grid md:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <Label htmlFor={`edit_clock_in_${entry.id}`} className="text-xs">Clock In *</Label>
                                <Input
                                  id={`edit_clock_in_${entry.id}`}
                                  type="datetime-local"
                                  value={editFormData.clock_in}
                                  onChange={(e) => setEditFormData({...editFormData, clock_in: e.target.value})}
                                  required
                                  className="text-sm"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor={`edit_clock_out_${entry.id}`} className="text-xs">Clock Out</Label>
                                <Input
                                  id={`edit_clock_out_${entry.id}`}
                                  type="datetime-local"
                                  value={editFormData.clock_out}
                                  onChange={(e) => setEditFormData({...editFormData, clock_out: e.target.value})}
                                  className="text-sm"
                                />
                              </div>
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`edit_location_${entry.id}`} className="text-xs">Location *</Label>
                              <Select
                                value={editFormData.location}
                                onValueChange={(value) => setEditFormData({...editFormData, location: value})}
                              >
                                <SelectTrigger className="text-sm">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {locations?.map((loc) => (
                                    <SelectItem key={loc.id} value={loc.site_name}>
                                      {loc.site_name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`edit_notes_${entry.id}`} className="text-xs">Notes</Label>
                              <Textarea
                                id={`edit_notes_${entry.id}`}
                                value={editFormData.notes}
                                onChange={(e) => setEditFormData({...editFormData, notes: e.target.value})}
                                rows={2}
                                className="text-sm"
                              />
                            </div>
                            <div className="flex gap-2 justify-end">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={handleCancelEdit}
                              >
                                <X className="w-4 h-4 mr-1" />
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleSaveEdit(entry)}
                                disabled={updateEntryMutation.isPending}
                                className="bg-green-600 hover:bg-green-700"
                              >
                                <Save className="w-4 h-4 mr-1" />
                                {updateEntryMutation.isPending ? 'Saving...' : 'Save'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                        <div className="flex flex-col gap-4 p-4 bg-slate-950 rounded-lg border border-slate-700 lg:flex-row lg:items-center lg:justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-3 mb-2">
                              <Calendar className="w-4 h-4 text-slate-500" />
                              <p className="font-medium text-slate-100">
                                {format(parseISO(entry.clock_in), 'MMM d, yyyy')}
                              </p>
                              {!entry.clock_out && (
                                <Badge className="bg-green-100 text-green-800 border-green-200">
                                  On Duty
                                </Badge>
                              )}
                              {entry.performance_exception === true && (
                                <Badge className="border-emerald-300 bg-emerald-100 text-emerald-900">
                                  Performance Exempt
                                </Badge>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
                              <div className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {format(parseISO(entry.clock_in), 'h:mm a')}
                                {entry.clock_out && ` - ${format(parseISO(entry.clock_out), 'h:mm a')}`}
                              </div>
                              <div className="flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {entry.location}
                              </div>
                            </div>
                            {entry.notes && (
                              <p className="text-xs text-slate-500 mt-2">{entry.notes}</p>
                            )}
                            {entry.payroll_adjustment_decision && (
                              <div className="mt-3 space-y-1">
                                <p className="text-xs text-slate-400">
                                  Actual {Number(entry.actual_hours_snapshot ?? calculatePaidHours(entry)).toFixed(2)}h · Payroll {Number(entry.approved_hours_snapshot ?? calculatePaidHours(entry)).toFixed(2)}h
                                </p>
                                {entry.payroll_adjustment_reason && (
                                  <p className="text-xs text-slate-500">Reason: {entry.payroll_adjustment_reason}</p>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-4">
                            <div className="text-right">
                              <p className="text-2xl font-bold text-slate-100">
                                {entry.clock_out?calculatePaidHours(entry).toFixed(2)+' paid h':'Active shift'}
                              </p>
                            </div>
                            <div className="flex gap-2">
                              {hasPayrollAuthority && entry.clock_out && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="Review payroll and performance handling"
                                  onClick={() => openPayrollDecision(entry)}
                                  className="border-amber-400 bg-amber-100 font-bold text-amber-950 hover:bg-amber-200"
                                >
                                  <BadgeDollarSign className="mr-1.5 h-4 w-4" />
                                  Review Pay
                                </Button>
                              )}
                              <Button
                                variant="outline"
                                size="icon"
                                onClick={() => handleStartEdit(entry)}
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              <Button
                                variant="destructive"
                                size="icon"
                                onClick={async () => {
                                  if (await confirmInApp("Are you sure you want to delete this time entry?")) {
                                    deleteEntryMutation.mutate(entry.id);
                                  }
                                }}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        </div>
                        {hasPayrollAuthority && entry.clock_out && payrollEntryId === entry.id && (
                          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
                            <div className="grid gap-4 lg:grid-cols-2">
                              <div className="space-y-3 lg:col-span-2">
                                <div>
                                  <Label className="text-base font-bold text-slate-950">Choose the payroll and performance decision</Label>
                                  {queueKind === 'late_clock_out' && String(entry.id) === String(requestedEntryId) && (
                                    <p className="mt-1 text-sm font-medium text-amber-900">This is the late clock-out from the work queue. Saving a decision closes that task automatically.</p>
                                  )}
                                </div>
                                <div className="grid gap-2 md:grid-cols-3">
                                  {[
                                    ['relief_delay_approved', 'Approve late relief', 'Pay all actual hours and do not count the overage against performance.'],
                                    ['pay_overage_with_performance', 'Reject relief — pay and count', 'Pay all actual hours and count the late clock-out in performance.'],
                                    ['deny_overage_pay', 'Limit payroll hours', 'Set the hours payroll will pay; preserve the true clock-in and clock-out record.'],
                                  ].map(([decision, label, detail]) => (
                                    <button
                                      key={decision}
                                      type="button"
                                      onClick={() => setPayrollForm({ ...payrollForm, decision })}
                                      className={`rounded-xl border-2 p-3 text-left transition ${payrollForm.decision === decision ? 'border-amber-500 bg-amber-100 shadow-sm' : 'border-slate-700 bg-white hover:border-amber-300'}`}
                                    >
                                      <span className="block text-sm font-black text-slate-950">{label}</span>
                                      <span className="mt-1 block text-xs leading-5 text-slate-400">{detail}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="rounded-lg border border-slate-700 bg-white p-3">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">True clock record</p>
                                <p className="mt-1 font-semibold text-slate-100">
                                  {format(parseISO(entry.clock_in), 'MMM d, yyyy h:mm a')} – {format(parseISO(entry.clock_out), 'MMM d, yyyy h:mm a')}
                                </p>
                                <p className="text-sm text-slate-400">{calculatePaidHours(entry).toFixed(2)} actual paid hours</p>
                              </div>

                              {payrollForm.decision === 'deny_overage_pay' && (
                                <div className="space-y-2">
                                  <Label htmlFor={`approved_hours_${entry.id}`}>Approved payroll hours</Label>
                                  <Input
                                    id={`approved_hours_${entry.id}`}
                                    type="number"
                                    min="0"
                                    max={calculatePaidHours(entry)}
                                    step="0.01"
                                    value={payrollForm.approved_hours}
                                    onChange={(event) => setPayrollForm({ ...payrollForm, approved_hours: event.target.value })}
                                  />
                                  <p className="text-xs text-slate-500">Payroll uses this value; the true punches above stay unchanged.</p>
                                </div>
                              )}

                              {payrollForm.decision === 'relief_delay_approved' && (
                                <div className="space-y-2">
                                  <Label>Late relief officer (optional)</Label>
                                  <Select
                                    value={payrollForm.relief_officer_email}
                                    onValueChange={(relief_officer_email) => setPayrollForm({ ...payrollForm, relief_officer_email })}
                                  >
                                    <SelectTrigger>
                                      <SelectValue placeholder="Select relief officer" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="none">Not specified</SelectItem>
                                      {activeOfficers
                                        .filter((officer) => officer.email !== entry.officer_email)
                                        .map((officer) => (
                                          <SelectItem key={officer.email} value={officer.email}>
                                            {officer.first_name && officer.last_name
                                              ? `${officer.first_name} ${officer.last_name}`
                                              : officer.full_name || officer.email}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              )}

                              <div className="space-y-2 lg:col-span-2">
                                <Label htmlFor={`payroll_reason_${entry.id}`}>Decision reason *</Label>
                                <Textarea
                                  id={`payroll_reason_${entry.id}`}
                                  rows={3}
                                  placeholder="Explain the relief delay, paid overage, or payroll-hour limit..."
                                  value={payrollForm.reason}
                                  onChange={(event) => setPayrollForm({ ...payrollForm, reason: event.target.value })}
                                />
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                              <Button type="button" variant="outline" onClick={() => { setPayrollEntryId(null); clearTaskDeepLink(); }}>
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                disabled={payrollDecisionMutation.isPending || !payrollForm.reason.trim()}
                                onClick={() => payrollDecisionMutation.mutate({
                                  id: entry.id,
                                  decision: payrollForm.decision,
                                  approved_hours: payrollForm.approved_hours,
                                  reason: payrollForm.reason,
                                  relief_officer_email: payrollForm.relief_officer_email === 'none' ? '' : payrollForm.relief_officer_email,
                                })}
                                className="bg-amber-600 hover:bg-amber-700"
                              >
                                {payrollDecisionMutation.isPending ? 'Saving decision...' : 'Apply decision'}
                              </Button>
                            </div>
                          </div>
                        )}
                        </>
                      )}
                    </div></details>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {!timeEntries?.length && (
          <Card className="border-slate-700 bg-slate-900 text-slate-100 shadow-lg">
            <CardContent className="p-12 text-center">
              <Clock className="w-16 h-16 mx-auto mb-4 text-slate-300" />
              <p role="status" className="text-slate-400">{timeEntriesPending ? 'Loading time entries…' : timeEntriesError ? 'Time entries are unavailable until the connection recovers.' : 'No time entries yet'}</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}