import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nextUnitNumber,previewRankChange,RANK_SERIES} from '../src/utils/rankPolicy.js';
test('Colonel is exclusively unit 101, Lieutenant Colonel starts at 102',()=>{
 assert.deepEqual(RANK_SERIES.Colonel,{start:101,end:101});
 assert.equal(nextUnitNumber('Colonel',[]),'101');
 assert.equal(nextUnitNumber('Lt Colonel',[]),'102');
 assert.equal(previewRankChange({id:'u',rank:'Colonel',unit_number:'100',hourly_rate:27.5},'Colonel',[]).unit_number,'101');
 for(const file of ['base44/functions/updateUser/rankPolicy.ts','base44/functions/managePromotions/entry.ts']){
  const source=readFileSync(file,'utf8');
  assert.match(source,/'Colonel':\{start:101,end:101\}/);
  assert.match(source,/'Lt Colonel':\{start:102,end:199\}/);
 }
 assert.doesNotMatch(readFileSync('src/pages/AdminUsers.jsx','utf8'),/Colonel \(100\)/);
});
