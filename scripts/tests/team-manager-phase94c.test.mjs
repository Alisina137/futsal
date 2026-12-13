import test from "node:test";
import assert from "node:assert/strict";
import {selectedTeamBillingScope,managerOverviewInboxOrigin,overviewInboxInitialFilter} from "../../apps/mobile/src/lib/team-manager-overview-destinations.ts";
const team={id:"t",name:"Team",managerUserId:"u"},slot={id:"s",teamId:"t",userId:"u",status:"EXPIRED"};
test("Selected team billing scopes base and exact extra renewal separately",()=>{
 assert.deepEqual(selectedTeamBillingScope("u","t",[team],[]),{name:"Team",slot:null});
 assert.deepEqual(selectedTeamBillingScope("u","t",[team],[slot]),{name:"Team",slot});
 assert.deepEqual(selectedTeamBillingScope("u","t",[team],[{...slot,teamId:"other"}]),{name:"Team",slot:null});
});
test("Foreign, missing and ambiguous licenses fail closed",()=>{
 assert.equal(selectedTeamBillingScope("other","t",[team],[slot]),null);
 assert.equal(selectedTeamBillingScope("u","other",[team],[slot]),null);
 assert.equal(selectedTeamBillingScope("u","t",[team],[{...slot,userId:"other"}]),null);
 assert.equal(selectedTeamBillingScope("u","t",[team],[slot,{...slot,id:"s2"}]),null);
});
test("Only real uncompleted dashboard predecessors may pop the inbox",()=>{
 const prev={key:"a",path:"/dashboard"},current={key:"b",path:"/notifications",origin:"a"};
 assert.equal(managerOverviewInboxOrigin("/notifications",["TEAM_MANAGER"],current,prev),true);
 assert.equal(managerOverviewInboxOrigin("/notifications",["PLAYER"],current,prev),false);
 assert.equal(managerOverviewInboxOrigin("/notifications",["TEAM_MANAGER"],{...current,origin:"forged"},prev),false);
 assert.equal(managerOverviewInboxOrigin("/notifications",["TEAM_MANAGER"],current,{...prev,completed:true}),false);
 assert.equal(managerOverviewInboxOrigin("/notifications",["TEAM_MANAGER"],current,undefined),false);
 assert.equal(managerOverviewInboxOrigin("/notifications/preferences",["TEAM_MANAGER"],current,prev),false);
});
test("Only contextual manager entry starts unread; global inbox remains All",()=>{
 assert.equal(overviewInboxInitialFilter(true,"1"),"UNREAD");
 assert.equal(overviewInboxInitialFilter(false,"1"),"ALL");
 assert.equal(overviewInboxInitialFilter(true,undefined),"ALL");
});
