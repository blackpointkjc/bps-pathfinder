import {useAuth} from '@/lib/AuthContext';
import {canAccessCadAdminPages} from '@/lib/dispatchPermissions';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { formatEasternDateTime } from '@/lib/easternTime';
import { buildResponseMetrics, responseDuration as duration } from '@/lib/cadResponseMetrics';
import { Activity, RefreshCw } from 'lucide-react';
import './cad-upgrade.css';

const WINDOWS = [
  { key: '24h', label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { key: '7d', label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { key: '30d', label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 },
];

const chunk = (list, size) => {
  const out = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
};

// A single malformed value makes the whole $in query fail, which would silently
// drop every call in that batch. Only real record ids are joined.
const isRecordId = value => /^[a-f0-9]{24}$/i.test(value);

/**
 * Response analytics measured from the records officers actually produce:
 * their CallAssignment stamps, the verified CallStatusLog transitions and the
 * DispatchCall timestamps written when a unit is dispatched or clears the call.
 * Monitored agency incidents are reported as volume only — they carry no BPS
 * response, so including them was what made every stage read as blank.
 */
export default function CadResponseAnalytics(){const {user,isLoadingAuth}=useAuth();if(isLoadingAuth)return null;return canAccessCadAdminPages(user)?<AdminResponseAnalytics/>:<p role="alert">Administrator access required.</p>;}

function AdminResponseAnalytics() {
  const [range, setRange] = useState('7d');
  const selectedWindow = WINDOWS.find(entry => entry.key === range) || WINDOWS[1];

  const query = useQuery({
    queryKey: ['cadResponseAnalytics', range],
    queryFn: async () => {
      const since = new Date(Date.now() - selectedWindow.ms).toISOString();
      const results = await Promise.allSettled([
        base44.entities.CallAssignment.filter({ assigned_at: { $gte: since } }, { sort: '-assigned_at', limit: 500 }),
        base44.entities.CallStatusLog.filter({ created_date: { $gte: since } }, { sort: '-created_date', limit: 1000 }),
        base44.entities.DispatchCall.count({ created_date: { $gte: since } }),
      ]);
      const labels = ['Assignments', 'Status transitions', 'Monitored calls'];
      const warnings = results.flatMap((result, index) => result.status === 'rejected' ? [labels[index] + ' unavailable'] : []);
      if (results.every(result => result.status === 'rejected')) throw new Error(warnings.join('; '));

      const page = index => results[index].status === 'fulfilled' ? (results[index].value?.items || []) : [];
      const assignments = page(0);
      const logs = page(1);
      const monitored = results[2].status === 'fulfilled' ? (results[2].value || 0) : 0;

      const ids = [...new Set([...assignments, ...logs].map(row => String(row.call_id || '')).filter(isRecordId))].slice(0, 200);
      const callResults = await Promise.allSettled(chunk(ids, 50).map(batch => Promise.allSettled([
        base44.entities.DispatchCall.filter({ id: { $in: batch } }, { limit: 50 }),
        base44.entities.CallHistory.filter({ original_call_id: { $in: batch } }, { limit: 50 }),
      ])));
      const calls = callResults.flatMap(result => result.status === 'fulfilled'
        ? result.value.flatMap(inner => inner.status === 'fulfilled' ? (inner.value?.items || []) : [])
        : []);

      return { assignments, logs, calls, monitored, warnings };
    },
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });

  const metrics = useMemo(() => buildResponseMetrics(query.data || {}), [query.data]);

  const kpis = [
    { key: 'dispatch', label: 'Dispatch', note: 'received → assigned' },
    { key: 'ack', label: 'Acknowledged', note: 'assigned → accepted' },
    { key: 'travel', label: 'Travel', note: 'assigned → on scene' },
    { key: 'clearance', label: 'Clearance', note: 'on scene → cleared' },
    { key: 'total', label: 'Total response', note: 'received → cleared' },
  ].map(kpi => {
    const field = kpi.key === 'ack' ? 'acknowledgement' : kpi.key;
    return { ...kpi, value: metrics.stages[field]?.median, measured: metrics.stages[field]?.measured || 0 };
  });

  return (
    <section className="cad-analytics">
      <header className="cad-analytics-bar">
        <h2><Activity size={16} /> Response analytics</h2>
        <span className="cad-analytics-note">
          {query.isLoading
            ? 'Measuring recorded officer activity…'
            : `${selectedWindow.label} · ${metrics.handled} officer-handled · ${metrics.cleared} cleared · ${metrics.monitored} CAD incidents monitored`}
        </span>
        <div className="cad-analytics-range" role="group" aria-label="Measurement window">
          {WINDOWS.map(entry => (
            <button
              type="button"
              key={entry.key}
              aria-pressed={range === entry.key}
              onClick={() => setRange(entry.key)}
            >{entry.label}</button>
          ))}
        </div>
        <button type="button" onClick={() => query.refetch()} disabled={query.isFetching}>
          <RefreshCw size={14} /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {query.isError && <p className="cad-analytics-warning" role="alert">Response records could not be measured. {query.error?.message}</p>}
      {!!query.data?.warnings?.length && <p className="cad-analytics-warning" role="alert">Partial sample: {query.data.warnings.join('; ')}. Missing data is not counted as zero.</p>}

      <div className="cad-analytics-kpis">
        {kpis.map(kpi => (
          <div key={kpi.key} className="cad-analytics-kpi">
            <span>{kpi.label}</span>
            <strong>{duration(kpi.value)}</strong>
            <small>median · {kpi.note}</small>
            <small>{kpi.measured} measured</small>
          </div>
        ))}
      </div>

      <div className="cad-analytics-grid">
        <div className="cad-analytics-panel">
          <div className="cad-panel-bar"><span>Officer-handled incidents</span><span>{metrics.open} open now</span></div>
          <div className="cad-analytics-table-wrap">
            <table className="cad-analytics-table">
              <thead>
                <tr><th>CAD #</th><th>Incident</th><th>Agency</th><th>Dispatched</th><th>On scene</th><th>Total</th></tr>
              </thead>
              <tbody>
                {metrics.rows.map(row => (
                  <tr key={row.key}>
                    <td>{row.reference}</td>
                    <td>{row.incident}</td>
                    <td>{row.agency}</td>
                    <td>{duration(row.dispatch)}</td>
                    <td>{duration(row.travel)}</td>
                    <td>{duration(row.total)}</td>
                  </tr>
                ))}
                {!metrics.rows.length && (
                  <tr><td colSpan={6}>{query.isLoading ? 'Loading officer-handled incidents…' : `No officer-handled incidents in the last ${selectedWindow.label}.`}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="cad-analytics-panel">
          <div className="cad-panel-bar"><span>Recently cleared</span></div>
          <div className="cad-analytics-recent">
            {metrics.recent.map(row => (
              <article key={row.key}>
                <div><b>{row.incident}</b><small>{row.reference} · {row.agency}</small></div>
                <div><time>{row.clearedAt ? `${formatEasternDateTime(row.clearedAt)} ET` : '—'}</time><em>{duration(row.total)}</em></div>
              </article>
            ))}
            {!metrics.recent.length && <p className="cad-analytics-empty">{query.isLoading ? 'Loading cleared calls…' : 'No cleared officer-handled calls in this window.'}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}