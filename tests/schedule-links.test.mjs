import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canLinkShifts, shiftSaveFields, shiftEndDate, shiftTimeLabel, groupShiftSegments, linkedShiftPeers, linkedShiftCandidates } from '../src/lib/scheduleLinks.js';

const row = (id, date, start, end, extra = {}) => ({ id, shift_date: date, start_time: start, end_time: end, officer_email: 'officer@example.test', location: 'Site A: address', ...extra });
const first = row('a', '2027-01-02', '19:00', '22:00');
const middle = row('b', '2027-01-02', '22:01', '02:00', { linked_shift_id: 'a' });
const last = row('c', '2027-01-03', '02:01', '06:00', { linked_shift_id: 'b', is_split_shift: true });

test('linking a following-day segment never subtracts or inherits its date', () => {
  assert.deepEqual(shiftSaveFields(last, [first, middle]), { shift_date: '2027-01-03', is_split_shift: false, linked_shift_id: 'b' });
  assert.deepEqual(shiftSaveFields(middle, [first, last]), { shift_date: '2027-01-02', is_split_shift: true, linked_shift_id: 'a' });
});
test('editing an overnight shift without a link preserves start date; end is next day', () => {
  const unlinked = { ...middle, linked_shift_id: '' };
  assert.equal(shiftSaveFields(unlinked).shift_date, '2027-01-02');
  assert.equal(shiftEndDate(unlinked), '2027-01-03');
  assert.equal(shiftTimeLabel(unlinked), '22:01–02:00 (+1 day)');
  assert.equal(shiftEndDate(last), '2027-01-03');
});
test('linking and unlinking changes only relationship and inferred overnight flag', () => {
  assert.equal(shiftSaveFields({ ...last, linked_shift_id: '' }).linked_shift_id, '');
  assert.equal(shiftSaveFields({ ...last, linked_shift_id: '' }).shift_date, last.shift_date);
  assert.deepEqual(linkedShiftCandidates(last, [first, middle, last]).map(r => r.id), ['a', 'b']);
});
test('one linked client assignment keeps three distinct segments and both calendar dates', () => {
  const groups = groupShiftSegments([last, first, middle], { sameSite: true });
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].map(r => [r.id, r.shift_date]), [['a','2027-01-02'],['b','2027-01-02'],['c','2027-01-03']]);
  assert.equal(new Set(groups.flat().map(r => r.id)).size, 3);
});
test('officer sees links in both directions and every other linked segment', () => {
  const peers = linkedShiftPeers([first, middle, last]);
  assert.deepEqual(peers.get('a').map(r => r.id), ['b','c']);
  assert.deepEqual(peers.get('c').map(r => r.id), ['a','b']);
});
test('client grouping does not expose another property or an unpublished/missing record', () => {
  const otherSite = { ...middle, location: 'Site B: address' };
  assert.equal(groupShiftSegments([first, otherSite], { sameSite: true }).length, 2);
  assert.equal(groupShiftSegments([middle], { sameSite: true }).length, 1);
  assert.equal(linkedShiftPeers([middle]).size, 0);
  assert.equal(linkedShiftPeers([first, otherSite]).get('a')[0].location, 'Site B: address');
});
test('cannot link self, overlapping times, other officers, open or archived records, or distant dates', () => {
  assert.equal(canLinkShifts(first, first), false);
  for (const other of [
    row('overlap','2027-01-02','21:00','23:00'),
    { ...middle, officer_email: 'other@example.test' },
    { ...middle, officer_email:'OPEN', is_open:true },
    { ...middle, archived:true },
    { ...middle, shift_date:'2027-01-05' },
  ]) assert.equal(canLinkShifts(first, other), false);
  assert.throws(() => shiftSaveFields({ ...middle, linked_shift_id:'missing' }, [first]), /linked shift/);
});
test('existing call-out replacement links are not interpreted as split groups', () => {
  const replacement = { ...first, id:'open', officer_email:'OPEN', is_open:true, linked_shift_id:'a' };
  assert.equal(groupShiftSegments([first, replacement]).length, 2);
});
test('admin, client and officer use shared relationship logic, not date reassignment', () => {
  const admin = readFileSync(new URL('../src/components/admin/ScheduleBoard.jsx', import.meta.url), 'utf8');
  assert.match(admin, /shiftSaveFields\(editingShift, schedules/);
  assert.match(admin, /shiftSaveFields\(\{ \.\.\.newShift/);
  assert.doesNotMatch(admin, /actualShiftDate|It will be placed on|Link to Shift from/);
  assert.match(readFileSync(new URL('../src/pages/ClientSchedule.jsx', import.meta.url), 'utf8'), /groupShiftSegments\(siteSchedules, \{ sameSite: true \}\)/);
  assert.match(readFileSync(new URL('../src/pages/Schedule.jsx', import.meta.url), 'utf8'), /linkedShiftPeers\(publishedSchedules\)/);
});
