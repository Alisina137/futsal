import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const screen=read("apps/mobile/src/components/social/TeamDetailExperience.tsx");
const client=read("apps/mobile/src/lib/api.ts");
const manager=read("apps/mobile/src/components/team-manager/TeamManagerDashboard.tsx");
const pkg=JSON.parse(read("package.json"));

const heroStart=screen.indexOf('<View style={styles.profileCard}>');
const heroEnd=screen.indexOf('<View style={styles.tabContainer}>',heroStart);
assert.ok(heroStart>=0&&heroEnd>heroStart,"Public team hero is missing");
const hero=screen.slice(heroStart,heroEnd);
for(const token of [
  '<View testID="team-profile-cover"',
  'cover?<Image source={{uri:cover}} resizeMode="cover"',
  'style={StyleSheet.absoluteFill}',
  'testID="team-header-share"',
  'style={styles.identity}',
  'style={styles.teamName}>{team.name}</AppText>',
  'testID="team-header-crest"',
  'crest?<Image source={{uri:crest}}',
  'team.rosterCount',
  'displayTeamFollowerCount(followState?.followerCount)',
  'testID="team-header-actions"',
  'value={highlights?String(highlights.stats.played):"—"}',
]){
  assert.ok(hero.includes(token),"Team cover-only hero lost existing content: "+token);
}
assert.ok(screen.includes("resolveMediaImageUrl(team?.logoUrl)")&&hero.includes("styles.crest"),
  "The approved redesign must show the actual crest beside identity.");
assert.ok(!hero.includes("team-header-shortcuts"),"Do not duplicate main tabs with shortcuts.");
assert.ok(!hero.includes("team.name.slice(0,2).toUpperCase()"),
  "Hero must not show generated initials profile circle.");
assert.ok(!screen.includes("teamLogo:{height:84")&&!screen.includes("marginTop:-40"),
  "Remove unused overlapping profile-circle styles from team detail.");
assert.ok(screen.includes(
  'identity:{alignItems:"center",gap:10,padding:12,paddingTop:12}'),
  "Resting team title should have natural spacing below the cover.");
assert.ok(screen.includes("styles.avatarEmpty")&&screen.includes("styles.playerAvatar"),
  "Squad player avatars should not be removed by the team hero change.");
assert.ok(client.includes("coverImageUrl:string|null")&&
  manager.includes("<TeamProfileSettings")&&read("apps/mobile/src/components/team-manager/TeamProfileSettings.tsx").includes('testID="team-cover-settings"'),
  "Manager cover upload and public background persistence remain unchanged.");
assert.ok(pkg.scripts["verify:team-cover-only-hero"]?.includes("verify-team-cover-only-hero.mjs"));
assert.ok(pkg.scripts.verify.includes("pnpm verify:team-cover-only-hero"));
console.log("Team Detail hero verified: compact cover, separate crest, natural title spacing, existing actions, player portraits and manager cover settings retained.");
