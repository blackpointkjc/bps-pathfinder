// Richmond's public active-call table is delayed by the city. It has no CAD ID
// or incident beat and can publish multiple unit rows for the same call.
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
export function richmondTimeToIso(text) {
  const m=String(text||'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?$/i);
  if(!m)return '';
  let h=Number(m[4]); const minute=Number(m[5]),sec=Number(m[6]||0);
  if(m[7]){if(h<1||h>12)return '';h=h%12+(m[7].toUpperCase()==='PM'?12:0);}
  if(h>23||minute>59||sec>59||Number(m[1])<1||Number(m[1])>12||Number(m[2])<1||Number(m[2])>31)return '';
  const desired=Date.UTC(+m[3],+m[1]-1,+m[2],h,minute,sec);
  const d=new Date(desired);
  if(d.getUTCDate()!==+m[2]||d.getUTCMonth()!==+m[1]-1)return '';
  const wall=ms=>{const p=Object.fromEntries(eastern.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);};
  let utc=desired;
  for(let i=0;i<4;i++){const diff=desired-wall(utc);if(!diff)return new Date(utc).toISOString();utc+=diff;}
  return '';
}
const text=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/\s+/g,' ').trim();
const statusRank=s=>/arriv|on scene/i.test(s)?3:/en\s*route/i.test(s)?2:/dispatch|assign/i.test(s)?1:0;
export function parseRichmondDirectHtml(html, now=Date.now()) {
  const stamp=String(html).match(/As of\s+(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}:\d{2}\s+[AP]M)/i);
  const observed=Date.parse(richmondTimeToIso(stamp?.[1]));
  if(!Number.isFinite(observed)||now-observed>120000||observed-now>60000)throw new Error('Richmond source timestamp missing or stale');
  const table=String(html).match(/<table\b[^>]*\bid=["']tblActiveCallsListing["'][^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if(!table)throw new Error('Richmond source table missing');
  const headers=[...table.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(m=>text(m[1]).toLowerCase());
  if(headers.join('|')!=='time received|agency|dispatch area|unit|call type|location|status')throw new Error('Richmond source headers changed');
  const calls=new Map();
  for(const m of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>text(c[1]));
    if(!cells.length)continue;
    if(cells.length!==7)throw new Error('Richmond source row incomplete');
    const [received,agency,,,incident,location,status]=cells;
    if(!['RPD','RFD'].includes(agency))continue;
    const time_received=richmondTimeToIso(received);
    if(!time_received||Date.parse(time_received)>now+60000||!incident||!location||!status)throw new Error('Richmond source row invalid');
    // A unit status is not evidence that an entire incident is closed.
    if(/^(cleared|cancelled|canceled|closed|completed|resolved)\b/i.test(status))continue;
    const row={agency,incident,location,time_received,status};
    const key=[agency,time_received,incident.toUpperCase(),location.toUpperCase()].join('|');
    if(!calls.has(key)||statusRank(status)>statusRank(calls.get(key).status))calls.set(key,row);
  }
  if(!calls.size)throw new Error('Richmond source has no usable active calls');
  return [...calls.values()];
}
