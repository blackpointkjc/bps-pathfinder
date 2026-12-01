import { Search, X } from 'lucide-react';
import { OUTCOME_OPTIONS } from './analyticsFormat';

export default function AnalyticsFilters({ property, onProperty, officer, onOfficer, status, onStatus, onReset, active }) {
  return (
    <div className="ra-filters" role="search">
      <label className="ra-field">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          value={property}
          onChange={event => onProperty(event.target.value)}
          placeholder="Property, CAD #, incident or location"
          aria-label="Search property, CAD number, incident or location"
        />
      </label>
      <label className="ra-field">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          value={officer}
          onChange={event => onOfficer(event.target.value)}
          placeholder="Officer or unit"
          aria-label="Search officer or unit"
        />
      </label>
      <label className="ra-select">
        <span className="ra-sr">Outcome status</span>
        <select value={status} onChange={event => onStatus(event.target.value)} aria-label="Outcome status">
          {OUTCOME_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {active && (
        <button type="button" className="ra-clear" onClick={onReset}>
          <X size={13} aria-hidden="true" /> Clear filters
        </button>
      )}
    </div>
  );
}