import {test} from "node:test";
import assert from "node:assert/strict";
import {venueViewPreferenceKey,readVenueViewPreference,resolveVenueViewPreference} from "../../apps/mobile/src/lib/venue-view-preference.ts";
test("list is the safe default for missing or corrupted storage",()=>{
 for(const raw of [null,"","invalid","MAP","{\"mode\":\"map\"}"])assert.equal(readVenueViewPreference(raw),"list");
 assert.equal(readVenueViewPreference("list"),"list");
 assert.equal(readVenueViewPreference("map"),"map");
});
test("preferences are separate per account and guest",()=>{
 assert.notEqual(venueViewPreferenceKey("a"),venueViewPreferenceKey("b"));
 assert.notEqual(venueViewPreferenceKey("guest"),venueViewPreferenceKey(null));
 assert.equal(venueViewPreferenceKey(null),venueViewPreferenceKey(undefined));
});
test("late hydration cannot overwrite an explicit choice",()=>{
 assert.equal(resolveVenueViewPreference("map",0,0),"map");
 assert.equal(resolveVenueViewPreference("map",0,1),null);
 assert.equal(resolveVenueViewPreference("list",1,3),null);
});
