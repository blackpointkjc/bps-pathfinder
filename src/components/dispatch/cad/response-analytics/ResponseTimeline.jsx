import { duration, stampET } from './analyticsFormat';

export default function ResponseTimeline({ response }) {
  const stages = [
    ['Assigned', response.assigned, response.dispatch],
    ['Acknowledged', response.acknowledged, response.acknowledgement],
    ['En route', response.enRoute],
    ['On scene', response.onScene, response.drive],
    ['Cleared', response.cleared, response.clearance],
  ];
  return <div className="ra-response-record">
    <header><strong>{response.officer}</strong>{response.clearanceSource && <span>Clearance · {response.clearanceSource}</span>}</header>
    <dl className="ra-details-timeline">
      {stages.map(([label, at, minutes]) => <div key={label} data-recorded={at != null}>
        <dt>{label}</dt>
        <dd>{at == null ? 'No verified time' : stampET(at)}</dd>
        {minutes != null && <small>{duration(minutes)}</small>}
      </div>)}
    </dl>
    {response.cleared == null && response.assignmentReleased != null &&
      <p>Assignment released {stampET(response.assignmentReleased)}</p>}
    {response.total != null && <p>Assigned to cleared · {duration(response.total)}</p>}
  </div>;
}
