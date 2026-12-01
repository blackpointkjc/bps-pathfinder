import { Activity, RefreshCw } from 'lucide-react';

export const WINDOWS = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
];

export default function AnalyticsHeader({ range, onRange, onRefresh, isFetching }) {
  return (
    <header className="ra-head">
      <div className="ra-head-id">
        <h2><Activity size={16} aria-hidden="true" /> Response analytics</h2>
        <p>Historical · verified property alerts only · officer lifecycle records · Eastern Time</p>
      </div>
      <div className="ra-head-actions">
        <div className="ra-range" role="group" aria-label="Measurement window">
          {WINDOWS.map(entry => (
            <button
              type="button"
              key={entry.key}
              aria-pressed={range === entry.key}
              onClick={() => onRange(entry.key)}
            >{entry.label}</button>
          ))}
        </div>
        <button type="button" className="ra-refresh" onClick={onRefresh} disabled={isFetching}>
          <RefreshCw size={14} aria-hidden="true" /> {isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    </header>
  );
}