import { AlertTriangle } from 'lucide-react';
import AnalyticsTable from './AnalyticsTable';
import { stampET } from './analyticsFormat';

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
  { key: 'received', label: 'Received', render: row => stampET(row.receivedAt) },
  { key: 'closed', label: 'Feed closed', render: row => (row.externalClosedAt ? stampET(row.externalClosedAt) : '—') },
  { key: 'officers', label: 'Officers', className: 'ra-num', render: () => '0 · not counted' },
];

export default function UnstaffedTable({ rows, loading, resetKey, hiddenByOfficer = 0 }) {
  return (
    <>
      <p className="ra-notice">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>
          Listed for awareness only. Property alerts with no officer activity are excluded from every
          response median, clearance count and officer denominator.
        </span>
      </p>
      {hiddenByOfficer > 0 && (
        <p className="ra-notice" data-tone="warn">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{hiddenByOfficer} unstaffed {hiddenByOfficer === 1 ? 'alert has' : 'alerts have'} no officer, so an officer filter hides {hiddenByOfficer === 1 ? 'it' : 'them'}.</span>
        </p>
      )}
      <AnalyticsTable
        label="Unstaffed property alerts"
        columns={columns}
        rows={rows}
        rowKey={row => row.key}
        loading={loading}
        resetKey={resetKey}
        empty="No unstaffed property alerts match this selection."
      />
    </>
  );
}