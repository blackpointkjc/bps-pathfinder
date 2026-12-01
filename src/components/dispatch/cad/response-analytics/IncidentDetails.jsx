import { easternTimestampMs } from '@/lib/easternTime';
import { duration, outcomeLabel, stampET } from './analyticsFormat';

/** Full incident text and every recorded timestamp, including the external feed closure. */
export default function IncidentDetails({ row, responses = [] }) {
  const timeline = [
    { label: 'Received', at: row.received, note: 'Call received' },
    { label: 'Dispatched', at: row.dispatched, note: `Dispatch ${duration(row.dispatch)}` },
    { label: 'Acknowledged', at: row.acknowledged, note: `Acknowledged ${duration(row.acknowledgement)}` },
    { label: 'On scene', at: row.onScene, note: `Travel ${duration(row.travel)}` },
    { label: 'Officer cleared', at: row.cleared, note: `Clearance ${duration(row.clearance)}` },
    {
      label: 'Agency feed closed',
      at: row.externalClosedAt ? easternTimestampMs(row.externalClosedAt) : null,
      note: 'Informational · not officer clearance',
    },
  ];

  return (
    <div className="ra-details">
      <div className="ra-details-grid">
        <div className="ra-details-item"><span>CAD number</span><b>{row.reference}</b></div>
        <div className="ra-details-item"><span>Incident</span><b>{row.incident || '—'}</b></div>
        <div className="ra-details-item"><span>Property</span><b>{row.propertyLabel}</b></div>
        <div className="ra-details-item"><span>Location</span><b>{row.location || '—'}</b></div>
        <div className="ra-details-item"><span>Feed status</span><b>{row.status || '—'}</b></div>
        <div className="ra-details-item"><span>Outcome</span><b>{outcomeLabel(row.outcome)}</b></div>
        <div className="ra-details-item"><span>Property alerts</span><b>{row.alertCount}</b></div>
        <div className="ra-details-item"><span>Officers</span><b>{row.officers}</b></div>
      </div>

      <div className="ra-details-timeline">
        {timeline.map(entry => (
          <div key={entry.label}>
            <span>{entry.label}</span>
            <b>{entry.at == null ? 'Not recorded' : stampET(entry.at)}</b>
            <small>{entry.note}</small>
          </div>
        ))}
      </div>

      {!!responses.length && (
        <ul className="ra-details-officers">
          {responses.map(response => (
            <li key={response.key}>
              <b>{response.officer}</b>
              <small>
                Ack {duration(response.acknowledgement)} · Travel {duration(response.travel)} · Clearance {duration(response.clearance)} · Total {duration(response.total)}
              </small>
            </li>
          ))}
        </ul>
      )}

      {(!row.complete || row.invalid.length || row.callMissing) && (
        <div className="ra-details-flags">
          {!!row.missing.length && <span className="ra-badge" data-tone="warn">Missing: {row.missingText}</span>}
          {!!row.invalid.length && <span className="ra-badge" data-tone="danger">Invalid: {row.invalid.join('; ')}</span>}
          {row.callMissing && <span className="ra-badge" data-tone="danger">Call record missing</span>}
        </div>
      )}
    </div>
  );
}