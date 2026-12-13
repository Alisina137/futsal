import test from "node:test";
import assert from "node:assert/strict";
import {managerMonthGrid,calendarMonthKey,calendarWeekStart,groupByManagerDay,managerAttendanceCounts} from "../../apps/mobile/src/lib/team-manager-schedule.ts";

for(const language of ["en","fa-AF","ps-AF"]){
  test("Month grid matches localized calendar boundaries: "+language,()=>{
    const focus="2026-12-13T10:00:00Z";
    const weeks=managerMonthGrid(focus,language),days=weeks.flat(),current=days.filter(d=>d.inMonth);
    assert.ok(weeks.length>=4&&weeks.length<=6);
    assert.ok(weeks.every(w=>w.length===7));
    assert.ok(current.length>=28&&current.length<=31);
    assert.ok(current.some(d=>d.day==="2026-12-13"));
    assert.equal(days[0].day,calendarWeekStart(current[0].day+"T12:00:00Z",language));
    assert.ok(current.every(d=>calendarMonthKey(d.day+"T12:00:00Z",language)===calendarMonthKey(focus,language)));
    assert.equal(new Set(days.map(d=>d.day)).size,days.length);
    for(let i=1;i<days.length;i++)assert.equal(Date.parse(days[i].day)-Date.parse(days[i-1].day),86400000);
  });
}
test("Kabul date grouping and unknown fixtures",()=>{
  const rows=[{id:"later",at:"2026-12-13T20:00:00Z"},{id:"unknown",at:null},{id:"early",at:"2026-12-12T20:00:00Z"},{id:"middle",at:"2026-12-13T08:00:00Z"}];
  assert.deepEqual(groupByManagerDay(rows,r=>r.at).map(g=>[g.day,g.rows.map(r=>r.id)]),[["2026-12-13",["early","middle"]],["2026-12-14",["later"]],["UNSCHEDULED",["unknown"]]]);
});
test("Attendance counts only unique active members; invalid and missing are pending",()=>{
  assert.deepEqual(managerAttendanceCounts(["a","b","c","d","e","a"],[{userId:"a",availability:"AVAILABLE"},{userId:"b",availability:"UNAVAILABLE"},{userId:"c",availability:"UNSURE"},{userId:"d",availability:"UNKNOWN"},{userId:"old",availability:"AVAILABLE"}]),[1,1,1,2]);
  assert.deepEqual(managerAttendanceCounts([],[]),[0,0,0,0]);
});
