import {resolveFieldDisplay,readFieldDisplayInput} from '@/lib/fieldDisplayProfile';
import {isCompactCadAccount,readCadDisplaySettings,writeCadDisplaySettings} from '@/lib/cadDisplaySettings';
import CadZoomControls from '@/components/dispatch/cad/CadZoomControls';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTrigger, DialogTitle, DialogDescription, DialogClose } from '@/components/ui/dialog';
import { DISPLAY_DEFAULTS, displayStorageKey, readDisplayPreferences, normalizeDisplayPreferences } from '@/lib/displayPreferences';

const TEXT_SIZES = ['standard', 'large', 'extra-large'];
const TEXT_LABELS = { standard: 'Standard', large: 'Larger', 'extra-large': 'Largest' };

export default function DisplayPreferences({ userId, externalGps=false, mobileField=false }) {
  const storageKey = displayStorageKey(userId);
  const [settings, setSettings] = useState(() => {
    try { return readDisplayPreferences(window.localStorage, storageKey); }
    catch { return { ...DISPLAY_DEFAULTS }; }
  });
  const [cadScale,setCadScale]=useState(()=>readCadDisplaySettings(userId).scale);
  useEffect(()=>{const sync=event=>setCadScale(event?.detail?.userId===userId&&event?.detail?.scale?event.detail.scale:readCadDisplaySettings(userId).scale);sync();window.addEventListener('storage',sync);window.addEventListener('bps-cad-display-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('bps-cad-display-changed',sync);};},[userId]);
  const changeCadScale=scale=>{const next=writeCadDisplaySettings({...readCadDisplaySettings(userId),scale},userId);setCadScale(next.scale);window.dispatchEvent(new CustomEvent('bps-cad-display-changed',{detail:{...next,userId}}));};
  const [profile,setProfile]=useState(()=>resolveFieldDisplay({...readFieldDisplayInput(window,externalGps),mode:settings.layout}));
  useLayoutEffect(()=>{
    const apply=()=>{const next=resolveFieldDisplay({...readFieldDisplayInput(window,externalGps),mode:settings.layout});document.documentElement.dataset.pfProfile=next;setProfile(next);};
    apply();window.addEventListener('resize',apply);window.addEventListener('orientationchange',apply);window.visualViewport?.addEventListener('resize',apply);
    return()=>{window.removeEventListener('resize',apply);window.removeEventListener('orientationchange',apply);window.visualViewport?.removeEventListener('resize',apply);delete document.documentElement.dataset.pfProfile;};
  },[settings.layout,externalGps]);
  const [saveError, setSaveError] = useState(false);
  const sizeIndex = TEXT_SIZES.indexOf(settings.text);

  useLayoutEffect(() => {
    const root = document.documentElement;
    Object.entries(settings).forEach(([key, value]) => root.setAttribute('data-pf-' + key, value));
    return () => Object.keys(DISPLAY_DEFAULTS).forEach(key => root.removeAttribute('data-pf-' + key));
  }, [settings]);

  useEffect(() => {
    try { setSettings(readDisplayPreferences(window.localStorage, storageKey)); }
    catch { setSettings({ ...DISPLAY_DEFAULTS }); }
    const sync = event => {
      if (event.key === storageKey || event.key === null) {
        try { setSettings(readDisplayPreferences(window.localStorage, storageKey)); }
        catch { setSettings({ ...DISPLAY_DEFAULTS }); }
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);

  const update = patch => {
    const next = normalizeDisplayPreferences({ ...settings, ...patch });
    setSettings(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setSaveError(false);
    } catch { setSaveError(true); }
  };


  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="pf-display-trigger" aria-label="Display settings: text size, contrast and spacing" title="Display settings">
          <span aria-hidden="true">Aa</span>
        </button>
      </DialogTrigger>
      <DialogContent className="pf-display-panel pf-display-fit bg-slate-900 text-white border-slate-600">
        <header className="pf-display-heading"><DialogTitle>Display settings</DialogTitle>
        <DialogDescription>Changes apply immediately across Pathfinder.</DialogDescription></header>
        <div className="pf-display-scroll" tabIndex={0} role="region" aria-label="Scrollable display options">

        {!mobileField&&<fieldset className="pf-display-group">
          <legend>Screen layout</legend>
          <div className="pf-choice-row">{[['auto','Automatic'],['field','Toughbook / field'],['desktop','Desktop']].map(([value,label])=><button type="button" key={value} aria-pressed={settings.layout===value} onClick={()=>update({layout:value})}>{label}</button>)}</div>
          <p>Current layout: {profile==='field'?'Toughbook / field':profile==='compact'?'Compact desktop':profile==='mobile'?'Mobile':'Desktop'}. Fits the usable screen without shrinking incident text.</p>
        </fieldset>}
        <fieldset className="pf-display-group">
          <legend>Text size</legend>
          <div className="pf-text-controls">
            <button type="button" aria-label="Decrease text size" disabled={sizeIndex === 0} onClick={() => update({ text: TEXT_SIZES[sizeIndex - 1] })}>A−</button>
            <output aria-live="polite">{TEXT_LABELS[settings.text]}</output>
            <button type="button" aria-label="Increase text size" disabled={sizeIndex === TEXT_SIZES.length - 1} onClick={() => update({ text: TEXT_SIZES[sizeIndex + 1] })}>A+</button>
          </div>
          <div className="pf-choice-row">
            {TEXT_SIZES.map(value => <button type="button" key={value} aria-pressed={settings.text === value} onClick={() => update({ text: value })}>{TEXT_LABELS[value]}</button>)}
          </div>
        </fieldset>

        {mobileField?<fieldset className="pf-display-group"><legend>Phone and tablet layout</legend><p>Pages fit your screen automatically. Use Text size to make labels larger. Desktop zoom settings are kept separately.</p></fieldset>:<fieldset className="pf-display-group"><legend>Workspace zoom (all pages)</legend><CadZoomControls value={cadScale} onChange={changeCadScale}/><p>Choose the size of all workspace pages. The header and dialogs remain anchored to your screen.</p></fieldset>}
        <fieldset className="pf-display-group">
          <legend>Contrast</legend>
          <div className="pf-choice-row">
            <button type="button" aria-pressed={settings.contrast === 'standard'} onClick={() => update({ contrast: 'standard' })}>Standard</button>
            <button type="button" aria-pressed={settings.contrast === 'high'} onClick={() => update({ contrast: 'high' })}>High contrast</button>
          </div>
          <p>High contrast brightens secondary labels and strengthens borders.</p>
        </fieldset>

        <fieldset className="pf-display-group">
          <legend>Spacing &amp; controls</legend>
          <div className="pf-choice-row">
            <button type="button" aria-pressed={settings.spacing === 'standard'} onClick={() => update({ spacing: 'standard' })}>Standard</button>
            <button type="button" aria-pressed={settings.spacing === 'comfortable'} onClick={() => update({ spacing: 'comfortable' })}>Roomier</button>
          </div>
          <p>Roomier adds space to rows and makes controls easier to tap.</p>
        </fieldset>

        <label className="pf-motion-choice">
          <input type="checkbox" checked={settings.motion === 'reduced'} onChange={event => update({ motion: event.target.checked ? 'reduced' : 'system' })} />
          Reduce animation
        </label>
        <div className="pf-display-sample" aria-label="Display preview">
          <strong style={{ fontSize: settings.text === 'extra-large' ? 20 : settings.text === 'large' ? 18 : 16 }}>Officer status: Available</strong>
          <p style={{ fontSize: settings.text === 'extra-large' ? 16 : settings.text === 'large' ? 14 : 12, color: settings.contrast === 'high' ? '#f1f5f9' : '#aebfd0', paddingBlock: settings.spacing === 'comfortable' ? 10 : 2 }}>Incident details and location appear here.</p>
        </div>
        </div>
        <footer className="pf-display-actions"><p className="pf-display-save" role="status">{saveError ? 'Applied for now. This browser could not save your preference.' : 'Saved for your account on this browser. Other officers keep their own settings.'}</p>
        <button type="button" className="pf-display-reset" onClick={() => {update(mobileField?{...DISPLAY_DEFAULTS,layout:settings.layout}:DISPLAY_DEFAULTS);if(!mobileField)changeCadScale(isCompactCadAccount(userId)?'autoFit':'standard');}}>Reset display settings</button>
        <DialogClose asChild><button type="button" className="pf-display-done">Done</button></DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
