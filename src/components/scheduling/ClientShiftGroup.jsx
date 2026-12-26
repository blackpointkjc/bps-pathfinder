import { shiftTimeLabel } from '@/lib/scheduleLinks';

// A linked group is shown as one assignment, with its real date, time and
// coverage for each authorized segment. Other dates get a continuation marker.
export default function ClientShiftGroup({ segments, date, officerName, unit, showSite = false }) {
  const first = segments[0];
  const continuation = first.shift_date !== date;
  const linked = segments.length > 1;
  const shown = continuation ? segments.filter(row => row.shift_date === date) : segments;
  return <div className={'min-w-0 rounded-lg border p-2.5 ' + (linked ? 'border-violet-800/60 bg-violet-950/40' : 'border-blue-800/60 bg-blue-950/40')}>
    <div className="text-xs font-semibold text-slate-300">{officerName}{unit && <span className="ml-1 text-[10px] text-slate-400">· Unit #{unit}</span>}</div>
    {linked && <div className="mt-1 text-[10px] font-bold text-violet-300">{continuation ? 'Linked coverage · ' + first.shift_date : 'Linked split shift'}</div>}
    {shown.map(row => <div key={row.id} className={'mt-1 border-t pt-1 text-sm font-bold ' + (linked ? 'border-violet-800/30 text-violet-100' : 'border-blue-800/30 text-blue-100')}>
      {linked && <div className="text-[10px] font-medium text-slate-400">{row.shift_date}</div>}
      {shiftTimeLabel(row)}
      {showSite && <div className="text-[10px] font-medium text-violet-300">{String(row.location || '').split(':')[0]}</div>}
    </div>)}
  </div>;
}
