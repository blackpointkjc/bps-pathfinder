import { confirmInApp } from '@/lib/inAppDialog';
import React, { useEffect, useState } from "react";
import { base44, clearBase44ReadCacheMatching } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, MapPin, FileText, ChevronLeft, ChevronRight, Info, ExternalLink, RefreshCw, CalendarDays, Car, Users, ShieldCheck, UserX } from "lucide-react";
import { format, addDays, startOfDay, parseISO } from "date-fns";
import { Badge } from "@/components/ui/badge";
import PullToRefresh from "../components/PullToRefresh";
import { getCurrentDirectoryUser, listOfficerDirectory } from '@/lib/appDirectory';
import { isOperationalOfficer } from '@/lib/directoryUtils';
import { canBeAssignedSupervisor } from '@/lib/supervisorAssignmentPolicy';
import { getOfficerPreviewRequest } from '@/utils/officerPreview';
import { isOvernightShift, linkedShiftPeers, shiftTimeLabel, chronologicalShifts, publishedOfficerShifts } from '@/lib/scheduleLinks';

export default function Schedule() {
  const [currentWeekOffset, setCurrentWeekOffset] = useState(0);
  const [selectedPayrollPeriod] = useState("all");

  const queryClient = useQueryClient(); // Initialize query client

  const { data: user } = useQuery({
    queryKey: ['currentUser'],
    queryFn: () => getCurrentDirectoryUser(),
  });

  const { data: scheduleData = {}, isLoading: schedulesLoading, error: scheduleError } = useQuery({
    queryKey: ['myScheduleData', user?.id, user?.email],
    queryFn: async () => {
      const result = await base44.functions.invoke('getMyScheduleData', getOfficerPreviewRequest());
      let payload = result?.data || result || {};
      if (!Array.isArray(payload.schedules) && payload?.data && typeof payload.data === 'object') payload = payload.data;
      if (payload.error) throw new Error(payload.error);
      return payload;
    },
    enabled: !!user?.email,
    staleTime: 60000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchInterval: 60000,
  });
  useEffect(() => {
    if (!user?.id) return;
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        clearBase44ReadCacheMatching('function:getMyScheduleData:');
        queryClient.invalidateQueries({ queryKey: ['myScheduleData'] });
      }, 800);
    };
    const stops = ['CallOut', 'Schedule', 'ScheduleWeekStatus'].map(name => base44.entities[name].subscribe(refresh));
    window.addEventListener('bps-data-changed', refresh);
    window.addEventListener('bps-operational-resume', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      stops.forEach(stop => typeof stop === 'function' && stop());
      window.removeEventListener('bps-data-changed', refresh);
      window.removeEventListener('bps-operational-resume', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, queryClient]);
  const payrollPeriods = scheduleData.payrollPeriods || [];
  const schedules = scheduleData.schedules || [];
  const allWeekStatuses = scheduleData.weekStatuses || [];

  const { data: companyUsers = [] } = useQuery({
    queryKey: ['officerDirectory', 'scheduleFleet'],
    queryFn: async () => (await listOfficerDirectory('last_name', 1000)).filter(isOperationalOfficer),
    enabled: !!user,
    staleTime: 60000,
  });

  const vehicleAssignments = scheduleData.vehicleAssignments || [];
  const dutySupervisorAssignments = scheduleData.dutySupervisorAssignments || [];
  const scheduleLocations = scheduleData.locations || [];

  // A recorded call-out belongs on the officer's own schedule. Without this the
  // shift still looked like a normal assignment the officer was expected to work.
  const myCallOuts = scheduleData.callOuts || [];

  const callOutForShift = React.useCallback((shift) => {
    const shiftDate = String(shift?.shift_date || '').slice(0, 10);
    if (!shiftDate) return null;
    const shiftSite = normalizeSite(shift?.location);
    return (myCallOuts || []).find(row => {
      if (String(row?.call_out_type || '') !== 'called_out') return false;
      if (row?.voided === true || row?.active === false) return false;
      if (row.original_shift_id) return String(row.original_shift_id) === String(shift.id);
      if (String(row?.call_out_date || '').slice(0, 10) !== shiftDate) return false;
      const site = normalizeSite(row?.location || row?.original_location);
      return !site || !shiftSite || site === shiftSite;
    }) || (shift.attendance_status === 'called_out' ? { reason: 'Call-out recorded for this shift' } : null);
  }, [myCallOuts]);

  const intervalFor = (dateValue, startValue, endValue) => {
    const date = String(dateValue || '').slice(0, 10);
    const start = new Date(`${date}T${String(startValue || '00:00').slice(0,5)}:00`).getTime();
    let end = new Date(`${date}T${String(endValue || '00:00').slice(0,5)}:00`).getTime();
    if (end <= start) end += 24 * 60 * 60 * 1000;
    return [start, end];
  };
  const normalizeSite = value => String(value || '').split(':')[0].split(' - ')[0].trim().toLowerCase();
  const formatWindowTime = timestamp => {
    const value = new Date(timestamp);
    return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
  };
  const dutySupervisorsForShift = shift => {
    const [shiftStart, shiftEnd] = intervalFor(shift.shift_date, shift.start_time, shift.end_time);
    const matches = dutySupervisorAssignments
      .filter(row => {
        if (String(row.status || '').toLowerCase() === 'cancelled') return false;
        if(!companyUsers.some(person=>String(person.email||'').toLowerCase()===String(row.supervisor_email||'').toLowerCase()&&canBeAssignedSupervisor(person)))return false;
        const coverage = String(row.location || 'ALL');
        const locationMatches = coverage === 'ALL' || normalizeSite(coverage) === normalizeSite(shift.location);
        if (!locationMatches) return false;
        const [dutyStart, dutyEnd] = intervalFor(row.assignment_date, row.start_time, row.end_time);
        return dutyStart < shiftEnd && shiftStart < dutyEnd;
      })
      .map(row => {
        const [dutyStart, dutyEnd] = intervalFor(row.assignment_date, row.start_time, row.end_time);
        const overlapStart = Math.max(shiftStart, dutyStart);
        const overlapEnd = Math.min(shiftEnd, dutyEnd);
        return {
          ...row,
          overlapStart,
          overlapEnd,
          shift_window: `${formatWindowTime(overlapStart)}–${formatWindowTime(overlapEnd)}`,
        };
      })
      .sort((a, b) => a.overlapStart - b.overlapStart || a.overlapEnd - b.overlapEnd);

    // Scheduling one supervisor for both ALL and the exact site can create two
    // records for the same time block. Show that supervisor once, preferring the
    // site-specific record, while preserving genuinely different supervisors.
    const unique = new Map();
    matches.forEach(row => {
      const identity = String(row.supervisor_email || row.supervisor_name || row.id || '').toLowerCase();
      const key = `${identity}|${row.overlapStart}|${row.overlapEnd}`;
      const existing = unique.get(key);
      if (!existing || (String(existing.location || 'ALL') === 'ALL' && String(row.location || 'ALL') !== 'ALL')) unique.set(key, row);
    });
    return [...unique.values()];
  };
  const dedicatedSupervisorForShift = shift => {
    const location = scheduleLocations.find(row => normalizeSite(row.site_name) === normalizeSite(shift.location));
    const email = (location?.assigned_supervisors || [])[0];
    if (!email) return null;
    const person = companyUsers.find(row => String(row.email || '').toLowerCase() === String(email).toLowerCase());
    if (!person || !canBeAssignedSupervisor(person)) return null;
    return { email, name: person ? `${person.rank || 'Supervisor'} ${person.last_name || person.first_name || ''}`.trim() : email, location: location?.site_name || shift.location };
  };

  useEffect(() => {
    if (!user?.email) return undefined;
    const unsubscribers = [];
    const subscribe = (entity, handler) => {
      try {
        const unsubscribe = entity.subscribe(handler);
        if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
      } catch (error) {
        console.warn('Schedule realtime subscription unavailable:', error?.message);
      }
    };

    subscribe(base44.entities.Schedule, () => {
      queryClient.invalidateQueries({ queryKey: ['myScheduleData', user.email] });
      queryClient.invalidateQueries({ queryKey: ['openShifts'] });
    });
    subscribe(base44.entities.ScheduleWeekStatus, () => {
      queryClient.invalidateQueries({ queryKey: ['myScheduleData', user.email] });
    });
    subscribe(base44.entities.VehicleAssignment, () => {
      queryClient.invalidateQueries({ queryKey: ['myScheduleData', user.email] });
    });
    subscribe(base44.entities.DutySupervisorAssignment, () => {
      queryClient.invalidateQueries({ queryKey: ['myScheduleData', user.email] });
    });

    return () => unsubscribers.forEach(unsubscribe => unsubscribe());
  }, [user?.email, queryClient]);

  const approvedPTO = scheduleData.approvedPTO || [];
  const ptoLoading = schedulesLoading;

  const getCurrentPayrollPeriod = () => {
    if (!payrollPeriods) return null;
    const today = format(new Date(), 'yyyy-MM-dd');
    return payrollPeriods.find(p => p.start_date <= today && p.end_date >= today);
  };

  const currentPeriod = getCurrentPayrollPeriod();

  // Rolling five-day schedule window. Offset moves in five-day blocks.
  const today = startOfDay(new Date());
  const weekStart = addDays(today, currentWeekOffset * 5);
  const weekEnd = addDays(weekStart, 4);

  const { data: openShifts } = useQuery({
    queryKey: ['openShifts', format(weekStart, 'yyyy-MM-dd'), format(weekEnd, 'yyyy-MM-dd')],
    queryFn: async () => {
      const allSchedules = await base44.entities.Schedule.filter(
        {
          is_open: true,
          officer_email: 'OPEN',
          shift_date: {
            gte: format(weekStart, 'yyyy-MM-dd'),
            lte: format(weekEnd, 'yyyy-MM-dd')
          }
        },
        'shift_date'
      );
      return allSchedules;
    },
    enabled: !!user,
  });

  const claimShiftMutation = useMutation({
    mutationFn: async (shiftId) => {
      const shift = openShifts?.find(s => s.id === shiftId);
      if (!shift) throw new Error('Shift not found');
      
      const result = await base44.functions.invoke('claimOpenShift', { shift_id: shiftId });
      const payload = result?.data || result || {};
      if (payload.error) throw new Error(payload.error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
      queryClient.invalidateQueries({ queryKey: ['openShifts'] });
      alert('Shift claimed successfully! Check your schedule.');
    },
  });

  const weekDays = React.useMemo(() => Array.from({ length: 5 }, (_, index) => addDays(weekStart, index)), [weekStart]);

  const isDatePublished = React.useCallback((dateStr) => {
    if (!dateStr || !allWeekStatuses || !user?.email) return false;
    // ScheduleWeekStatus owns the actual publication window. Do not assume the
    // week starts on Sunday; payroll/schedule periods may start on another day.
    const status = allWeekStatuses.find(item =>
      item?.week_start_date && item?.week_end_date &&
      dateStr >= item.week_start_date && dateStr <= item.week_end_date
    );
    if (!status?.is_ready) return false;
    const heldEmails = new Set([user.email, user.work_email, user.pathfinder_email, user.microsoft_email].filter(Boolean).map(email => String(email).trim().toLowerCase()));
    return !(status.unpublished_officer_emails || []).some(email => heldEmails.has(String(email).trim().toLowerCase()));
  }, [allWeekStatuses, user?.email, user?.work_email, user?.pathfinder_email, user?.microsoft_email]);

  const publishedSchedules = React.useMemo(() => publishedOfficerShifts(schedules, allWeekStatuses, [user?.email,user?.work_email,user?.pathfinder_email,user?.microsoft_email,user?.outlook_email,...(user?.email_aliases || [])]), [schedules, allWeekStatuses, user]);
  const linkedPeers = React.useMemo(() => linkedShiftPeers(publishedSchedules), [publishedSchedules]);

  const visibleSchedules = React.useMemo(() => {
    if (!schedules) return [];
    const windowStartStr = format(weekStart, 'yyyy-MM-dd');
    const windowEndStr = format(weekEnd, 'yyyy-MM-dd');
    return publishedSchedules.filter(s => s.shift_date >= windowStartStr && s.shift_date <= windowEndStr);
  }, [publishedSchedules, weekStart, weekEnd]);

  const publishedOpenShifts = React.useMemo(() => {
    return (openShifts || []).filter(shift => isDatePublished(shift.shift_date));
  }, [openShifts, isDatePublished]);

  const getScheduleForDate = React.useCallback((date) => {
    if (!visibleSchedules) return [];
    const dateStr = format(date, 'yyyy-MM-dd');
    const daySchedules = visibleSchedules.filter(s => s.shift_date === dateStr) || [];
    
    return daySchedules.sort(chronologicalShifts);
  }, [visibleSchedules]);

  const checkPTOForDate = React.useCallback((date) => {
    if (!approvedPTO) return null;
    const dateStr = format(date, 'yyyy-MM-dd');
    return approvedPTO.find(pto => {
      const startDate = pto.start_date.split('T')[0];
      const endDate = pto.end_date.split('T')[0];
      return dateStr >= startDate && dateStr <= endDate;
    });
  }, [approvedPTO]);

  const openInMaps = (location) => {
    const address = location.includes(':')
      ? location.split(':')[1].trim()
      : location.includes(' - ')
      ? location.split(' - ')[1]
      : location;
    const mapsUrl = `https://maps.google.com/maps?q=${encodeURIComponent(address)}`;
    window.open(mapsUrl, '_blank');
  };

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['myScheduleData', user?.id, user?.email] });
    await queryClient.invalidateQueries({ queryKey: ['schedules'] });
    await queryClient.invalidateQueries({ queryKey: ['myApprovedPTO'] });
    await queryClient.invalidateQueries({ queryKey: ['openShifts'] });
    await queryClient.invalidateQueries({ queryKey: ['myVehicleAssignments'] });
    await queryClient.invalidateQueries({ queryKey: ['dutySupervisorAssignments'] });
  };

  const getUserName = (email) => {
    const person = companyUsers.find(u => u.email === email);
    return person ? `${person.rank || 'Officer'} ${person.last_name || person.first_name || ''}`.trim() : email;
  };

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="bps-command-page schedule-dark min-h-screen bg-[#080d16] p-4 text-slate-100 md:p-6">
      <div className="mx-auto max-w-[1600px] space-y-6">
        <section className="rounded-[28px] border border-slate-700/80 bg-[#0d1420] p-5 shadow-2xl md:p-7">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div><div className="text-[11px] font-black uppercase tracking-[.25em] text-cyan-300">Officer Scheduling</div><h1 className="mt-2 text-3xl font-black text-white md:text-4xl">My Schedule</h1><p className="mt-2 text-sm text-slate-400">Rolling five-day view · shifts, partners, fleet assignments, and duty supervisor coverage</p></div>
            <div className="flex items-center gap-2 rounded-xl border border-emerald-800/60 bg-emerald-950/20 px-3 py-2 text-xs font-bold text-emerald-300"><RefreshCw className="h-4 w-4"/><span>Live updates enabled</span></div>
          </div>
        </section>
        {schedules.length > 0 && visibleSchedules.length === 0 && !schedulesLoading && <p role="status" className="rounded-xl border border-amber-700/50 bg-amber-950/20 p-3 text-xs text-amber-200">{schedules.some(s => String(s.shift_date) >= format(weekStart, 'yyyy-MM-dd') && String(s.shift_date) <= format(weekEnd, 'yyyy-MM-dd')) ? 'Shifts exist for these dates, but publication is still restricted for this account. Check the weekly publication status.' : 'Shifts exist for other dates. Use the schedule arrows to view the published period.'}</p>}
        {!!scheduleData.sourceErrors?.length && <div role="status" className="rounded-xl border border-amber-700/60 bg-amber-950/30 p-3 text-sm text-amber-200">The core schedule loaded, but these supporting sections are temporarily unavailable: {scheduleData.sourceErrors.join(', ')}. Refresh to retry.</div>}
        {scheduleError && <div className="rounded-xl border border-red-800 bg-red-950/30 p-3 text-sm text-red-300">Schedule data could not be loaded: {scheduleError.message}</div>}

        {currentPeriod && (
          <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CalendarDays className="w-5 h-5 text-green-700" />
                <div>
                  <p className="font-bold text-emerald-200">Current Payroll Period: {currentPeriod.period_name}</p>
                  <p className="text-sm text-emerald-300">
                    {format(parseISO(currentPeriod.start_date), 'MMM d, yyyy')} - {format(parseISO(currentPeriod.end_date), 'MMM d, yyyy')} (14 days)
                  </p>
                  {currentPeriod.deposit_date && (
                    <p className="mt-1 text-xs text-emerald-400">
                      Direct Deposit: {format(parseISO(currentPeriod.deposit_date), 'MMM d, yyyy')}
                    </p>
                  )}
                </div>
              </div>
              <Badge className="bg-green-600 text-white">Active Period</Badge>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-sm font-semibold text-white">Rolling 5-Day Schedule</div>
          <div className="text-xs text-slate-400">Today starts on the far left. Use the arrows to move backward or forward five days at a time.</div>
        </div>

        {(selectedPayrollPeriod === "all" || !selectedPayrollPeriod) && (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <Button
              variant="outline"
              onClick={() => setCurrentWeekOffset(currentWeekOffset - 1)}
            >
              <ChevronLeft className="mr-1 h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Previous 5 Days</span><span className="sm:hidden">Previous</span>
            </Button>
            <div className="order-first text-center sm:order-none">
              <p className="font-bold text-white">
                {format(weekStart, 'MMM d')} – {format(weekEnd, 'MMM d, yyyy')}
              </p>
              <p className="text-xs text-slate-400 sm:text-sm">
                5-day rolling schedule
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setCurrentWeekOffset(currentWeekOffset + 1)}
            >
              <span className="hidden sm:inline">Next 5 Days</span><span className="sm:hidden">Next</span>
              <ChevronRight className="ml-1 h-4 w-4 sm:ml-2" />
            </Button>
          </div>
        )}



        {(currentWeekOffset !== 0 && (selectedPayrollPeriod === "all" || !selectedPayrollPeriod)) && (
          <div className="flex justify-center">
            <Button
              variant="outline"
              onClick={() => setCurrentWeekOffset(0)}
              className="bg-blue-50 text-blue-700"
            >
              Return to Today
            </Button>
          </div>
        )}


        {/* Open Shifts Section */}
        {publishedOpenShifts.length > 0 && (
          <Card className="border-none shadow-lg bg-gradient-to-r from-green-50 to-blue-50 border-2 border-green-300">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="w-6 h-6 text-green-600" />
                Available Open Shifts
              </CardTitle>
              <p className="text-sm text-slate-600">Claim shifts that work with your schedule</p>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4">
                {publishedOpenShifts.map((shift) => (
                  <div key={shift.id} className="rounded-lg border border-green-800/60 bg-green-950/20 p-4 transition-all hover:border-green-600">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge className="bg-green-600 text-white">Open shift</Badge>
                          {isOvernightShift(shift) && (
                            <Badge className="bg-purple-600 text-white">Overnight</Badge>
                          )}
                        </div>
                        <p className="font-bold text-white">
                          {format(parseISO(shift.shift_date), 'EEEE, MMM d, yyyy')}
                        </p>
                        <p className="text-slate-200">
                          <Clock className="mr-1 inline h-4 w-4" />
                          {shift.start_time} - {shift.end_time}
                        </p>
                        <p className="text-sm text-slate-400">
                          <MapPin className="mr-1 inline h-4 w-4" />
                          {shift.location}
                        </p>
                        {shift.special_instructions && (
                          <p className="text-sm text-blue-700 mt-2 bg-blue-50 p-2 rounded">
                            ℹ️ {shift.special_instructions}
                          </p>
                        )}
                      </div>
                      <Button
                        onClick={async () => {
                          if (await confirmInApp(`Claim this shift on ${format(parseISO(shift.shift_date), 'MMM d, yyyy')} from ${shift.start_time} to ${shift.end_time} at ${shift.location}?`)) {
                            claimShiftMutation.mutate(shift.id);
                          }
                        }}
                        disabled={claimShiftMutation.isPending}
                        className="w-full bg-green-600 hover:bg-green-700 sm:ml-4 sm:w-auto"
                      >
                        {claimShiftMutation.isPending ? 'Claiming...' : 'Claim Shift'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {(schedulesLoading || ptoLoading || !payrollPeriods) && (
          <div className="flex items-center justify-center gap-2 text-slate-500 py-4">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Loading schedule...</span>
          </div>
        )}

        <div className="pb-2">
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 md:grid md:grid-cols-2 md:overflow-visible xl:grid-cols-5">
          {weekDays.map((day) => {
            const daySchedules = getScheduleForDate(day);
            const ptoEntry = checkPTOForDate(day);
            const isToday = format(day, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd');

            return (
              <Card key={day.toString()} className={`w-[calc(100vw-2.5rem)] max-w-[430px] shrink-0 snap-start overflow-hidden border border-slate-800 bg-slate-900 shadow-xl sm:w-[82vw] md:w-auto md:max-w-none md:shrink ${isToday ? 'ring-2 ring-blue-500/70' : ''}`}>
                <CardHeader className={`${isToday ? 'bg-blue-950/40' : ptoEntry ? 'bg-green-950/30' : 'bg-slate-900'} border-b border-slate-800 px-4 py-3`}>
                  <CardTitle className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Calendar className={`h-4 w-4 ${isToday ? 'text-blue-400' : 'text-slate-500'}`} />
                        <span className="truncate text-sm font-black text-white">{format(day, 'EEE')}</span>
                        {isToday && <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold text-blue-300">TODAY</span>}
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-slate-400">{format(day, 'MMM d, yyyy')}</div>
                    </div>
                    {ptoEntry && <Badge className="bg-green-700 text-white">PTO</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-2.5 sm:min-h-[170px] xl:min-h-[190px]">
                  {ptoEntry ? (
                    <div className="rounded-lg border border-green-800/60 bg-green-950/20 py-6 text-center">
                      <p className="mb-2 text-lg font-bold text-green-300">✓ Time Off Approved</p>
                      <p className="text-sm font-semibold text-green-400">{ptoEntry.reason}</p>
                      {ptoEntry.admin_notes && (
                        <p className="mt-2 text-xs text-green-500">Admin Note: {ptoEntry.admin_notes}</p>
                      )}
                    </div>
                  ) : daySchedules.length > 0 ? (
                    <div className="space-y-4">
                      {daySchedules.map((schedule) => {
                        const isOvernight = isOvernightShift(schedule);
                        const related = linkedPeers.get(String(schedule.id)) || [];
                        const isSplitShift = related.length > 0;
                        
                        return (
                          <div key={schedule.id} className={`rounded-xl border p-2.5 ${isSplitShift ? 'border-purple-700/60 bg-purple-950/20' : 'border-blue-700/50 bg-blue-950/20'}`}>
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Clock className={`h-4 w-4 ${isSplitShift ? 'text-purple-400' : 'text-blue-400'}`} />
                                  <span className="text-sm font-black text-white xl:text-[13px]">{schedule.start_time}–{schedule.end_time}</span>
                                </div>
                                {isOvernight && <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold text-blue-300">OVERNIGHT</span>}
                                {related.length > 0 && <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[9px] font-bold text-purple-300">LINKED SPLIT</span>}
                                {callOutForShift(schedule) && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[9px] font-black text-red-300">Called out</span>}
                              </div>
                              {(() => {
                                const callOut = callOutForShift(schedule);
                                if (!callOut) return null;
                                return (
                                  <div className="flex items-start gap-2 rounded-lg border border-red-700/60 bg-red-950/30 px-2.5 py-2">
                                    <UserX className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                                    <div className="min-w-0 break-words">
                                      <div className="text-[9px] font-bold uppercase tracking-wide text-red-400">You called out of this shift</div>
                                      <div className="mt-0.5 text-[11px] font-semibold leading-4 text-red-100">{callOut.reason || 'Call-out on file'}</div>
                                      {callOut.call_out_time && <div className="text-[10px] leading-4 text-red-300/90">Reported {callOut.call_out_time}</div>}
                                    </div>
                                  </div>
                                );
                              })()}
                              <button onClick={() => openInMaps(schedule.location)} className="group flex w-full items-start gap-2 text-left">
                                <MapPin className={`mt-0.5 h-4 w-4 shrink-0 ${isSplitShift ? 'text-purple-400' : 'text-blue-400'}`} />
                                <span className="min-w-0 break-words text-[11px] font-semibold leading-4 text-slate-200 group-hover:text-white">{schedule.location}</span>
                                <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-slate-600 group-hover:text-slate-300" />
                              </button>
                            </div>
                            {related.length > 0 && <div className="mt-2 rounded-lg border border-violet-700/50 bg-violet-950/30 px-2.5 py-2">
                              <div className="text-[10px] font-bold uppercase tracking-wide text-violet-300">Linked shift{related.length > 1 ? 's' : ''}</div>
                              {related.map(row => <div key={row.id} className="mt-1 text-xs text-slate-200">
                                <div className="font-semibold">{format(parseISO(row.shift_date), 'EEE, MMM d')} · {shiftTimeLabel(row)}</div>
                                <div className="break-words text-[11px] text-slate-400">{row.location}</div>
                              </div>)}
                            </div>}
                            {schedule.partner_officer_email && (
                              <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2">
                                <Users className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                <div className="min-w-0"><div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Partner</div><div className="truncate text-[11px] font-semibold text-white">{getUserName(schedule.partner_officer_email)}</div></div>
                              </div>
                            )}
                            {(() => {
                              const duties = dutySupervisorsForShift(schedule);
                              const dedicated = duties.length === 0 ? dedicatedSupervisorForShift(schedule) : null;
                              if (duties.length === 0 && !dedicated?.name) return null;
                              return (
                                <div className="mt-2 flex items-start gap-2 rounded-xl border border-cyan-700/50 bg-cyan-950/20 px-3 py-3">
                                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                                  <div className="min-w-0 flex-1 break-words">
                                    <div className="text-[9px] font-bold uppercase tracking-wide text-cyan-400">
                                      {duties.length > 1 ? `Duty Supervisors (${duties.length})` : duties.length === 1 ? 'Duty Supervisor' : 'Dedicated Site Supervisor'}
                                    </div>
                                    {duties.length > 0 ? (
                                      <div className="mt-1.5 space-y-2">
                                        {duties.map((duty, index) => {
                                          const supervisorName = duty.supervisor_name || getUserName(duty.supervisor_email);
                                          return (
                                            <div key={duty.id || `${duty.supervisor_email}-${duty.overlapStart}-${index}`} className={index ? 'border-t border-cyan-800/50 pt-2' : ''}>
                                              <div className="break-words text-[12px] font-black leading-4 text-cyan-100">{supervisorName}</div>
                                              <div className="mt-1 break-words text-[10px] leading-4 text-cyan-300/90">
                                                Covers your shift {duty.shift_window}{duty.location && duty.location !== 'ALL' ? ` · ${duty.location}` : ' · All sites'}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <>
                                        <div className="mt-0.5 break-words text-[12px] font-black leading-4 text-cyan-100">{dedicated.name}</div>
                                        <div className="mt-1 break-words text-[10px] leading-4 text-cyan-300/90">{dedicated.location} dedicated supervisor</div>
                                      </>
                                    )}
                                    <div className="mt-1.5 text-[9px] font-semibold leading-4 text-cyan-200">Contact the supervisor covering the current portion of your shift for site-specific issues, guidance, or escalation.</div>
                                  </div>
                                </div>
                              );
                            })()}
                            {(() => {
                              const vehicle = vehicleAssignments.find(a =>
                                a.assignment_date === schedule.shift_date &&
                                (a.primary_officer_email === user?.email || a.partner_officer_email === user?.email) &&
                                (!a.start_time || a.start_time === schedule.start_time)
                              );
                              const isPartner = vehicle?.partner_officer_email === user?.email;
                              if (!vehicle) return null;
                              return (
                                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-700/50 bg-amber-950/20 px-2.5 py-2">
                                  <Car className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[9px] font-bold uppercase tracking-wide text-amber-400">Fleet Vehicle</div>
                                    <div className="truncate text-[12px] font-black text-amber-200">{vehicle.vehicle_label}</div>
                                    {vehicle.partner_officer_name && <div className="mt-0.5 truncate text-[9px] text-amber-300/80">Assigned with {isPartner ? vehicle.primary_officer_name : vehicle.partner_officer_name}</div>}
                                  </div>
                                </div>
                              );
                            })()}
                            {schedule.site_details && (
                              <div className="mt-4 p-3 bg-white rounded border border-blue-200">
                                <p className="text-xs text-blue-700 font-medium mb-1 flex items-center gap-1">
                                  <Info className="w-3 h-3" />
                                  Site Details
                                </p>
                                <p className="text-sm text-slate-700">{schedule.site_details}</p>
                              </div>
                            )}
                            {schedule.special_instructions && (
                              <div className="mt-4 p-3 bg-white rounded border border-blue-200">
                                <p className="text-xs text-blue-700 font-medium mb-1 flex items-center gap-1">
                                  <FileText className="w-3 h-3" />
                                  Special Instructions
                                </p>
                                <p className="text-sm text-slate-700">{schedule.special_instructions}</p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 px-3 py-7 text-center">
                      <div className="text-[11px] font-medium text-slate-600">No shift</div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
          </div>
        </div>
      </div>
    </div>
    </PullToRefresh>
  );
}