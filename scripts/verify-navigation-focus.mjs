import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

const hook=read("apps/mobile/src/hooks/useVisibleTab.ts");
for(const word of ["requestAnimationFrame","cell.x+cell.width/2-viewport.current/2",
  "content.current-viewport.current","onContentSize","onViewport","cellLayout",
  "scrollTo({x,y:0,animated})"]){
  assert.ok(hook.includes(word),"Layout-based active tab visibility missing: "+word);
}
const venue=read("apps/mobile/app/(app)/venues/[venueId].tsx");
const venueNavigation=read("apps/mobile/src/lib/venue-detail-navigation.ts");
assert.ok(venueNavigation.includes('main:bookingDeepLink?"reserve":reviewBookingId?"about":"media"'),
  "Initial venue must default to Media while Reserve/Reviews deep links take priority.");
for(const word of ["useVisibleTab<VenueMainTab>(main)","<OptionSelect",
  "mainNav.scrollRef","options={venueSubtabs[main].map","mainNav.cellLayout(item.id,event)",
  "value={sub[main]??venueSubtabs[main][0]!}","switchVenueMain(current,id,target)",
  "initialVenueNavigation(bookingDeepLink,reviewBookingId)"]){
  assert.ok(venue.includes(word),"Venue navigation invariant missing: "+word);
}
// Sub-navigation bars fill the available width instead of clustering at an
// RTL/LTR edge; 96px minimum tabs keep long localized labels scrollable.
for(const [name,component,frame,row,item,selected] of [
  ["team",read("apps/mobile/src/components/social/TeamDetailExperience.tsx"),
    "subFrame","subRow","sub","subSelected"],
]){
  for(const marker of [
    "style={styles."+frame+"}",
    row+":{flexGrow:1",
    item+":{flex:1,minWidth:96,minHeight:44",
    selected+":{borderColor:colors.primary,backgroundColor:colors.primary}",
    'variant="body" weight="semibold" numberOfLines={2}',
    "onContentSizeChange={subNav.onContentSize}",
    "subNav.focus("
  ])assert.ok(component.includes(marker),
    name+" subnavigation layout/selection missing: "+marker);
}
const team=read("apps/mobile/src/components/social/TeamDetailExperience.tsx");
for(const word of ["useVisibleTab<Tab>(tab)","useVisibleTab<string>(subs[tab]",
  "mainNav.scrollRef","subNav.scrollRef","mainNav.cellLayout(item.id,event)",
  "subNav.cellLayout(key,event)","switchTeamMain(current,value,target)"]){
  assert.ok(team.includes(word),"Team detail navigation invariant missing: "+word);
}
for(const p of [
  "apps/mobile/src/components/owner/OwnerTopNav.tsx",
  "apps/mobile/src/components/owner/timetable/TimetableSubNav.tsx",
  "apps/mobile/src/components/player/PlayerDashboard.tsx",
  "apps/mobile/src/components/referee/RefereeDashboard.tsx",
  "apps/mobile/app/(app)/competitions/[competitionId].tsx",
]){
  const source=read(p);
  assert.ok(source.includes("scrollTo({"),"Navigation must focus horizontally: "+p);
  assert.ok(source.includes("accessibilityState={{selected"),"Must visually identify selected tab: "+p);
}

const competition=read("apps/mobile/app/(app)/competitions/[competitionId].tsx");
for(const [name,source,marker] of [
  ["venue",venue,'testID="venue-tab-content"'],
  ["team",team,'testID="team-tab-content"'],
  ["competition",competition,'testID="competition-tab-content"'],
]){
  assert.ok(source.includes(marker)&&source.includes("minHeight:viewportHeight"),
    name+" navigation must reserve stable content height when changing tabs.");
  assert.ok(source.includes("useWindowDimensions()"),
    name+" content height guard must use the live device viewport.");
}
const venueChoose=venue.slice(venue.indexOf("function chooseMain("),venue.indexOf("function reserve("));
const teamChoose=team.slice(team.indexOf("function chooseTab("),team.indexOf("  const role=",team.indexOf("function chooseTab(")));
const competitionChoose=competition.slice(competition.indexOf("function switchTab("),competition.indexOf("function registrationLayout("));
for(const [name,handler] of [["venue",venueChoose],["team",teamChoose],["competition",competitionChoose]]){
  assert.ok(!handler.includes("scrollTo({")&&!handler.includes("scrollToEnd("),
    name+" tab press must not trigger vertical scrolling or a pseudo page refresh.");
}
assert.ok(venue.includes("mainNav.focus(id,true)")&&team.includes("mainNav.focus(value,true)")
  &&competition.includes("focusSelectedTab(next,true)"),
  "Removing vertical scroll-to-top must not break horizontal active tab focus.");
assert.ok(competition.includes('focusRegistration!=="1"')&&
  competition.includes("contentY.current+y"),
  "Explicit registration deep links must still be allowed to scroll to their target.");

const player=read("apps/mobile/src/components/player/PlayerDashboard.tsx");
assert.ok(player.includes('const [tab,setTab]=useState<Section>("overview")')&&
  player.includes('useState<ActivityTab>("schedule")')&&
  player.includes('useState<CareerTab>("statistics")')&&
  player.includes('setActivityTab("schedule");setCareerTab("statistics")'),
  "Player must default to Overview, Schedule and Statistics for each account (Phase 90).");
assert.ok(player.includes('tab==="activity"?<SectionNavigation kind="activity"')&&
  player.includes('tab==="career"?<SectionNavigation kind="career"')&&
  player.includes('useVisibleTab<T>(selected)')&&
  player.includes('testID={"player-"+kind+"-subnavigation"}')&&
  player.includes('moreNavRow:{alignItems:"center"'),
  "Player nested tabs must be visible, RTL-aware and focus horizontally.");
assert.ok(player.includes('if(id!==tab)setTab(id);')&&
  !player.includes('if(id==="more"'),
  "Player subtab choice must persist across main-tab switches.");
const manager=read("apps/mobile/src/components/team-manager/TeamManagerDashboard.tsx");
assert.ok(manager.includes('useState<Section>("overview")')&&manager.includes('testID="tm93-main-tabs"')&&manager.includes('testID="tm93-about-tabs"')&&!manager.includes("navRef.current?.scrollTo"));
assert.ok(manager.includes('useState<AboutTeamSection>("players")')&&
  manager.includes('section==="aboutTeam"?lastAboutTeamTab:section')&&
  manager.includes('setLastAboutTeamTab(section)'),
  "About Team must default to Players and restore the previously selected subtab.");
const admin=read("apps/mobile/app/(app)/admin/index.tsx");
assert.ok(admin.includes('useState<SectionKey>("dashboard")'));
assert.ok(!admin.includes('sessionStorage?.getItem("futsal.admin.section")'),
  "Admin must default to the first section.");
const sidebar=read("apps/mobile/src/components/admin/AdminSidebar.tsx");
assert.ok(sidebar.includes("navRef.current?.scrollTo")&&sidebar.includes("activeGroup"));
const publicNav=read("apps/mobile/src/components/ui/PublicTopNavigation.tsx");
assert.ok(publicNav.includes("selectedPublicDestination(pathname)")&&publicNav.includes("tabNav.cellLayout(item.href,event)"));
assert.ok(publicNav.includes("accessibilityState={{selected:active}}"));
console.log("Navigation focus verified: first-tab defaults, RTL active tab scroll for venue/team, existing main dashboard focus, admin sidebar selected row.");
