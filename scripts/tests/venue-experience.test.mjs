import assert from "node:assert/strict";
import {test} from "node:test";
import {todayVenueAvailability,regularHoursToday,venueDirectionsUrl,slotDayState} from "../../apps/mobile/src/lib/venue-experience.ts";
const date="2026-12-06",now=Date.parse("2026-12-06T06:00:00Z");
const slot={venueId:"v1",startsAt:"2026-12-06T09:00:00Z"};
const base={venue:{id:"v1",onlineBookingEnabled:true},date,live:true,slots:[slot],timeline:[slot]};
test("authoritative availability, paused, full, empty and unknown are distinct",()=>{
 assert.deepEqual(todayVenueAvailability(base,"v1",date,now),{state:"available",count:1});
 assert.equal(todayVenueAvailability({...base,venue:{...base.venue,onlineBookingEnabled:false}},"v1",date,now).state,"paused");
 assert.equal(todayVenueAvailability({...base,slots:[]},"v1",date,now).state,"unavailable");
 assert.equal(todayVenueAvailability({...base,slots:[],timeline:[]},"v1",date,now).state,"noSchedule");
 assert.equal(todayVenueAvailability({...base,slots:[],timeline:undefined},"v1",date,now).state,"unavailable");
 for(const value of [null,{...base,date:"2026-12-07"},{...base,live:false},{...base,venue:{id:"other"}}])assert.equal(todayVenueAvailability(value,"v1",date,now).state,"unknown");
 assert.equal(todayVenueAvailability(base,"v1",date,Date.parse(slot.startsAt)).state,"unavailable");
 assert.equal(todayVenueAvailability({...base,slots:[{...slot,venueId:"other"}]},"v1",date,now).count,0);
});
test("regular hours use venue-local day and do not claim physical opening",()=>{
 const openingHours=[{dayOfWeek:0,isClosed:true},{dayOfWeek:1,isClosed:false,opensAt:"08:00",closesAt:"22:00"}];
 const midnight=new Date("2026-12-06T20:00:00Z");
 assert.equal(regularHoursToday({openingHours,timezone:"Asia/Kabul"},midnight).dayOfWeek,1);
 assert.equal(regularHoursToday({openingHours,timezone:"UTC"},midnight).isClosed,true);
 assert.equal(regularHoursToday({openingHours:[],timezone:"Asia/Kabul"},midnight),null);
 assert.equal(regularHoursToday({openingHours,timezone:"Invalid/Zone"},midnight),null);
});
test("directions use valid venue coordinates without requesting user location",()=>{
 assert.equal(new URL(venueDirectionsUrl(34.5,69.2)).searchParams.get("destination"),"34.5,69.2");
 for(const [a,b] of [[null,69],[91,69],[34,181],[NaN,69],[34,Infinity]])assert.equal(venueDirectionsUrl(a,b),null);
});
test("failed and cached timetable results are never treated as confirmed empty days",()=>{
 assert.equal(slotDayState(undefined),"unknown");
 assert.equal(slotDayState({slots:[],fresh:false,failed:true}),"unknown");
 assert.equal(slotDayState({slots:[],fresh:false,failed:false}),"cached");
 assert.equal(slotDayState({slots:[],fresh:true,failed:false}),"empty");
 assert.equal(slotDayState({slots:[slot],fresh:true,failed:false}),"scheduled");
});
