import assert from "node:assert/strict";import {readFileSync} from "node:fs";const read=p=>readFileSync(p,"utf8");
const panel=read("apps/mobile/src/components/ui/FeedbackPanel.tsx"),bookings=read("apps/mobile/src/components/bookings/ReservationsPanel.tsx");
for(const tone of ["empty","error","info","success"])assert.ok(panel.includes(tone+":"));
assert.ok(panel.includes("action.onPress")&&panel.includes('accessibilityRole="header"'));
assert.ok(bookings.includes('<FeedbackPanel tone="error"')&&bookings.includes('icon="filter-outline" compact/>')&&!bookings.includes('chooseGroup("ALL")')&&bookings.includes('onPress:()=>router.push("/venues")'));
assert.ok(read("apps/mobile/app/(app)/support.tsx").includes('<SectionHeader level="page"'));
console.log("Phase 15 shared feedback and section components are wired to live booking and support journeys.");
