import AnalyticsTable from './AnalyticsTable';
import IncidentDetails from './IncidentDetails';
import QualityBadge from './QualityBadge';
import { duration, stampET } from './analyticsFormat';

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
  { key: 'cleared', label: 'Officer cleared', render: row => stampET(row.clearedAt) },
  { key: 'officers', label: 'Officers', className: 'ra-num', render: row => row.officers },
  { key: 'total', label: 'Total', className: 'ra-num', render: row => duration(row.total) },
  { key: 'data', label: 'Data', render: row => <QualityBadge row={row} /> },
];

export default function ClearedTable({ rows, loading, resetKey, responsesByCall }) {
  return (
    <AnalyticsTable
      label="Recently officer-cleared property alerts"
      columns={columns}
      rows={rows}
      rowKey={row => row.key}
      renderDetails={row => <IncidentDetails row={row} responses={responsesByCall?.get(row.key) || []} />}
      loading={loading}
      resetKey={resetKey}
      empty="No officer-cleared property alerts match this selection."
    />
  );
}