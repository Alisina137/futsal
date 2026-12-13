import test from "node:test";
import assert from "node:assert/strict";
import {replaceLineupStarter,stageManagerLineup,takeManagerLineup,pendingLineupTeam} from "../../apps/mobile/src/lib/team-manager-lineup.ts";
import {matchingTeamBookingSlot,stageBookingActivity,takeBookingActivity,pendingBookingTeam} from "../../apps/mobile/src/lib/team-manager-booking.ts";
const eligible=new Set(["a","b","c","d","e","f","g"]);
test("Starter replacement cannot duplicate a player or bypass roster eligibility",()=>{
 const before=["a","b","c","d","e"];
 assert.equal(replaceLineupStarter(before,["f"],"a",0,"b",eligible),null);
 assert.equal(replaceLineupStarter(before,["f"],"a",0,"unknown",eligible),null);
 assert.equal(replaceLineupStarter(before,["f"],"a",5,"g",eligible),null);
 assert.deepEqual(replaceLineupStarter(before,["f"],"a",0,"f",eligible),{starters:["f","b","c","d","e"],substitutes:[],captain:null});
 assert.deepEqual(before,["a","b","c","d","e"]);
 assert.deepEqual(replaceLineupStarter(["a"],["b"],"b",1,"b",eligible),{starters:["a","b"],substitutes:[],captain:"b"});
 assert.deepEqual(replaceLineupStarter(["a","b"],[],"b",1,null,eligible),{starters:["a"],substitutes:[],captain:null});
});
test("Live slot review requires same venue, area, exact period, promotion and price",()=>{
 const slot={venueId:"v",areaId:"a",startsAt:"2027-01-01T12:00:00Z",endsAt:"2027-01-01T13:00:00Z",priceAfn:500,promotionId:null,status:"AVAILABLE"};
 assert.equal(matchingTeamBookingSlot([slot],slot,"v"),slot);
 for(const changed of [{venueId:"x"},{areaId:"x"},{startsAt:"x"},{endsAt:"x"},{priceAfn:550},{promotionId:"x"},{status:"UNAVAILABLE"}])assert.equal(matchingTeamBookingSlot([{...slot,...changed}],slot,"v"),undefined);
});
test("Booking handoff is explicit, only confirmed own future reservations, scoped and single-use",()=>{
 const receipt={id:"b",venueName:"Venue",startsAt:new Date(Date.now()+3600000).toISOString(),endsAt:new Date(Date.now()+7200000).toISOString(),playerUserId:"user",status:"CONFIRMED"};
 assert.equal(stageBookingActivity("user","t",{...receipt,status:"PENDING"}),false);
 assert.equal(stageBookingActivity("other","t",receipt),false);
 assert.equal(stageBookingActivity("user","t",receipt),true);
 assert.equal(pendingBookingTeam("user"),"t");
 assert.equal(takeBookingActivity("user","wrong"),null);
 assert.equal(takeBookingActivity("user","t").bookingId,"b");
 assert.equal(takeBookingActivity("user","t"),null);
});
test("Lineup focus cannot cross actor or team",()=>{
 stageManagerLineup("u","t","m");assert.equal(pendingLineupTeam("u"),"t");assert.equal(takeManagerLineup("u","x"),null);assert.equal(takeManagerLineup("u","t"),"m");assert.equal(takeManagerLineup("u","t"),null);
 stageManagerLineup("u","t","m");assert.equal(takeManagerLineup("other","t"),null);assert.equal(takeManagerLineup("u","t"),null);
});
