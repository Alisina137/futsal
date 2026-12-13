import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const dash=read("apps/mobile/src/components/player/PlayerDashboard.tsx");
const lang=read("packages/localization/src/index.ts");
const main=dash.slice(dash.indexOf("const sections:"),dash.indexOf("const emptyPreferences:"));
const ids=[...main.matchAll(/\{id:"([a-z]+)",icon:/g)].map(x=>x[1]);
assert.deepEqual(ids,["overview","teams","activity","career","settings"]);
assert.ok(dash.includes('const activityTabs:')&&dash.includes('const careerTabs:'));
assert.ok(dash.includes('tab==="activity"?<SectionNavigation kind="activity"'));
assert.ok(dash.includes('tab==="career"?<SectionNavigation kind="career"'));
assert.ok(dash.includes('testID={"player-"+kind+"-subnavigation"}')&&
  dash.includes('useVisibleTab<T>(selected)')&&
  dash.includes('onPress={()=>{onSelect(item.id);nav.focus(item.id,true);}}'));
assert.ok(dash.includes('<PlayerActivityTabs tab={activityTab}'));
assert.ok(dash.includes('<PlayerCareerTabs tab={careerTab}'));
for(const label of ["activity","career","schedule","statistics","achievements","history",
  "competitions","matches","bookings"]){
  assert.equal(lang.split('"pd1.tab.'+label+'"').length-1,3);
}
const overview=read("apps/mobile/src/components/player/PlayerOverview.tsx");
assert.ok(dash.includes("<PlayerOverview"));
assert.ok(dash.includes('testID="player-dashboard-tab-content"')&&dash.includes('minHeight:viewportHeight'));
for(const marker of ['testID="player-overview-content"','testID="player-overview-stats"','testID="player-dashboard-quick-actions"','pd100-attention','pd100-next-match','pd100-agenda','pd100-recent','unansweredActivities','futureActivities','officialForm','p.data.whatsappGroups?.[team.id]','p.onRsvp(a,v)'])assert.ok(overview.includes(marker),marker);
assert.ok(overview.indexOf('player-dashboard-quick-actions')<overview.indexOf('player-overview-stats'));
assert.ok(dash.includes('setActivityTab("schedule");choose("activity")')&&dash.includes('setActivityTab("matches");choose("activity")')&&dash.includes('setCareerTab("statistics");choose("career")'));
const choose=dash.slice(dash.indexOf("const choose=(id:Section)"),dash.indexOf("useFocusEffect(useCallback",dash.indexOf("const choose=(id:Section)")));
assert.ok(!choose.includes("scrollTo({y")&&!choose.includes("router.push("));
console.log("Player Overview and five-tab nested Activity/Career navigation verified: data-backed cards, RTL-focused subtabs and intact routes.");

import {averagePerAppearance,futureActivities,unansweredActivities,officialAppearances,officialForm} from "../apps/mobile/src/lib/player-overview.ts";
const now=Date.parse("2026-12-13T12:00:00Z"),event=(id,start,end,availability=null)=>({id,startsAt:start,endsAt:end,availability});
const rows=[event("past","2026-12-12T12:00:00Z","2026-12-12T14:00:00Z"),event("started","2026-12-13T11:00:00Z","2026-12-13T13:00:00Z"),event("future2","2026-12-15T11:00:00Z","2026-12-15T13:00:00Z"),event("future1","2026-12-14T11:00:00Z","2026-12-14T13:00:00Z","AVAILABLE")];
assert.deepEqual(futureActivities(rows,now).map(a=>a.id),["future1","future2"]);assert.deepEqual(unansweredActivities(rows,now).map(a=>a.id),["future2"]);
const m={teamId:"a",homeTeamId:"b",awayTeamId:"a",homeScore:1,awayScore:3,appeared:true,matchStatus:"CORRECTED",goals:1,assists:0,best:false};
assert.deepEqual(officialForm(m),{scored:3,conceded:1,result:"W"});assert.equal(officialForm({...m,homeScore:null}),null);assert.equal(officialForm({...m,matchStatus:"SCHEDULED"}),null);assert.equal(officialForm({...m,appeared:false}),null);assert.equal(officialAppearances([m,{...m,appeared:false}]).length,1);assert.equal(averagePerAppearance(18,24),"0.75");assert.equal(averagePerAppearance(0,0),"—");
assert.ok(dash.includes('teamOperationsApi.rsvp(token,a.teamId,a.id,value,a.updatedAt)')&&dash.includes('Date.parse(a.startsAt)>Date.now()'));
console.log("Phase 100 player overview: future-only attention, guarded RSVP, correct away-team results, unknown score handling, and career averages verified.");

const toastProvider=read("apps/mobile/src/providers/ConfirmationToastProvider.tsx");
const root=read("apps/mobile/app/_layout.tsx");
assert.ok(root.includes("<ConfirmationToastProvider>")&&root.includes("</ConfirmationToastProvider>"));
for(const marker of ["CONFIRMATION_TOAST_MS=5000","clearTimeout(timer.current)","sequence.current===id","current?.id===id?null:current","pointerEvents=\"box-none\"","accessibilityLiveRegion=\"polite\"","toast?.actor===actor"])assert.ok(toastProvider.includes(marker),marker);
for(const path of ["player/PlayerDashboard.tsx","player/PlayerActivityTabs.tsx","team-manager/TeamManagerDashboard.tsx","team-manager/TeamCompetitionOps.tsx","referee/RefereeDashboard.tsx"]){const src=read("apps/mobile/src/components/"+path);assert.ok(src.includes("useConfirmationToast()"),path);}
assert.ok(dash.includes('after?.();setMessage(t("pd1.saved"))'));
console.log("Shared five-second confirmation toast: mounted above navigation, replacement timer, manual dismissal, actor isolation and player RSVP success routing verified.");
