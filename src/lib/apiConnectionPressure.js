const stamp = value => Date.parse(value || '') || 0;

export function apiConnectionPressure(health, now = Date.now(), online = true) {
  const providerRetryAt = Math.max(stamp(health.criticalRetryAt), stamp(health.readRetryAt));
  const backgroundRetryAt = stamp(health.rateLimitedUntil);
  const queued = Number(health.queuedReads) || 0;
  const seconds = at => Math.max(1, Math.ceil((at - now) / 1000));
  if (!online) return { title: 'Browser offline', message: 'Pathfinder is waiting for a network connection.', kind: 'offline' };
  if (providerRetryAt > now) return {
    title: 'API requests throttled',
    message: `Base44 requested a pause. Next retry in about ${seconds(providerRetryAt)}s.`,
    kind: 'provider',
  };
  if (queued > 0 && backgroundRetryAt > now) return {
    title: 'Background requests paused',
    message: `${queued} queued. Background reads resume in about ${seconds(backgroundRetryAt)}s while foreground pages can load.`,
    kind: 'background',
  };
  if (queued > 0 && Number(health.oldestQueuedReadMs) >= 12000) return {
    title: 'API requests queued',
    message: `${queued} request${queued === 1 ? '' : 's'} waiting for a connection slot.`,
    kind: 'queue',
  };
  return null;
}

export const isBackgroundApiRead = priority => priority < 60;
