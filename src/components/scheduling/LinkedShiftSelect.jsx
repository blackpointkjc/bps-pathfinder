import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { linkedShiftCandidates, shiftTimeLabel, isOvernightShift } from '@/lib/scheduleLinks';

export default function LinkedShiftSelect({ id, shift, schedules, onChange }) {
  const candidates = linkedShiftCandidates(shift, schedules);
  const value = candidates.some(row => String(row.id) === String(shift.linked_shift_id || '')) ? String(shift.linked_shift_id) : shift.linked_shift_id ? '__unavailable__' : '__none__';
  return (
    <div className="space-y-2 rounded-lg border border-violet-700/50 bg-violet-950/20 p-3">
      <Label htmlFor={id}>Link another shift (optional)</Label>
      <Select value={value} onValueChange={value => onChange(value === '__none__' ? '' : value)}>
        <SelectTrigger id={id}><SelectValue placeholder="Select another shift" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">No linked shift</SelectItem>
          {value === "__unavailable__" && <SelectItem value="__unavailable__" disabled>Existing link unavailable</SelectItem>}
          {candidates.map(row => <SelectItem key={row.id} value={String(row.id)}>{row.shift_date} · {shiftTimeLabel(row)} · {String(row.location || '').split(':')[0]}</SelectItem>)}
        </SelectContent>
      </Select>
      <p className="text-xs text-slate-400">Links preserve both start dates, times and sites. {candidates.length ? 'Choose a separate shift for this officer.' : 'No eligible shifts for this officer on this or a neighboring date.'}</p>
      {isOvernightShift(shift) && <p className="text-xs font-semibold text-violet-300">Overnight: ends the following day automatically.</p>}
    </div>
  );
}
