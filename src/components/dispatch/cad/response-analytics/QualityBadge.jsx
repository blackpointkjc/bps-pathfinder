export default function QualityBadge({ row }) {
  if (row.complete && !row.invalid.length && !row.callMissing) return <span className="ra-badge" data-tone="good">Complete</span>;
  return (
    <div className="ra-quality-badge">
      {row.missing.length > 0 && <><span className="ra-badge" data-tone="warn">{row.missing.length} unrecorded</span><small>{row.missingText}</small></>}
      {!!row.invalid.length && <small className="ra-invalid">Invalid: {row.invalid.join('; ')}</small>}
      {row.callMissing && <small className="ra-invalid">Call record missing</small>}
    </div>
  );
}