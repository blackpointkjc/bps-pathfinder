import { useMemo, useRef, useState } from 'react';
import { buildAuditModel, buildRouteMap, auditTimestamp, auditTime, auditStamp, auditDay, durationLabel, signalQuality, validAuditPoint } from '@/lib/locationAudit';
import auditStyles from './GPSAuditReport.css?inline';
import './GPSAuditReport.css';

function AuditTable({ headings, children, label }) {
  return <div className="gps-table-wrap" tabIndex={0} role="region" aria-label={label}><table className="gps-table"><thead><tr>{headings.map(title=><th key={title} scope="col">{title}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
export default function GPSAuditReport({ data, officerName, vehicleDescription = '', officerLabel = '', onBack }) {
  const reportRef=useRef(null);
  const [printError,setPrintError]=useState('');
  const [tileError,setTileError]=useState(false);
  const model=useMemo(()=>buildAuditModel(data.history),[data.history]);
  const [mapZoom,setMapZoom]=useState(0);
  const [focusedPing,setFocusedPing]=useState('');
  const route=useMemo(()=>buildRouteMap(model.points,model.segments,760,480,{zoomOffset:mapZoom,centerPoint:focusedPing === '' ? null : model.points[Number(focusedPing)]}),[model,mapZoom,focusedPing]);
  const entries=[...(data.entries||[])].sort((a,b)=>auditTimestamp(a.clock_in)-auditTimestamp(b.clock_in)),alerts=data.geofenceAlerts||[];
  const timeline = [...model.pings.map((ping,index)=>({kind:'ping',record:ping,index,time:auditTimestamp(ping.timestamp)})), ...alerts.map(alert=>({kind:'alert',record:alert,time:auditTimestamp(alert.created_date)}))].sort((a,b)=>a.time-b.time);
  const firstEntry=entries[0],lastEntry=entries[entries.length-1];
  const hasOpenEntry=entries.some(entry=>!entry.clock_out);
  const dateLabel=data.range_label||(data.date ? new Date(data.date+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric'}) : '');
  const windowText=data.window_label||'Full day';
  // Movement is identified by the assigned company asset's VIN; the year, make and
  // model describe that asset. The unit number is never printed as the identity.
  const vehicleText=String(vehicleDescription||'').trim();
  const firstPingText=model.pings.length?auditStamp(model.pings[0].timestamp):'Not recorded';
  const lastPingText=model.pings.length?auditStamp(model.pings[model.pings.length-1].timestamp):'Not recorded';
  const printReport=()=>{
    setPrintError('');
    const popup=window.open('', '_blank');
    if (!popup) { setPrintError('Your browser blocked the print window. Allow pop-ups for this app, then select Print / Save PDF again.'); return; }
    popup.document.open();
    popup.document.write('<!doctype html><html data-no-company-footer="true"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GPS Tracking Report</title><style>'+auditStyles+'</style></head><body class="gps-audit-print-document" data-no-company-footer="true"><div class="gps-print-controls" style="padding:12px;font:14px Arial"><button id="gps-back-button" style="padding:12px;margin-right:8px">Back to report</button><button id="gps-print-button" style="padding:12px">Print / Save PDF</button><span id="gps-print-status" style="margin-left:12px">Preparing route map…</span></div>'+reportRef.current.outerHTML+'</body></html>');
    popup.document.close();
    popup.document.getElementById('gps-back-button').onclick=()=>{ window.focus(); popup.close(); };
    popup.document.getElementById('gps-print-button').onclick=()=>popup.print();
    const images=[...popup.document.images];
    const ready=image=>image.complete ? Promise.resolve(image.naturalWidth>0) : new Promise(resolve=>{
      const timeout=setTimeout(()=>resolve(false),10000);
      image.onload=()=>{clearTimeout(timeout);resolve(true);};
      image.onerror=()=>{clearTimeout(timeout);resolve(false);};
    });
    Promise.all(images.map(ready)).then(results=>{
      if(popup.closed)return;
      const failed=results.some(result=>!result);
      popup.document.getElementById('gps-print-status').textContent=failed ? 'Some map tiles could not load. The GPS route and complete log are available; retry for a complete street background.' : 'Ready. Choose Print / Save PDF.';
      if(failed){
        const notice=popup.document.createElement('p');
        notice.className='gps-note gps-warning';
        notice.textContent='Street map background is incomplete. The GPS route and log remain available.';
        popup.document.querySelector('.gps-map')?.after(notice);
      } else { popup.focus(); popup.print(); }
    });
  };
  return <section aria-label="GPS audit report">
    <div className="gps-audit-toolbar">{onBack && <button type="button" className="gps-audit-print" onClick={onBack}>← Back to locations</button>}<div><strong>GPS tracking report</strong><div style={{fontSize:12}}>Full report for {dateLabel} · {windowText} · Eastern Time</div></div><button className="gps-audit-print" onClick={printReport}>Print / Save PDF</button></div>
    {printError && <p role="alert" className="gps-audit-error">{printError}</p>}
    {(data.warnings || []).map(warning=><p key={warning} role="alert" className="gps-audit-error">{warning}</p>)}
    <article className="gps-audit" ref={reportRef}>
      <header className="gps-banner"><div className="gps-brand">GPS tracking report</div><div className="gps-banner-meta"><strong>GPS AUDIT TRAIL</strong>{dateLabel} · {windowText} · Generated {auditTime(data.generatedAt)} ET</div></header>
      <div className="gps-body">
        <div className="gps-identity"><div><div className="gps-subtitle">Assigned company asset · VIN</div><div className="gps-name">{officerName}</div><div className="gps-subtitle">{vehicleText?`${vehicleText} · `:''}{dateLabel} · {windowText}{officerLabel?` · Assigned to ${officerLabel}`:''}</div></div><div><strong>{hasOpenEntry?'Open time entry':'Historical record'}</strong><div className="gps-subtitle">All times shown in Eastern Time</div></div></div>
        <section className="gps-report-card"><h2>Report Summary</h2><div className="gps-summary">
          <div className="gps-stat"><strong>{firstEntry?auditStamp(firstEntry.clock_in):'Not recorded'}</strong><span>CLOCK IN{entries.length>1?' · FIRST SHIFT':''}</span></div>
          <div className="gps-stat"><strong>{hasOpenEntry?'Open entry':lastEntry?auditStamp(lastEntry.clock_out):'Not recorded'}</strong><span>CLOCK OUT{entries.length>1?' · LAST SHIFT':''}</span></div>
          <div className="gps-stat"><strong>{model.pings.length}</strong><span>GPS PINGS</span></div>
          <div className="gps-stat"><strong>{model.distanceMiles.toFixed(2)} mi</strong><span>ESTIMATED DISTANCE</span></div>
        </div>
        {data.legacy_gps_included&&<p className="gps-note gps-warning"><strong>Historical account source included:</strong> GPS saved under a separate Support Staff login ({data.legacy_gps_email}). Source accounts remain separate and the route must not be treated as proof of the Colonel account’s own GPS activity.</p>}
        <p className="gps-note"><strong>Report window:</strong> {dateLabel} · {windowText} (Eastern Time).</p>
        <p className="gps-note">First ping: {firstPingText} ET · Last ping: {lastPingText} ET. Every ping below carries its own date and time. Clock times come from time entries, not GPS pings.</p>
        </section><section className="gps-report-card"><h2>Route Map</h2>
        <div className="gps-legend"><span>🟢 Start</span><span>● Recorded pings</span><span>🔴 End</span><span>{model.points.length} mapped points</span></div>
        {route && <div className="gps-map-controls">
          <button type="button" onClick={()=>{setMapZoom(value=>Math.min(8,value+1));setTileError(false);}} aria-label="Zoom in on report map">+ Zoom in</button>
          <button type="button" onClick={()=>{setMapZoom(value=>Math.max(-4,value-1));setTileError(false);}} aria-label="Zoom out on report map">− Zoom out</button>
          <button type="button" onClick={()=>{setMapZoom(0);setFocusedPing('');setTileError(false);}}>Fit entire route</button>
          <label>Focus location <select value={focusedPing} onChange={event=>{setFocusedPing(event.target.value);setMapZoom(0);setTileError(false);}}><option value="">Entire route</option>{model.points.map((point,index)=><option key={point.id||index} value={index}>Ping {index+1} · {auditStamp(point.timestamp)} ET</option>)}</select></label>
        </div>}
        {route && <p className="gps-note">{focusedPing !== '' || mapZoom > 0 ? 'Map detail view — some pings may be outside this view. The full log below retains every ping.' : 'Entire recorded route.'} Printing uses the map view shown here.</p>}
        {route?<div className="gps-map" aria-label="Recorded GPS route map">
          {route.tiles.map(tile=><img key={tile.key} src={tile.url} alt="" onError={()=>setTileError(true)} style={{left:tile.left+'%',top:tile.top+'%',width:tile.width+'%',height:tile.height+'%'}}/>)}
          <svg viewBox={'0 0 '+route.width+' '+route.height} role="img" aria-label="GPS route from first recorded ping to last recorded ping">
            {route.lines.map((line,i)=><polyline key={i} points={line} fill="none" stroke="#4f46e5" strokeWidth="3"/>)}
            {route.points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3.5" fill="#4f46e5" stroke="#c7d2fe" strokeWidth="1"><title>{'Ping '+(i+1)}</title></circle>)}
            <circle cx={route.points[0][0]} cy={route.points[0][1]} r="7" fill="#16a34a" stroke="white" strokeWidth="2"/>
            {route.points.length>1&&<circle cx={route.points.at(-1)[0]} cy={route.points.at(-1)[1]} r="7" fill="#dc2626" stroke="white" strokeWidth="2"/>}
          </svg><span className="gps-attribution">© OpenStreetMap © CARTO</span>
        </div>:<p className="gps-note">No usable GPS coordinates were recorded in this report window.</p>}
        {tileError&&<p className="gps-note gps-warning">The street background could not fully load. The recorded route and GPS log are still available.</p>}
        <p className="gps-note">Distance is a GPS estimate, not road mileage. Session changes and gaps over five minutes are not joined. {model.excluded} invalid or low-quality points excluded from the map remain in the full log.</p>
        </section><section className="gps-report-card"><h2>Geofence Zone Alerts ({alerts.length})</h2>
        {alerts.length?<AuditTable label="Geofence zone alerts" headings={['Type','Zone','Date / Time (ET)','Status']}>{alerts.map((alert,i)=><tr key={alert.id||i}><td>{{entered:'Entered',exited:'Exited',outside_zone:'Outside zone'}[alert.alert_type]||alert.alert_type}</td><td>{alert.location||'Not recorded'}</td><td className="gps-time">{auditStamp(alert.created_date)}</td><td>{alert.acknowledged?'Acknowledged':'Not acknowledged'}</td></tr>)}</AuditTable>:<p className="gps-note">No geofence alerts recorded for this user in this report window.</p>}
        </section><section className="gps-report-card"><h2>Stop Summary ({model.stops.length})</h2>
        {model.stops.length?<AuditTable label="Estimated stop events" headings={['#','Location','Arrived (ET)','Last observed (ET)','Duration']}>{model.stops.map((stop,i)=><tr key={i}><td>{i+1}</td><td>{stop.location}</td><td className="gps-time">{auditStamp(stop.first.timestamp)}</td><td className="gps-time">{auditStamp(stop.last.timestamp)}</td><td className="gps-time">{durationLabel(stop.duration)}</td></tr>)}</AuditTable>:<p className="gps-note">No qualifying stops detected.</p>}
        <p className="gps-note">Stops are estimates: at least five minutes within 50m, with accuracy of 50m or better and no gap over five minutes. Last observed is not a verified departure time.</p>
        </section>{entries.length>0&&<section className="gps-report-card"><h2>TIME ENTRIES ({entries.length})</h2><AuditTable label="Recorded time entries" headings={['Entry','Clock in (ET)','Clock out (ET)','Location']}>{entries.map(entry=><tr key={entry.id}><td>{entry.id}</td><td>{auditDay(entry.clock_in)} {auditTime(entry.clock_in)}</td><td>{entry.clock_out?`${auditDay(entry.clock_out)} ${auditTime(entry.clock_out)}`:'Open entry'}</td><td>{entry.location||'Not recorded'}</td></tr>)}</AuditTable></section>}
        <section className="gps-report-card"><h2>GPS Timeline ({model.pings.length} pings)</h2>
        {timeline.length?<AuditTable label="Full GPS timeline, scroll horizontally on small screens" headings={['#','Date / Time (ET)','Event / Location','Coordinates','Speed','Heading','Accuracy','Signal']}>{timeline.map(event=>{
          if(event.kind==='alert') { const alert=event.record; return <tr className="gps-event" key={'alert-'+alert.id}><td>!</td><td className="gps-time">{auditStamp(alert.created_date)}</td><td colSpan={6}><strong>{{entered:'Entered zone',exited:'Exited zone',outside_zone:'Outside zone'}[alert.alert_type]||alert.alert_type||'Geofence event'}</strong> · {alert.location||'Zone not recorded'} · {alert.acknowledged?'Acknowledged':'Not acknowledged'}</td></tr>; }
          const ping=event.record,i=event.index;
          const signal=signalQuality(ping.accuracy);
          return <tr key={ping.id||i}><td>{i+1}</td><td className="gps-time">{auditStamp(ping.timestamp)}</td><td>{ping.location||'Address not recorded'}{ping.gps_account_type==='separate_legacy_support_account'&&<div><strong>Historical Support Staff account:</strong> {ping.gps_recorded_account}</div>}</td><td className="gps-coordinates">{validAuditPoint(ping)?<>{Number(ping.latitude).toFixed(5)},<br/>{Number(ping.longitude).toFixed(5)}</>:'Invalid / missing'}</td><td className="gps-time">{Number.isFinite(Number(ping.speed)) ? `${Math.round(Number(ping.speed))} MPH` : 'Not recorded'}</td><td className="gps-time">{Number.isFinite(Number(ping.heading)) ? `${Math.round(Number(ping.heading))}°` : '—'}</td><td>{signal.accuracy}</td><td><span className={'gps-signal gps-'+signal.tone}><i className="gps-dot"/>{signal.label}</span></td></tr>;
        })}</AuditTable>:<p className="gps-note">No GPS pings recorded in this report window.</p>}
        <p className="gps-note">Signal: Good ≤25m · Medium ≤50m · Poor &gt;50m · Unknown when accuracy was not recorded. Locations are shown as saved; a street address is not inferred.</p></section>
      </div>
      <footer className="gps-footer"><span>GPS Audit Record</span><span>{dateLabel} · {model.pings.length} pings</span><span>Confidential · Official use only</span></footer>
    </article>
    {onBack && <div className="gps-audit-toolbar"><button type="button" className="gps-audit-print" onClick={onBack}>← Back to locations</button></div>}
  </section>;
}