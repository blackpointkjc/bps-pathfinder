import { useState } from 'react';
import IncidentsTable from './IncidentsTable';
import ResponsesTable from './ResponsesTable';
import UnstaffedTable from './UnstaffedTable';
import ClearedTable from './ClearedTable';

export default function AnalyticsTabs({ incidents, responses, unstaffed, cleared, responsesByCall, unstaffedHidden, loading, resetKey }) {
  const [tab, setTab] = useState('incidents');

  const tabs = [
    { key: 'incidents', label: 'Officer-handled incidents', count: incidents.length },
    { key: 'responses', label: 'Individual responses', count: responses.length },
    { key: 'unstaffed', label: 'Unstaffed alerts', count: unstaffed.length },
    { key: 'cleared', label: 'Recently cleared', count: cleared.length },
  ];

  return (
    <section className="ra-tables" aria-label="Property response records">
      <div className="ra-tabs" role="tablist" aria-label="Response analytics tables">
        {tabs.map(entry => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            id={`ra-tab-${entry.key}`}
            aria-selected={tab === entry.key}
            aria-controls={`ra-panel-${entry.key}`}
            onClick={() => setTab(entry.key)}
          >
            {entry.label}<b>{entry.count}</b>
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`ra-panel-${tab}`} aria-labelledby={`ra-tab-${tab}`} className="ra-tabpanel">
        {tab === 'incidents' && (
          <IncidentsTable rows={incidents} loading={loading} resetKey={resetKey} responsesByCall={responsesByCall} />
        )}
        {tab === 'responses' && (
          <ResponsesTable rows={responses} loading={loading} resetKey={resetKey} />
        )}
        {tab === 'unstaffed' && (
          <UnstaffedTable rows={unstaffed} loading={loading} resetKey={resetKey} hiddenByOfficer={unstaffedHidden} />
        )}
        {tab === 'cleared' && (
          <ClearedTable responsesByCall={responsesByCall} rows={cleared} loading={loading} resetKey={resetKey} />
        )}
      </div>
    </section>
  );
}