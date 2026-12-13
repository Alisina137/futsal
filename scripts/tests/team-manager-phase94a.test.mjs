import test from "node:test";
import assert from "node:assert/strict";
import {inviteShirtNumber,activityKabulDay,activityOnDay} from "../../apps/mobile/src/lib/team-manager-overview-editors.ts";
test("Invitation jersey remains optional and validates integer range",()=>{
  assert.equal(inviteShirtNumber(""),null);
  assert.equal(inviteShirtNumber("  "),null);
  for(const n of [1,9,10,99])assert.equal(inviteShirtNumber(String(n)),n);
  for(const s of ["0","100","-1","1.5","1e1","0xA","abc"])assert.equal(inviteShirtNumber(s),undefined);
});
test("Kabul day conversion crosses UTC midnight correctly",()=>{
  assert.equal(activityKabulDay("2026-12-18T19:29:00Z"),"2026-12-18");
  assert.equal(activityKabulDay("2026-12-18T19:30:00Z"),"2026-12-19");
  assert.equal(activityOnDay("2026-12-18T13:00:00Z","2026-12-19T20:00:00Z"),"2026-12-20T13:00:00.000Z");
  assert.equal(activityOnDay("bad","2026-12-19T20:00:00Z"),"");
  assert.equal(activityOnDay("2026-12-19T20:00:00Z","bad"),"");
});
test("Changing a same-day event date retains its Kabul end time",()=>{
  const end=activityOnDay("2026-12-18T13:00:00Z","2026-12-20T11:30:00Z");
  assert.equal(end,"2026-12-20T13:00:00.000Z");
  assert.equal(activityKabulDay(end),"2026-12-20");
});
