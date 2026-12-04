import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(f,'utf8');
test('display preferences have a viewport bounded dialog, independent scroll area and persistent reset/done footer',()=>{
 const src=read('src/components/DisplayPreferences.jsx'),css=read('src/field-screen-fit.css');
 assert.match(src,/<DialogContent className="pf-display-panel pf-display-fit/);
 const start=src.indexOf('className="pf-display-scroll"'),footer=src.indexOf('<footer className="pf-display-actions">');
 assert.ok(start>0&&footer>start);
 assert.ok(src.indexOf('Reset display settings',footer)>footer);
 assert.match(src,/<DialogClose asChild><button type="button" className="pf-display-done">Done/);
 assert.match(src,/changeCadScale\(isCompactCadAccount\(userId\)\?'autoFit':'standard'\)/);
 assert.match(css,/\.pf-display-fit \.pf-display-scroll\{flex:1 1 0;min-height:0;overflow-y:auto/);
 assert.match(css,/\.pf-display-fit \.pf-display-actions\{flex:none/);
 assert.match(css,/height:min\(720px,calc\(100dvh - 16px\)\)!important/);
});
test('Jones popup sizing applies outside CAD including navigation and respects popover available height',()=>{
 const css=read('src/field-screen-fit.css'),layout=read('src/Layout.jsx');
 assert.match(layout,/data-popup-fit-account=\{isCompactCadAccount\(user\?\.id\)\?'true':undefined\}/);
 assert.match(css,/data-popup-fit-account=true\]\) \.bps-viewport-popover/);
 assert.match(css,/--radix-popover-content-available-height/);
 assert.match(read('src/components/ui/popover.jsx'),/collisionPadding=\{8\}/);
 assert.match(read('src/components/ui/sheet.jsx'),/bps-viewport-sheet/);
});
