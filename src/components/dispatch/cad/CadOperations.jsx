import { lazy, Suspense, useMemo, useState } from 'react';
import { ArrowUpRight, List, Map as MapIcon, Users } from 'lucide-react';
import { cadPriority, cadReferenceValue } from '@/lib/cadOperationalStatus';
import { assignedCadUnitIds, isOpenIncident, isVerifiedPropertyCall, recentPropertyRows } from '@/lib/cadWorkspaceModel';
import { signedInCommandUnits, unitDutyLabel, unitPresence } from '@/lib/cadUnitPresentation';

const TacticalCommandMap = lazy(() => import('../TacticalCommandMap'));
const priorityOrder = ['critical','high','medium','low'];

export default function CadOperations({ calls, units, propertyIds, loading, propertyLog, onOpenCall, onOpenUnit, onMap }) {
  const [scope, setScope] = useState('property');
  const [panel, setPanel] = useState('calls');
  const [selectedId, setSelectedId] = useState(null);
  const incidents = useMemo(() => calls.filter(isOpenIncident).sort((a, b) =>
    priorityOrder.indexOf(cadPriority(a)) - priorityOrder.indexOf(cadPriority(b))
  ), [calls]);
  const liveProperty = incidents.filter(call => isVerifiedPropertyCall(call, propertyIds));
  const recentProperty = recentPropertyRows(propertyLog?.rows || []);
  const property = [...new Map([...recentProperty, ...liveProperty].map(call => [String(call.id), call])).values()];
  const propertyKeys = new Set(property.map(call => String(call.id)));
  const agency = incidents.filter(call => !propertyKeys.has(String(call.id)));
  const queue = scope === 'property' ? property : agency;
  const selected = incidents.find(call => call.id === selectedId);
  const roster = useMemo(() => signedInCommandUnits(units), [units]);
  const visibleUnits = useMemo(() => units.filter(unit => unit.live_location_hidden !== true), [units]);

  return <div className="cad-operations" data-panel={panel}>
    <div className="cad-operations-mobile" role="group" aria-label="Operations panels">
      {[['calls', 'Calls', List], ['map', 'Map', MapIcon], ['units', 'Units', Users]].map(([id, label, Icon]) =>
        <button type="button" key={id} aria-pressed={panel === id} onClick={() => setPanel(id)}>
          <Icon size={16} aria-hidden="true" />{label}
        </button>)}
    </div>
    <section className="cad-operations-calls" aria-label="Active call queue">
      <header><h2>{scope === 'property' ? 'Property calls · last 12 hours' : 'Active agency calls'}</h2>{scope === 'property' && <button type="button" onClick={propertyLog?.refresh}
        disabled={propertyLog?.refreshing}>{propertyLog?.refreshing ? 'Refreshing…' : 'Refresh'}</button>}</header>
      <div className="cad-operations-scopes" role="group" aria-label="Call source">
        <button type="button" aria-pressed={scope === 'property'} onClick={() => setScope('property')}>Property <b>{property.length}</b></button>
        <button type="button" aria-pressed={scope === 'agency'} onClick={() => setScope('agency')}>Government Agency <b>{agency.length}</b></button>
      </div>
      <div className="cad-operations-scroll" tabIndex={0} role="region" aria-label="Call list">
        {scope === 'property' && propertyLog?.error && <p role="status">{propertyLog.error}</p>}
        {queue.map(call => {
          const priority = cadPriority(call);
          const unitCount = scope === 'property' ? assignedCadUnitIds(call).length : 0;
          return <div className="cad-operations-call" key={call.id} data-priority={priority} data-selected={selectedId === call.id}>
            <button type="button" aria-pressed={selectedId === call.id} onClick={() => {
              if (!isOpenIncident(call)) { onOpenCall(call); return; }
              setSelectedId(call.id);
              setPanel('map');
            }}>
              <span className="cad-operations-priority">{String(priority).toUpperCase()}</span>
              <span><b>{call.incident || 'Call for service'}</b><small>{call.location || 'Location pending'}</small>
                <small>{cadReferenceValue(call)} · {isOpenIncident(call) ? call.status || 'Reported' : 'Closed'}{unitCount ? ' · ' + unitCount + (unitCount === 1 ? ' unit' : ' units') : ''}</small></span>
            </button>
            <button type="button" title="Open incident record" aria-label={'Open incident ' + cadReferenceValue(call)} onClick={() => onOpenCall(call)}>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>;
        })}
        {!queue.length && <p role="status">{loading || (scope === 'property' && propertyLog?.loading) ? 'Loading calls…' : scope === 'property' ? (propertyLog?.error ? 'Reconnecting to the property log…' : 'No property calls in the last 12 hours.') : 'No active government agency calls.'}</p>}
      </div>
    </section>
    <section className="cad-operations-map" aria-label="Operations map">
      <header><h2>{selected ? cadReferenceValue(selected) : 'Live operations map'}</h2>
        <button type="button" onClick={selected ? () => onOpenCall(selected) : onMap}>{selected ? 'Open incident' : 'Navigation'} <ArrowUpRight size={13} /></button>
      </header>
      <Suspense fallback={<p role="status">Loading map…</p>}>
        <TacticalCommandMap calls={incidents} units={visibleUnits} selectedCall={selected} onCallClick={call => setSelectedId(call.id)} />
      </Suspense>
    </section>
    <section className="cad-operations-units" aria-label="Signed-in units">
      <header><h2>Units <span>{roster.length}</span></h2></header>
      <div className="cad-operations-scroll" tabIndex={0} role="region" aria-label="Unit status list">
        {roster.map(unit => <button type="button" className="cad-operations-unit" key={unit.id || unit.email}
          onClick={() => onOpenUnit(unit)}>
          <b>{unit.unit_number || '—'}</b>
          <span><strong>{[unit.rank, unit.last_name].filter(Boolean).join(' ') || unit.full_name || 'Officer'}</strong>
          <small data-presence={unitPresence(unit)}>{unitDutyLabel(unit)} · {unitPresence(unit)}</small></span>
        </button>)}
        {!roster.length && <p>No signed-in units in the roster.</p>}
      </div>
    </section>
  </div>;
}