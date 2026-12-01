import { duration } from './analyticsFormat';

export default function AnalyticsKpis({ stages, summary }) {
  return (
    <>
      <div className="ra-kpis">
        {stages.map(stage => (
          <article key={stage.key} className="ra-kpi">
            <span>{stage.label}</span>
            <strong>{duration(stage.median)}</strong>
            <small>{stage.note}</small>
            <small className="ra-kpi-sample">{stage.measured} measured</small>
          </article>
        ))}
      </div>
      <div className="ra-quality" aria-label="Selection totals">
        {summary.map(([label, value, note]) => (
          <span key={label}>
            <b>{value}</b>{label}
            {note ? <i>{note}</i> : null}
          </span>
        ))}
      </div>
    </>
  );
}