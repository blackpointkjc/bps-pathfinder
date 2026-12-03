import AnalyticsTable from './AnalyticsTable';
import ResponseTimeline from './ResponseTimeline';
import QualityBadge from './QualityBadge';
import { duration } from './analyticsFormat';

const columns = [
  {
    key: 'officer',
    label: 'Officer',
    render: row => <div className="ra-ref"><b>{row.officer}</b>{row.unitId && row.unitId !== row.officer ? <small>{row.unitId}</small> : null}</div>,
  },
  {
    key: 'reference',
    label: 'CAD #',
    render: row => <div className="ra-ref"><span>{row.reference}</span><small>{row.incident}</small></div>,
  },
  {
    key: 'property',
    label: 'Property',
    render: row => <div className="ra-ref"><span>{row.propertyLabel}</span></div>,
  },
  { key: 'acknowledgement', label: 'Ack', className: 'ra-num', render: row => duration(row.acknowledgement) },
  { key: 'travel', label: 'Travel', className: 'ra-num', render: row => duration(row.travel) },
  { key: 'clearance', label: 'Clearance', className: 'ra-num', render: row => duration(row.clearance) },
  { key: 'total', label: 'Total', className: 'ra-num', render: row => duration(row.total) },
  { key: 'data', label: 'Data', render: row => <QualityBadge row={row} /> },
];

export default function ResponsesTable({ rows, loading, resetKey }) {
  return (
    <AnalyticsTable
      label="Individual officer responses"
      columns={columns}
      rows={rows}
      rowKey={row => row.key}
      renderDetails={row => <ResponseTimeline response={row} />}
      loading={loading}
      resetKey={resetKey}
      empty="No officer responses recorded against property alerts in this selection."
    />
  );
}