// TomTom Routing API v1 guidance -> internal OSRM-compatible maneuver.
export function tomtomManeuver(instruction:any){
 const code=String(instruction.maneuver||'').toUpperCase();
 const text=String(instruction.message||'');
 const exitNumber=String(instruction.exitNumber||'').trim();
 const roundabout=code.includes('ROUNDABOUT')||String(instruction.junctionType||'').toUpperCase()==='ROUNDABOUT';
 const kind=code.includes('ARRIVE')||code.startsWith('WAYPOINT')?'arrive'
  :code.includes('DEPART')?'depart'
  :roundabout?'roundabout'
  :code.includes('EXIT')||exitNumber?'off ramp'
  :code.includes('UTURN')?'turn'
  :code.includes('RAMP')||/^ENTER_(MOTORWAY|FREEWAY|HIGHWAY)$/.test(code)?'on ramp'
  :code.includes('MERGE')?'merge'
  :code.includes('KEEP')?'fork'
  :/^(TURN|SHARP|BEAR)_/.test(code)?'turn'
  :'continue';
 const side=code.includes('LEFT')?'left':code.includes('RIGHT')?'right':
  /\b(?:exit|ramp|merge)\b[^.!;]*\b(?:on the |to the )?left\b/i.test(text)||/\bleft (?:exit|ramp)\b/i.test(text)?'left':
  /\b(?:exit|ramp|merge)\b[^.!;]*\b(?:on the |to the )?right\b/i.test(text)||/\bright (?:exit|ramp)\b/i.test(text)?'right':'straight';
 const modifier=code.includes('UTURN')?'uturn':side==='straight'?side:code.includes('SHARP')?'sharp '+side:code.includes('BEAR')?'slight '+side:side;
 return {type:kind,modifier,exit:instruction.roundaboutExitNumber,exit_number:exitNumber||undefined,provider_maneuver:code};
}
