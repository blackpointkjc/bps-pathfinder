// Shared classifier for the current maneuver and the following maneuver.
export function navigationManeuver(step){
 const m=step?.maneuver||{};
 let type=String(m.type||'continue').trim().toLowerCase().replace(/_/g,' ');
 const modifier=String(m.modifier||'').toLowerCase();
 const code=String(m.provider_maneuver||'').toUpperCase();
 const exitNumber=String(m.exit_number||step?.exit_number||step?.exits||'').trim();
 if(!/roundabout|rotary|arrive|depart/.test(type)&&(code.includes('EXIT')||exitNumber))type='off ramp';
 const side=modifier.includes('left')?'left':modifier.includes('right')?'right':'ahead';
 let glyph='straight';
 if(type==='arrive')glyph='arrive';
 else if(/roundabout|rotary/.test(type))glyph='roundabout';
 else if(/u[- ]?turn/.test(modifier))glyph='uturn';
 else if(type==='off ramp')glyph='exit';
 else if(type==='on ramp')glyph='ramp';
 else if(type==='merge')glyph='merge';
 else if(type==='fork')glyph='fork';
 else if(type==='turn'||type==='end of road'){
  glyph=side==='ahead'?'straight':modifier.includes('sharp')?'sharp':modifier.includes('slight')?'bear':'turn';
 }else if(side!=='ahead'&&(type==='continue'||type==='depart'))glyph='bear';
 const category={exit:'HIGHWAY EXIT',ramp:'ENTRANCE RAMP',merge:'MERGE',fork:'KEEP / FORK',turn:'TURN',sharp:'SHARP TURN',bear:'BEAR',roundabout:'ROUNDABOUT',uturn:'U-TURN',arrive:'ARRIVAL',straight:'CONTINUE'}[glyph];
 return {type,modifier,side,glyph,exitNumber,category};
}
