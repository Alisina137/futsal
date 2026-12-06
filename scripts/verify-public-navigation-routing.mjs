import assert from "node:assert/strict";import {selectedPublicDestination,publicTabMinimumWidth} from "../apps/mobile/src/lib/public-navigation.ts";
for(const path of ["/bookings","/settings","/owner/overview","/dashboard","/venues-example"])assert.equal(selectedPublicDestination(path),null,path);
for(const [path,expected] of [["/home","/home"],["/feed","/home"],["/posts/123/comments","/home"],["/venues/123","/venues"],["/teams/123","/teams"],["/competitions/123","/competitions"],["/notifications","/notifications"]])assert.equal(selectedPublicDestination(path),expected);
assert.ok(publicTabMinimumWidth(2)>publicTabMinimumWidth(1));
console.log("Phase 17 route selection and large-text tab widths passed.");
