import test from "node:test";
import assert from "node:assert/strict";
import {rosterMatches,rosterShirtNumber,rosterTargetAllowed,rosterScopeAllowed} from "../../apps/mobile/src/lib/team-manager-roster.ts";
const p={userId:"p",publicDisplayName:"Ahmad رحیمی",shirtNumber:12,position:"ALA"},m={...p,userId:"m"};
test("Roster search honors player name, jersey and position",()=>{
 assert.ok(rosterMatches(p," ahmad "));assert.ok(rosterMatches(p,"#12"));assert.ok(rosterMatches(p,"رحیمی","ALA"));
 assert.ok(!rosterMatches(p,"12","FIXO"));assert.ok(!rosterMatches(p,"xyz"));
});
test("Optional jersey accepts only integer 1–99",()=>{
 assert.equal(rosterShirtNumber(""),null);assert.equal(rosterShirtNumber(" 9 "),9);assert.equal(rosterShirtNumber("99"),99);
 for(const input of ["0","100","1.1","1e1","-1","a"])assert.equal(rosterShirtNumber(input),undefined);
});
test("Member actions require current roster; manager cannot remove, transfer to, or appoint self",()=>{
 for(const kind of ["REMOVE","TRANSFER","CAPTAIN"]){assert.ok(!rosterTargetAllowed("m","m",[m,p],kind));assert.ok(rosterTargetAllowed("m","p",[m,p],kind));assert.ok(!rosterTargetAllowed("m","foreign",[m,p],kind));}
 assert.ok(rosterTargetAllowed("m","m",[m,p],"SHIRT"));
});
test("Manager scope rejects foreign team, account and role",()=>{
 const team={id:"t",managerUserId:"m"};
 assert.ok(rosterScopeAllowed(team,"t","m",["TEAM_MANAGER"]));
 assert.ok(!rosterScopeAllowed(team,"other","m",["TEAM_MANAGER"]));
 assert.ok(!rosterScopeAllowed(team,"t","p",["TEAM_MANAGER"]));
 assert.ok(!rosterScopeAllowed(team,"t","m",["PLAYER"]));
});
