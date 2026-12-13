import assert from "node:assert/strict";
import {analyticsSeasons,rankTeamPlayers,scopedTeamAnalytics,rankedPlayerMetrics,playerMetricValue,teamSideSummary,playerBreakdown}
  from "../apps/mobile/src/lib/team-manager-analytics.ts";
const home="11111111-1111-4111-8111-111111111111";
const away="22222222-2222-4222-8222-222222222222";
const fixture=(id,competitionId,startsAt,homeScore,awayScore,status="COMPLETED")=>({
  id,competitionId,startsAt,status,homeTeamId:home,awayTeamId:away,homeScore,awayScore,
});
const row=(matchId,competitionId,userId,goals,assists,extras={})=>({
  matchId,competitionId,startsAt:"2026-10-12T20:30:00Z",
  userId,displayName:userId,appeared:true,goals,assists,
  yellowCards:0,redCards:0,cleanSheet:false,playerOfMatch:false,...extras,
});
const details={matches:[
  fixture("w","compA","2026-10-12T20:30:00Z",3,1),
  fixture("d","compA","2026-10-04T10:00:00Z",1,1,"CORRECTED"),
  fixture("l","compB","2025-04-04T10:00:00Z",0,2),
  fixture("pending","compA","2026-10-15T10:00:00Z",8,0,"IN_PROGRESS"),
  fixture("undated","compA",null,2,0),
],players:[
  row("w","compA","alex",2,0,{playerOfMatch:true}),
  row("d","compA","alex",0,1),
  row("l","compB","ben",0,1,{yellowCards:1}),
  row("pending","compA","cheater",50,50),
  row("absent","compA","orphan",10,10),
]};
const all={competitionId:"ALL",season:"ALL",range:"ALL"};
const total=scopedTeamAnalytics(details,home,all,new Date("2026-10-16T12:00:00Z").getTime());
assert.deepEqual(total.stats,{played:4,wins:2,draws:1,losses:1,goalsFor:6,
  goalsAgainst:4,goalDifference:2,winRate:50});
assert.equal(total.players.find(p=>p.userId==="alex")?.goals,2);
assert.equal(total.players.some(p=>p.userId==="cheater"),false);
assert.equal(total.players.some(p=>p.userId==="orphan"),false);
assert.deepEqual(total.trend.map(m=>m.id),["w","d","l"],"Undated fixture does not invent a recent date");
assert.deepEqual(total.monthly,[{month:"2025-04",goalsFor:0,goalsAgainst:2},{month:"2026-10",goalsFor:4,goalsAgainst:2}]);
const longHistory={matches:Array.from({length:12},(_,i)=>fixture("m"+i,"compA",`2026-10-${String(i+1).padStart(2,"0")}T10:00:00Z`,2,1)),players:[]};
const complete=scopedTeamAnalytics(longHistory,home,all);
assert.equal(complete.trend.length,10);
assert.deepEqual(complete.monthly,[{month:"2026-10",goalsFor:24,goalsAgainst:12}],"Monthly totals must include all verified dated matches.");
assert.deepEqual(analyticsSeasons(details.matches),["2026","2025"]);
const competition=scopedTeamAnalytics(details,home,{...all,competitionId:"compA"});
assert.deepEqual(competition.stats,{played:3,wins:2,draws:1,losses:0,
  goalsFor:6,goalsAgainst:2,goalDifference:4,winRate:67});
assert.equal(competition.players.some(p=>p.userId==="ben"),false);
const season=scopedTeamAnalytics(details,home,{...all,season:"2025"});
assert.equal(season.stats.played,1);
assert.equal(season.stats.losses,1);
const now=new Date("2026-10-16T12:00:00Z").getTime();
const recent=scopedTeamAnalytics(details,home,{...all,range:"D30"},now);
assert.equal(recent.stats.played,2,"Undated, old and live games cannot enter date-scoped metrics");
const narrow=scopedTeamAnalytics(details,home,{...all,season:"2025",range:"D30"},now);
assert.equal(narrow.stats.played,0);
assert.deepEqual(narrow.players,[]);
const players=[{userId:"a",displayName:"Alex",matches:3,goals:2,assists:0,
  yellowCards:0,redCards:0,cleanSheets:0,playerOfMatch:0},
 {userId:"b",displayName:"Ben",matches:1,goals:0,assists:9,
  yellowCards:0,redCards:0,cleanSheets:0,playerOfMatch:0}];
assert.equal(rankTeamPlayers(players,"GOALS")[0].userId,"a");
assert.equal(rankTeamPlayers(players,"ASSISTS")[0].userId,"b");
assert.equal(rankTeamPlayers(players,"APPEARANCES")[0].userId,"a");
console.log("Team Manager Phase 7 analytics passed: verified-only, corrected results, team and competition/year/date scoping, Kabul years, dated form and metric rankings.");

const ranking=rankedPlayerMetrics([...players,{...players[0],userId:"c",displayName:"Charlie"}],"GOALS");
assert.deepEqual(ranking.map(p=>p.rank),[1,1,3]);
assert.equal(ranking.filter(x=>x.player.userId==="b")[0].rank,3);
assert.equal(playerMetricValue(players[1],"CONTRIBUTIONS"),9);
assert.equal(playerMetricValue({...players[0],matches:0},"GOALS_RATE"),null);
assert.equal(playerMetricValue(players[0],"GOALS_RATE"),2/3);
assert.deepEqual(teamSideSummary(total.matches,home,"HOME"),{played:4,wins:2,draws:1,losses:1,scored:6,conceded:4});
assert.equal(teamSideSummary(total.matches,home,"AWAY").played,0);
const alex=playerBreakdown(total.playerRows,"alex");
assert.deepEqual(alex.competitions,[{id:"compA",matches:2,goals:2,assists:1}]);
assert.equal(alex.matches.length,2);
assert.equal(playerBreakdown(competition.playerRows,"ben").matches.length,0);
console.log("Phase 98 AB: stable tied ranking, scoped player breakdown, rates, contributions and side splits passed.");

import {trendBuckets,streaks,teamRecords,previousAnalytics,historyYear} from "../apps/mobile/src/lib/team-manager-history.ts";
assert.equal(trendBuckets(details.matches,home,"MONTH").reduce((s,b)=>s+b.played,0),3);
assert.equal(trendBuckets(details.matches,home,"MATCH").length,3);
assert.equal(trendBuckets(details.matches,home,"WEEK").reduce((s,b)=>s+b.scored,0),4);
assert.deepEqual(streaks(details.matches,home),{winning:1,unbeaten:2,longestWinning:1,longestUnbeaten:2,dated:3});
const record=teamRecords(details,home,[{id:"compA",name:"A",status:"COMPLETED",registrationStatus:"ACCEPTED",format:"LEAGUE",finish:"CHAMPION",champion:true,completedAt:"2026-10-12T20:30:00Z"},{id:"compB",name:"B",status:"COMPLETED",registrationStatus:"REJECTED",format:"LEAGUE",finish:"CHAMPION",champion:true,completedAt:"2025-10-12T20:30:00Z"}]);
assert.equal(record.biggest.gf,3);assert.equal(record.played,4);assert.deepEqual(record.seasons,[["2026",1]]);
assert.equal(previousAnalytics(details,home,all,now),null);
const boundary={matches:[fixture("old","compA","2026-09-16T12:00:00Z",1,0),fixture("previous","compA","2026-09-01T12:00:00Z",2,1)],players:[]};
assert.equal(previousAnalytics(boundary,home,{...all,range:"D30"},now).played,1);
console.log("Phase 98 CD: trend periods, dated streaks, non-overlapping comparison and verified team records passed.");
