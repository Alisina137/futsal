import {test} from "node:test";
import assert from "node:assert/strict";
import {knockoutBracketLayout} from "../../apps/mobile/src/lib/competition-detail-standings.ts";
import {competitionPerformanceSummary} from "../../apps/mobile/src/lib/competition-detail-statistics.ts";
const fixture=(id,round,slot,extra={})=>({id,stage:"KNOCKOUT",roundNumber:round,slotNumber:slot,status:"SCHEDULED",nextMatchId:null,nextMatchSide:null,homeTeamId:null,awayTeamId:null,homeScore:null,awayScore:null,winnerTeamId:null,...extra});
test("bracket uses official fixture links, never predicts advancement, and keeps cards apart",()=>{
 const final=fixture("f",1,1,{homeTeamId:"A"});
 const a=fixture("a",2,1,{nextMatchId:"f",nextMatchSide:"HOME",status:"COMPLETED",homeTeamId:"A",awayTeamId:"B",homeScore:2,awayScore:0,winnerTeamId:"A"});
 const b=fixture("b",2,2,{nextMatchId:"f",nextMatchSide:"AWAY"});
 const c=fixture("c",2,3,{nextMatchId:"missing",nextMatchSide:"AWAY"});
 const g=knockoutBracketLayout([final,a,b,c]);assert.equal(g.links.length,2);assert.deepEqual(g.links.map(e=>[e.source,e.confirmed]),[["a",true],["b",false]]);
 assert.ok(g.nodes.get("b").y>=g.nodes.get("a").y+g.cardHeight);assert.ok(g.nodes.get("f").y>g.nodes.get("a").y);
 assert.ok(g.nodes.get("f").x>g.nodes.get("a").x);
 assert.equal(knockoutBracketLayout([]).links.length,0);
});
test("performance summary counts only accepted scored final fixtures once",()=>{
 const teams=["A","B"].map(teamId=>({teamId,status:"ACCEPTED"}));
 const result=fixture("a",2,1,{status:"COMPLETED",homeTeamId:"A",awayTeamId:"B",homeScore:3,awayScore:1});
 const live={...result,id:"live",status:"IN_PROGRESS"},removed={...result,id:"removed",awayTeamId:"C"};
 assert.deepEqual(competitionPerformanceSummary({teams,matches:[result,live,removed]}),{played:1,goals:4,goalsPerGame:4});
 assert.deepEqual(competitionPerformanceSummary({teams,matches:[]}),{played:0,goals:0,goalsPerGame:null});
});
