import {test} from "node:test";
import assert from "node:assert/strict";
import {activeVenueFilterKeys,clearVenueFilter,tonightVenueFilters,isTonightVenueFilter,validVenueFilterRange} from "../../apps/mobile/src/lib/venue-filter-actions.ts";
const today="2026-12-07";
const base={date:today,period:"any",startTime:"06:00",endTime:"23:00",availableOnly:false,minPrice:"",maxPrice:"",sort:"recommended"};
test("default filters do not generate chips",()=>assert.deepEqual(activeVenueFilterKeys(base,today),[]));
test("every non-default criterion appears once, including a zero price",()=>{
 const draft={...base,date:"2026-12-08",period:"custom",availableOnly:true,minPrice:"0",maxPrice:"900",sort:"nearest"};
 const keys=activeVenueFilterKeys(draft,today);
 assert.deepEqual(keys,["date","period","availableOnly","minPrice","maxPrice","sort"]);
 assert.deepEqual(keys.reduce((v,k)=>clearVenueFilter(v,k,today),draft),base);
});
test("tonight uses Kabul today and bookable evening while preserving prices and sorting",()=>{
 const draft={...base,date:"2026-12-09",minPrice:"200",maxPrice:"500",sort:"nearest",period:"custom"};
 const next=tonightVenueFilters(draft,today);
 assert.deepEqual(next,{...draft,date:today,period:"evening",availableOnly:true});
 assert.ok(isTonightVenueFilter(next,today));
 assert.equal(isTonightVenueFilter({...next,availableOnly:false},today),false);
 assert.equal(isTonightVenueFilter(next,"2026-12-08"),false);
 assert.deepEqual(activeVenueFilterKeys(next,today),["period","availableOnly","minPrice","maxPrice","sort"]);
});
test("removing custom period restores defaults without clearing another field",()=>{
 const draft={...base,period:"custom",startTime:"12:30",endTime:"14:00",sort:"nearest"};
 assert.deepEqual(clearVenueFilter(draft,"period",today),{...base,sort:"nearest"});
});
test("invalid price/time ranges never qualify for a live request or save",()=>{
 for(const draft of [{minPrice:"900",maxPrice:"100"},{maxPrice:"1000001"},{minPrice:"-1"},{minPrice:"1.5"},{period:"custom",startTime:"18:00",endTime:"12:00"}])assert.equal(validVenueFilterRange({...base,...draft}),false);
 assert.equal(validVenueFilterRange({...base,minPrice:"0",maxPrice:"1000000"}),true);
 assert.equal(validVenueFilterRange({...base,period:"evening",startTime:"18:00",endTime:"12:00"}),true);
});
