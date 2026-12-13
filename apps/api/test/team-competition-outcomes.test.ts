import {describe,it,expect} from "vitest";
import {teamCompetitionOutcome,type OutcomeFixture} from "../src/modules/team/team-competition-outcomes.js";
const league={format:"LEAGUE",status:"COMPLETED",completedAt:new Date(),registrationStatus:"ACCEPTED",winPoints:3,drawPoints:1,lossPoints:0,tieBreakOrder:["POINTS","GOAL_DIFFERENCE","GOALS_FOR"]};
const teams=["a","b","c"].map(id=>({id,name:id}));
const fixture=(home:string,away:string,hs:number,as:number,extra:Partial<OutcomeFixture>={}):OutcomeFixture=>({stage:"LEAGUE",roundNumber:1,status:"COMPLETED",homeTeamId:home,awayTeamId:away,homeScore:hs,awayScore:as,winnerTeamId:hs>as?home:as>hs?away:null,...extra});
const games=[fixture("a","b",2,1),fixture("a","c",3,0),fixture("b","c",2,0)];
describe("Phase 98 verified competition outcomes",()=>{
 it("uses the full official standings for champion, runner-up and third",()=>{
  expect(teamCompetitionOutcome(league,"a",teams,games)).toMatchObject({finish:"CHAMPION",position:1,champion:true});
  expect(teamCompetitionOutcome(league,"b",teams,games)).toMatchObject({finish:"RUNNER_UP",position:2});
  expect(teamCompetitionOutcome(league,"c",teams,games)).toMatchObject({finish:"THIRD",position:3});
 });
 it("does not award unfinished, rejected or withdrawn records",()=>{
  expect(teamCompetitionOutcome({...league,status:"IN_PROGRESS"},"a",teams,games).finish).toBe("ONGOING");
  expect(teamCompetitionOutcome({...league,registrationStatus:"REJECTED"},"a",teams,games).champion).toBe(false);
  expect(teamCompetitionOutcome({...league,registrationStatus:"WITHDRAWN"},"a",teams,games).champion).toBe(false);
  expect(teamCompetitionOutcome(league,"a",teams,[...games,fixture("a","b",0,0,{status:"SCHEDULED"})]).finish).toBe("UNVERIFIED");
 });
 it("keeps completed archived titles",()=>{
  expect(teamCompetitionOutcome({...league,status:"ARCHIVED"},"a",teams,games).champion).toBe(true);
  expect(teamCompetitionOutcome({...league,status:"ARCHIVED",completedAt:null},"a",teams,games).champion).toBe(false);
 });
 it("uses official knockout winner, including tied score with a resolved winner",()=>{
  const c={...league,format:"GROUP_KNOCKOUT"};
  const matches=[fixture("a","c",2,0,{stage:"KNOCKOUT",roundNumber:1}),fixture("a","b",2,2,{stage:"KNOCKOUT",roundNumber:2,winnerTeamId:"b"})];
  expect(teamCompetitionOutcome(c,"b",teams,matches)).toMatchObject({finish:"CHAMPION",position:1});
  expect(teamCompetitionOutcome(c,"a",teams,matches)).toMatchObject({finish:"RUNNER_UP",position:2});
  expect(teamCompetitionOutcome(c,"c",teams,matches)).toMatchObject({finish:"ELIMINATED",roundsFromFinal:1,position:null});
  expect(teamCompetitionOutcome(c,"a",teams,[...matches,fixture("b","c",1,0,{stage:"KNOCKOUT",roundNumber:2})]).finish).toBe("UNVERIFIED");
 });
});
