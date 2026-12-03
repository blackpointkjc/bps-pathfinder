export const AWAY_IDLE_MS=120000;
export function isAwayStatus(status){return ['out of service','busy','on scene'].includes(String(status||'').trim().toLowerCase().replace(/[_-]+/g,' '));}
export function awayTransition(state,status,now){const eligible=isAwayStatus(status);return {eligible,locked:eligible&&(!state.eligible||state.status!==status||state.locked),status,lastActivity:now};}
