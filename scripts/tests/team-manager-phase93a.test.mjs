import test from "node:test";
import assert from "node:assert/strict";
import {teamManagerMobileLayout} from "../../apps/mobile/src/lib/team-manager-mobile-layout.ts";
for(const width of [300,320,360,390,420]){
  test("Group A logical width "+width,()=>{
    const layout=teamManagerMobileLayout(width,1);
    assert.equal(layout.contentWidth,width-20);
    assert.ok(layout.compactNav);
    assert.ok(layout.mainTabWidth>=44&&layout.subTabWidth>=44&&layout.playerTabWidth>=44);
    assert.equal(layout.metricColumns,width>=350?4:2);
    assert.equal(layout.inlineFilters,width>=340);
    const large=teamManagerMobileLayout(width,1.5);
    assert.equal(large.compactNav,false);assert.equal(large.inlineFilters,false);assert.equal(large.metricColumns,2);
  });
}
