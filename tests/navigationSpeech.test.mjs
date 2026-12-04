import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatNavigationSpeech as say} from '../src/utils/navigationSpeech.js';
test('spoken road suffixes are expanded while visual route data stays unchanged',()=>{
 for(const [abbr,word] of Object.entries({Pl:'Place',Rd:'Road',St:'Street',Ave:'Avenue',Blvd:'Boulevard',Dr:'Drive',Ln:'Lane',Ct:'Court',Pkwy:'Parkway',Cir:'Circle',Ter:'Terrace',Hwy:'Highway'})){
  assert.equal(say('Turn right onto Main '+abbr),'Turn right onto Main '+word);
 }
 assert.equal(say('Turn left onto N 29th St'),'Turn left onto North 29th Street');
 assert.equal(say('Turn right onto St Paul St'),'Turn right onto St Paul Street');
 assert.equal(say('Take exit 75B right onto I-95 N'),'Take exit 75B right onto Interstate 95 North');
 assert.equal(say('Turn onto Main Pl toward Broad St'),'Turn onto Main Place toward Broad Street');
 assert.equal(say('Continue on River Rd NW'),'Continue on River Road Northwest');
 assert.match(readFileSync('src/utils/voiceAnnouncer.js','utf8'),/\$\{formatNavigationSpeech\(instruction\)\}/);
});
