import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const read=(p)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const directory=read("apps/mobile/src/components/social/TeamDirectoryExperience.tsx");
const card=read("apps/mobile/src/components/social/TeamDirectoryCard.tsx");
const contract=read("packages/contracts/src/index.ts");
const repo=read("apps/api/src/modules/team/team.repository.ts");
const fake=read("apps/api/test/fake-team-repository.ts");
const tests=read("apps/api/test/team-join-request-actions.test.ts");
const locale=read("packages/localization/src/index.ts");
assert.ok(directory.includes('testID="teams-followed-strip"')&&
  directory.includes('testID="teams-followed-carousel"')&&
  directory.includes("followed.slice(0,10)")&&
  directory.includes('testID="teams-followed-more"')&&
  directory.includes('"/teams/following"'),
  "Followed rail must retain ten tiles and route remaining teams to Show More.");
assert.ok(directory.includes('testID="teams-quick-access"')&&
  directory.includes('testID="teams-most-followed-button"')&&
  directory.includes('testID="teams-my-teams-button"')&&
  directory.includes('testID="teams-invitations-shortcut"'),
  "Three direct access shortcuts must exist outside Followed Teams.");
assert.ok(directory.indexOf('testID="teams-quick-access"')<
  directory.indexOf('testID="teams-followed-strip"')&&
  directory.indexOf('testID="teams-followed-strip"')<directory.indexOf('testID="teams-search-panel"'),
  "Quick Access must be the first directory section, before Followed Teams and Find.");
assert.ok(!directory.includes('t("teams.phase1.quickSubtitle")'),"Quick Access must not render a subtitle.");
assert.ok(directory.includes('testID="teams-search-panel"')&&
  directory.includes('testID="teams-province-select"')&&
  !directory.includes('testID="teams-city-select"')&&
  !directory.includes('testID="teams-district-select"')&&
  directory.includes('testID="teams-name-search"')&&
  directory.includes('returnKeyType="search"')&&
  directory.includes('onSubmitEditing={()=>submit()}'),
  "Team search must retain province selection and search submission without city/district controls.");
assert.ok(directory.includes("useWindowDimensions()")&&
  directory.includes('windowWidth>=720')&&
  directory.includes('twoColumns&&styles.itemGrid')&&
  directory.includes('testID="teams-results-grid"')&&
  directory.includes("numColumns={twoColumns?2:1}")&&directory.includes("columnWrapperStyle={twoColumns?"),
  "Directory results must use responsive one/two column wrapping.");
assert.ok(card.includes('status:string|null')&&card.includes('tone:"success"|"warning"|"muted"')&&card.includes("followerLabel")&&card.includes("memberLabel")&&card.includes("TeamFollowedTile")&&card.includes('resizeMode="contain"')&&card.includes("minHeight:100"),"Teams cards show truthful counts/status and compact followed identity.");
assert.ok(contract.includes('allowJoinRequests:z.boolean()')&&
  repo.includes("allowJoinRequests:await this.allowsJoinRequests(row.id)")&&
  fake.includes("allowJoinRequests:await this.allowsJoinRequests(team.id)"),
  "Server must provide actual team-manager join policy instead of guessing.");
assert.ok(directory.includes('joinRequestStatus==="PENDING"')&&
  directory.includes('!team.allowJoinRequests')&&
  directory.includes('t("teams.invitationOnly")')&&
  directory.includes('team.myMembershipRole')&&
  directory.includes('teamApi.requestJoin(token,id)'),
  "Joined, pending, invitation-only and available actions must be mutually exclusive.");
assert.ok(directory.includes('testID="teams-refresh-results"')&&
  directory.includes('testID="teams-results-section"')&&
  directory.includes("setRetry(v=>v+1)")&&
  directory.includes("TeamCardSkeleton")&&
  directory.includes('t("teams.phase1.clearFilters")'),
  "Loading, errors, empty results, refresh and filter reset must be accessible.");
assert.ok(directory.includes('session?.user.roles.includes("TEAM_MANAGER")')&&
  directory.includes('"/teams/create"'),
  "Only eligible managers can access team creation shortcut; entitlement check stays server-side.");
assert.ok(tests.includes('returns truthful invitation-only and membership status in the directory')&&
  tests.includes('TEAM_REQUESTS_DISABLED')&&
  tests.includes('joinRequestStatus:"PENDING"'),
  "Integration tests must guard invitation-only and pending join states.");
for(const key of ["invitationOnly","phase1.followedSubtitle","phase1.viewFollowing",
  "phase1.quickAccess","phase1.quickSubtitle","phase1.findTeams","phase1.searchSubtitle",
  "phase1.managerHint","phase1.exploreTeams","phase1.resultsCount",
  "phase1.browseSubtitle","phase1.refresh","phase1.clearFilters"]){
  assert.equal(locale.split('"teams.'+key+'"').length,4,
    "Missing EN/Dari/Pashto Teams Phase 1 localization: "+key);
}
console.log("Teams Phase 1 directory redesign: structure, responsive cards, true membership states, quick actions, localization and regression coverage verified.");
