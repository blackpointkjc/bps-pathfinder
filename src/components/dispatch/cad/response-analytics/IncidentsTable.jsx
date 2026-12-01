import AnalyticsTable from './AnalyticsTable';
import IncidentDetails from './IncidentDetails';
import QualityBadge from './QualityBadge';
import { duration, outcomeLabel, outcomeTone, stampET } from './analyticsFormat';

const columns = [
  {
    key: 'reference',
    label: 'CAD #',
    render: row => <div className="ra-ref"><b>{row.reference}</b><small>{row.incident}</small></div>,
  },
  {
    key: 'property',
    label: 'Property',
    render: row => <div className="ra-ref"><span>{row.propertyLabel}</span>{row.location ? <small>{row.location}</small> : null}</div>,
  },
  {
    key: 'outcome',
    label: 'Outcome',
    render: row => (
      <div className="ra-quality-badge">
        <span className="ra-badge" data-tone={outcomeTone(row.outcome)}>{outcomeLabel(row.outcome)}</span>
        {row.externalClosedAt ? <small>Feed closed {stampET(row.externalClosedAt)}</small> : null}
      </div>
    ),
  },
  { key: 'officers', label: 'Officers', className: 'ra-num', render: row => row.officers },
  { key: 'dispatch', label: 'Dispatch', className: 'ra-num', render: row => duration(row.dispatch) },
  { key: 'travel', label: 'Travel', className: 'ra-num', render: row => duration(row.travel) },
  { key: 'clearance', label: 'Clearance', className: 'ra-num', render: row => duration(row.clearance) },
  { key: 'total', label: 'Total', className: 'ra-num', render: row => duration(row.total) },
  { key: 'data', label: 'Data', render: row => <QualityBadge row={row} /> },
];

export default function IncidentsTable({ rows, loading, resetKey, responsesByCall }) {
  return (
    <AnalyticsTable
      label="Officer-handled property alerts"
      columns={columns}
      rows={rows}
      rowKey={row => row.key}
      loading={loading}
      resetKey={resetKey}
      empty="No officer-handled property alerts match this selection."
      renderDetails={row => <IncidentDetails row={row} responses={responsesByCall?.get(row.key) || []} />}
    />
  );
}