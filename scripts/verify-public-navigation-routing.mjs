import assert from "node:assert/strict";import {selectedPublicDestination,publicTabMinimumWidth,shouldFitPublicTabs,publicTabFitWeight,englishTabHorizontalPadding,publicDestinations} from "../apps/mobile/src/lib/public-navigation.ts";
for(const path of ["/bookings","/settings","/owner/overview","/dashboard","/venues-example"])assert.equal(selectedPublicDestination(path),null,path);
for(const [path,expected] of [["/home","/home"],["/feed","/home"],["/posts/123/comments","/home"],["/venues/123","/venues"],["/teams/123","/teams"],["/competitions/123","/competitions"],["/notifications","/notifications"]])assert.equal(selectedPublicDestination(path),expected);
assert.ok(publicTabMinimumWidth(2)>publicTabMinimumWidth(1));
console.log("Phase 17 route selection and large-text tab widths passed.");

for(const width of [320,360,375,390,412,720])assert.ok(shouldFitPublicTabs("en",1,width));
assert.ok(!shouldFitPublicTabs("en",1,319));assert.ok(!shouldFitPublicTabs("en",1.5,390));assert.ok(!shouldFitPublicTabs("fa-AF",1,390));assert.ok(!shouldFitPublicTabs("ps-AF",1,390));

assert.deepEqual(publicDestinations.map(englishTabHorizontalPadding),[1,1,1,2,2]);
assert.deepEqual(publicDestinations.map(publicTabFitWeight),[18,18,18,23,23]);
assert.equal(publicDestinations.reduce((total,route)=>total+publicTabFitWeight(route),0),100);
