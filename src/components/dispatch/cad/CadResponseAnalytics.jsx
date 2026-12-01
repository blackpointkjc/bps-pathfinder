import {useAuth} from '@/lib/AuthContext';
import {canAccessCadAdminPages} from '@/lib/dispatchPermissions';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { formatEasternDateTime } from '@/lib/easternTime';
import { buildPropertyResponseMetrics, responseDuration as duration } from '@/lib/propertyResponseMetrics';
import { Activity, RefreshCw } from 'lucide-react';
import './cad-upgrade.css';

const WINDOWS = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
];

/**
 * Response analytics covers verified property alerts only: the persisted
 * PropertyAlert records, the calls they are attached to (live or archived) and
 * the officer assignments, acknowledgements, arrivals and clearances recorded
 * against those calls. General agency CAD calls are excluded even when assigned.
 */
export default function CadResponseAnalytics(){const {user,isLoadingAuth}=useAuth();if(isLoadingAuth)return null;return canAccessCadAdminPages(user)?<AdminResponseAnalytics/>:<p role="alert">Administrator access required.</p>;}

function AdminResponseAnalytics() {
  const [range, setRange] = useState('7d');
  const selectedWindow = WINDOWS.find(entry => entry.key === range) || WINDOWS[1];

  const query = useQuery({
    queryKey: ['cadPropertyResponseAnalytics', range],
    queryFn: async () => {
      const response = await base44.functions.invoke('getPropertyResponseAnalytics', { range });
      const data = response?.data || {};
      if (data.error) throw new Error(data.error);
      return data;
    },
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });

  const metrics = useMemo(() => buildPropertyResponseMetrics(query.data || {}), [query.data]);

  const kpis = [
    { key: 'dispatch', label: 'Dispatch', note: 'received → assigned' },
    { key: 'acknowledgement', label: 'Acknowledged', note: 'assigned → accepted' },
    { key: 'travel', label: 'Travel', note: 'assigned → on scene' },
    { key: 'clearance', label: 'Clearance', note: 'on scene → cleared' },
    { key: 'total', label: 'Officer response', note: 'assigned → cleared' },
  ].map(kpi => ({ ...kpi, value: metrics.stages[kpi.key]?.median, measured: metrics.stages[kpi.key]?.measured || 0 }));

  const stats = [
    ['Property alerts', metrics.alerts],
    ['Incidents', metrics.incidents],
    ['Officer responses', metrics.officerResponses],
    ['Cleared', metrics.cleared],
    ['Open now', metrics.open],
    ['Missing timestamps', metrics.incomplete],
    ...(metrics.missingCallRecords ? [['Call record missing', metrics.missingCallRecords]] : []),
    ...(metrics.excludedAlerts ? [['Test alerts excluded', metrics.excludedAlerts]] : []),
  ];

  return (
    <section className="cad-analytics">
      <header className="cad-analytics-bar">
        <h2><Activity size={16} /> Response analytics</h2>
        <span className="cad-analytics-note">
          {query.isLoading
            ? 'Measuring verified property alert responses…'
            : `${selectedWindow.label} · verified property alerts only`}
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

      <div className="cad-analytics-stats">
        {stats.map(([label, value]) => <span key={label}>{label} <b>{value}</b></span>)}
      </div>

      {query.isError && <p className="cad-analytics-warning" role="alert">Property alert responses could not be measured. {query.error?.message}</p>}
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
          <div className="cad-panel-bar"><span>Property alert incidents</span><span>{metrics.officerResponses} officer responses</span></div>
          <div className="cad-analytics-table-wrap">
            <table className="cad-analytics-table">
              <thead>
                <tr><th>CAD #</th><th>Property</th><th>Incident</th><th>Officers</th><th>Dispatch</th><th>Travel</th><th>Clearance</th><th>Total</th><th>Missing</th></tr>
              </thead>
              <tbody>
                {metrics.rows.map(row => (
                  <tr key={row.key}>
                    <td>{row.reference}<small>{row.status || 'Status unavailable'}</small></td>
                    <td>{row.propertyLabel}</td>
                    <td>{row.incident}</td>
                    <td>{row.officers}</td>
                    <td>{duration(row.dispatch)}</td>
                    <td>{duration(row.travel)}</td>
                    <td>{duration(row.clearance)}</td>
                    <td>{duration(row.total)}</td>
                    <td>
                      {row.missing.length
                        ? <span className="cad-analytics-missing">{row.missingText}</span>
                        : <span className="cad-analytics-missing" data-complete="true">Complete</span>}
                      {row.callMissing && <small>Call record missing</small>}
                    </td>
                  </tr>
                ))}
                {!metrics.rows.length && (
                  <tr><td colSpan={9}>{query.isLoading ? 'Loading property alert incidents…' : `No verified property alerts in the last ${selectedWindow.label}.`}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cad-analytics-panel">
          <div className="cad-panel-bar"><span>Officer responses</span><span>each response measured separately</span></div>
          <div className="cad-analytics-table-wrap">
            <table className="cad-analytics-table">
              <thead>
                <tr><th>Officer</th><th>CAD #</th><th>Property</th><th>Ack</th><th>Travel</th><th>Clearance</th><th>Total</th><th>Missing</th></tr>
              </thead>
              <tbody>
                {metrics.responses.map(row => (
                  <tr key={row.key}>
                    <td>{row.officer}</td>
                    <td>{row.reference}</td>
                    <td>{row.propertyLabel}</td>
                    <td>{duration(row.acknowledgement)}</td>
                    <td>{duration(row.travel)}</td>
                    <td>{duration(row.clearance)}</td>
                    <td>{duration(row.total)}</td>
                    <td>{row.missing.length ? <span className="cad-analytics-missing">{row.missingText}</span> : <span className="cad-analytics-missing" data-complete="true">Complete</span>}</td>
                  </tr>
                ))}
                {!metrics.responses.length && (
                  <tr><td colSpan={8}>{query.isLoading ? 'Loading officer responses…' : 'No officer responses recorded against property alerts in this window.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cad-analytics-panel cad-analytics-panel-wide">
          <div className="cad-panel-bar"><span>Recently cleared property alerts</span><span>{metrics.cleared} cleared</span></div>
          <div className="cad-analytics-recent">
            {metrics.recent.map(row => (
              <article key={row.key}>
                <div><b>{row.propertyLabel}</b><small>{row.reference} · {row.incident}</small></div>
                <div><time>{row.clearedAt ? `${formatEasternDateTime(row.clearedAt)} ET` : '—'}</time><em>{duration(row.total)}</em></div>
              </article>
            ))}
            {!metrics.recent.length && <p className="cad-analytics-empty">{query.isLoading ? 'Loading cleared property alerts…' : 'No cleared property alerts in this window.'}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}