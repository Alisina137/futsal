import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const c=read("apps/mobile/src/components/team-manager/TeamCompetitionOps.tsx"),g=read("apps/mobile/src/components/team-manager/TeamGrowthPanel.tsx"),l=read("packages/localization/src/index.ts");
for(const key of ['<View testID="tm5-matches-subtabs"','<View testID="tm5-program-subtabs"','flexWrap:fontScale>1.25?"wrap":"nowrap"','competitionMenu===c.id','competition.format.','tm4-withdraw-confirm','closeEditor("ROSTER")','closeEditor("LINEUP")','closeEditor("ACTIVITY")','onRequestClose={onClose}','groupByManagerDay(sortedMatches','groupByManagerDay(calendarEvents','tm93-month-grid','tm91-week-strip','ProgramAttendanceSummary','managerAttendanceCounts','requestedMatch.lineupLocked','saveConflicts.length>0','teamOperationsApi.roster','teamOperationsApi.lineup','teamOperationsApi.deleteActivity'])assert.ok(c.includes(key),key);
assert.ok(!c.includes('<ScrollView horizontal'));
for(const key of ['onClose={closeChallenge}','setShowChallengeForm(true)','styles.friendlyItem','teamGrowthApi.challenge','teamGrowthApi.decideChallenge','teamGrowthApi.cancelChallenge','tm5-friendly-cancel-confirm'])assert.ok(g.includes(key),key);
for(const result of ["WIN","DRAW","LOSS"])assert.equal(l.split('"tm93.result.'+result+'"').length-1,3);
console.log("Phase 93 Group B source invariants: compact tabs, focused guarded editors, official date groups, locale month grid, active-member attendance and challenge actions.");

assert.ok(read("apps/mobile/src/components/team-manager/ProgramActivityParts.tsx").includes('testID="tm93-attendance-bar"'));
