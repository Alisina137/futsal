import assert from "node:assert/strict";
import {test} from "node:test";
import {activeVenueFilterKeys,clearVenueFilter,tonightVenueFilters} from "../../apps/mobile/src/lib/venue-filter-actions.ts";
import {normalizeVenueAmenities,readSavedVenueFilters,recentSearches,rememberSearch,removeRecentSearch,venueRecentSearchKey} from "../../apps/mobile/src/lib/discovery-preferences.ts";
const today="2026-12-07";
const base={date:today,period:"any",startTime:"06:00",endTime:"23:00",availableOnly:false,minPrice:"",maxPrice:"",sort:"recommended"};
test("each recorded facility has an independent chip",()=>{
 const value={...base,amenities:["PARKING","LIGHTING"]};
 assert.deepEqual(activeVenueFilterKeys(value,today),["amenity:PARKING","amenity:LIGHTING"]);
 assert.deepEqual(clearVenueFilter(value,"amenity:PARKING",today).amenities,["LIGHTING"]);
 assert.deepEqual(tonightVenueFilters(value,today).amenities,value.amenities);
});
test("saved filters support old preferences and reject invalid facilities",()=>{
 const parse=filters=>readSavedVenueFilters(JSON.stringify({province:"Kabul",filters}),today);
 assert.deepEqual(parse(base).filters.amenities,[]);
 assert.deepEqual(parse({...base,amenities:["SHOWERS"]}).filters.amenities,["SHOWERS"]);
 for(const amenities of [null,["UNKNOWN"],["LIGHTING","LIGHTING"],"PARKING"])assert.equal(parse({...base,amenities}),null);
 assert.deepEqual(normalizeVenueAmenities(undefined),[]);
});
test("history is scoped by account, capped, case-insensitively deduplicated and removable",()=>{
 assert.notEqual(venueRecentSearchKey("alice"),venueRecentSearchKey("bob"));
 assert.notEqual(venueRecentSearchKey("guest"),venueRecentSearchKey(undefined));
 assert.deepEqual(rememberSearch(["Kabul","Arena"]," kabul "),["kabul","Arena"]);
 assert.deepEqual(removeRecentSearch(["Kabul","Arena"],"KABUL"),["Arena"]);
 assert.deepEqual(recentSearches("broken"),[]);
 assert.equal(Array.from({length:12},(_,i)=>"Court "+i).reduce(rememberSearch,[]).length,8);
});
