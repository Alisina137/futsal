import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const root="apps/mobile/src/components/";
const d=read(root+"team-manager/TeamManagerDashboard.tsx");
const select=read(root+"ui/OptionSelect.tsx");

// Identity metadata must be rendered within the real selectable control, not below it.
assert.match(select,/supportingContent\?:ReactNode/);
assert.match(select,/supportingContent\?<View style=\{styles.valueStack\}>/);
assert.match(select,/supportingAccessibilityText/);
assert.match(select,/accessibilityValue=\{\{text:\[current,supportingAccessibilityText\]/);
assert.match(select,/fieldWithSupporting:\{minHeight:62/);
assert.match(d,/supportingContent=\{identityCity\|\|identityStatus\?<View/);
assert.match(d,/identityStatus\?<View style=\{\[styles.identityStatus/);
assert.match(d,/backgroundColor:identityStatusColor/);
assert.match(d,/identityCity=identityReady\?team.city:\(selectedTeam\?\.city\?\?""\)/);
assert.match(d,/identityStatus=identityReady\?\(overview.canWrite\?/);
assert.match(d,/identityStatusColor=identityReady&&overview.canWrite\?colors.success:colors.warning/);
assert.match(d,/flexDirection:isRTL\?"row-reverse":"row"/);
assert.match(d,/onChange=\{switchTeam\}/);
assert.match(d,/\{visibleTeams.length>0\?<View style=\{\[styles.teamSelector/);
assert.match(d,/\{mainTabs.map\(item=><Pressable/);
for(const tab of ["overview","aboutTeam","media","statistics","settings"])
  assert.ok(d.includes('id:"'+tab+'"'),"shared fixed header should cover "+tab);
assert.equal((d.match(/supportingContent=\{identityCity/g)||[]).length,1);
console.log("Team Manager header: selected team, city and verified status are inside one accessible RTL-safe dropdown for all five tabs.");
