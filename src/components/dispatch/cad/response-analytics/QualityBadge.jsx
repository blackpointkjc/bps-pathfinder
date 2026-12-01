export default function QualityBadge({ row }) {
  if (row.complete) return <span className="ra-badge" data-tone="good">Complete</span>;
  return (
    <div className="ra-quality-badge">
      <span className="ra-badge" data-tone="warn">Missing {row.missing.length}</span>
      <small>{row.missingText || 'No officer timestamps'}</small>
      {!!row.invalid.length && <small className="ra-invalid">Invalid: {row.invalid.join('; ')}</small>}
      {row.callMissing && <small className="ra-invalid">Call record missing</small>}
    </div>
  );
}