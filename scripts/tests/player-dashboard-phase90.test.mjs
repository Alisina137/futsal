import test from "node:test";
import assert from "node:assert/strict";
import {careerCalendarDayLabel} from "../../apps/mobile/src/lib/player-career-view.ts";
test("week strip uses localized valid civil dates and safe invalid input",()=>{
 assert.equal(careerCalendarDayLabel("2026-12-13","en").number,"13");
 assert.match(careerCalendarDayLabel("2026-12-13","en").weekday,/Sun/i);
 for(const lang of ["fa-AF","ps-AF"]){const value=careerCalendarDayLabel("2026-12-13",lang);assert.ok(value.number&&value.weekday);}
 assert.deepEqual(careerCalendarDayLabel("invalid","en"),{number:"invalid",weekday:""});
});
