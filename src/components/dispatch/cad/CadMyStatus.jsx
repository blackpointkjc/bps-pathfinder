import {canAccessDispatchCenter} from '@/lib/dispatchPermissions';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { officerDutyStatuses } from '../OfficerDutyStatusControl';
import OfficerDistressButton from '../OfficerDistressButton';
import AdminLiveLocationPrivacy from '../AdminLiveLocationPrivacy';
import { persistOfficerStatus } from '@/lib/officerStatusService';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const SHORT_STATUS = { Available: 'Avail.', Enroute: 'En route', 'On Scene': 'Scene', Busy: 'Busy', 'Out of Service': 'OOS' };
const DUTY_TONES = { Available: 'available', Enroute: 'enroute', 'On Scene': 'scene', Busy: 'busy', 'Out of Service': 'out' };

export default function CadMyStatus({ user }) {
  const [status, setStatus] = useState(user?.dispatch_duty_active?'Dispatch':user?.status || 'Out of Service');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  useEffect(() => {
    setStatus(user?.dispatch_duty_active?'Dispatch':user?.status || 'Out of Service');
    const sync = ({ detail }) => {
      if (!detail?.status || (detail.officer_id && detail.officer_id !== user?.id)) return;
      if (detail.email && detail.email.toLowerCase() !== String(user?.email || '').toLowerCase()) return;
      setStatus(detail.status);
    };
    window.addEventListener('bps-officer-status-changed', sync);
    return () => window.removeEventListener('bps-officer-status-changed', sync);
  }, [user?.id, user?.email, user?.status,user?.dispatch_duty_active]);
  if (!user) return null;

  const change = async next => {
    if (saving || next === status) return;
    setSaving(true);
    setError('');
    try {
      const saved = await persistOfficerStatus(next, { force: true });
      setStatus(saved.status);
    } catch (failure) {
      setError(failure?.response?.data?.error || failure?.message || 'Unable to save duty status.');
    } finally {
      setSaving(false);
    }
  };
  const displayStatus = status === 'On Patrol' ? 'Available' : status;
  const options = [...new Set([...officerDutyStatuses(user), displayStatus])].filter(option => option !== 'Dispatch'||canAccessDispatchCenter(user));

  return <div className="cad-shared-duty" aria-label="My status bar">
    <span className="cad-duty-unit">{user.unit_number ? 'Unit ' + user.unit_number : 'My status'}{displayStatus === 'Dispatch' ? ' · Dispatch' : ''}</span>
    <div className="cad-duty-options" role="group" aria-label="My duty status">
      {options.map(option => <button key={option} type="button" disabled={saving||(user.dispatch_duty_locked&&displayStatus==='Dispatch'&&option!=='Dispatch')}
        aria-label={option === 'Enroute' ? 'En route' : option} title={option === 'Enroute' ? 'En route' : option}
        data-duty-tone={DUTY_TONES[option] || 'other'} aria-pressed={option === displayStatus} onClick={() => change(option)}>
        {option === displayStatus && <Check size={13} aria-hidden="true" />}
        <span className="cad-control-tab-label">{option === 'Enroute' ? 'En route' : option}</span>
        <span className="cad-control-tab-short" aria-hidden="true">{SHORT_STATUS[option] || option}</span>
      </button>)}
    </div>
    <OfficerDistressButton currentUser={{ ...user, status: displayStatus }} compact />
    {user.role === 'admin' && <button type="button" className="cad-duty-privacy" aria-label="Location privacy" title="Location privacy" onClick={() => setPrivacyOpen(true)}><span className="cad-control-tab-label">Location privacy</span><span className="cad-control-tab-short" aria-hidden="true">Privacy</span></button>}
    {user.dispatch_duty_locked&&displayStatus==='Dispatch'&&<small>Supervisor-assigned dispatch duty</small>}
    {saving && <small role="status">Saving status…</small>}
    {error && <small role="alert">{error}</small>}
    <Dialog open={privacyOpen} onOpenChange={setPrivacyOpen}>
      <DialogContent><DialogTitle>Location privacy</DialogTitle>
        <DialogDescription>Manage your location sharing in Pathfinder.</DialogDescription>
        <AdminLiveLocationPrivacy currentUser={user} />
      </DialogContent>
    </Dialog>
  </div>;
}
