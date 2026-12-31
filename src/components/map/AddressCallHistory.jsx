import {callZoneLabel} from '@/utils/districtLookup';
import { useEffect, useState } from 'react';
import { base44, clearBase44ReadCacheMatching } from '@/api/base44Client';

const cache = new Map();
const pending = new Map();
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  dateStyle: 'medium',
  timeStyle: 'short',
});

async function readHistory(key, input, refresh) {
  const cached = cache.get(key);
  if (!refresh && cached?.until > Date.now()) return cached.data;
  if (pending.has(key)) return pending.get(key);
  if (refresh) clearBase44ReadCacheMatching('function:getAddressCallHistory:');

  const task = base44.functions.invoke('getAddressCallHistory', input).then(response => {
    const data = response?.data || response;
    if (data?.error || !Array.isArray(data?.calls)) throw new Error(data?.error || 'Call history is unavailable.');
    cache.set(key, { data, until: Date.now() + (data.partial ? 15000 : 60000) });
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return data;
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export default function AddressCallHistory({ address = '', propertyId = '', excludeCallId = '', originalCallId = '' }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(null);
  const key = JSON.stringify([3, address, propertyId, excludeCallId, originalCallId]);
  useEffect(() => {
    let active = true;
    setState(previous => ({
      key,
      loading: true,
      data: previous?.key === key ? previous.data : undefined,
    }));
    readHistory(key, { address, propertyId, excludeCallId, excludeCallIds: [originalCallId], version: 3 }, retry?.key === key)
      .then(data => { if (active) setState({ key, data }); })
      .catch(error => {
        if (active) setState(previous => ({
          key,
          data: previous?.key === key ? previous.data : undefined,
          error: error?.response?.data?.error || error?.message || 'Call history is unavailable.',
        }));
      });
    return () => { active = false; };
  }, [key, address, propertyId, excludeCallId, originalCallId, retry]);

  const current = state?.key === key ? state : null;
  const { data, error, loading } = current || { loading: true };
  const retryHistory = () => setRetry({ key });

  return (
    <section aria-label="Address call history" className="mt-3 rounded-xl border border-amber-700/60 bg-slate-950 p-3 text-sm text-white">
      <h3 className="font-bold text-amber-200">Call history · last 90 days</h3>
      {loading && <p role="status">{data ? 'Checking for more records…' : 'Searching recorded calls…'}</p>}
      {error && <p role="alert" className="mt-1 text-amber-200">{error}</p>}
      {data && <>
        <p className="mt-1 font-bold">
          {data.count > 0
            ? `${data.partial ? 'At least ' : ''}${data.count} previous ${data.count === 1 ? 'call' : 'calls'}`
            : data.partial ? 'No previous calls found in the records checked.' : 'No previous calls found in the last 90 days.'}
        </p>
        <p className="text-xs text-slate-300">{data.scope}.</p>
        {data.partial && <p className="mt-1 text-xs text-amber-100">
          {data.errors?.length ? 'Some history sources did not respond.' : 'The search reached its record limit.'}
        </p>}
        {data.calls.length > 0 && <ol className="mt-2 divide-y divide-slate-700" aria-label="Previous call details">
          {data.calls.map(call => <li key={call.id} className="py-2">
            <strong>{call.incident}</strong>
            <p>{call.location} · {callZoneLabel(call)}</p>
            <p className="text-xs text-slate-300">{eastern.format(new Date(call.time))} ET{call.status && ` · ${call.status}`}{call.reference && ` · ${call.reference}`}</p>
          </li>)}
        </ol>}
        {data.count > data.calls.length && <p className="text-xs text-slate-300">Showing the most recent {data.calls.length} calls.</p>}
      </>}
      {(error || data?.errors?.length > 0) && <button type="button" onClick={retryHistory} disabled={loading} className="min-h-11 underline disabled:opacity-50">Retry history</button>}
    </section>
  );
}
