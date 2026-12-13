/** Verified competition analytics. Filter actual finalized match records; never
 * derive individual player metrics from the team's all-time leaderboard. */
import {kabulDay} from "./team-manager-schedule.ts";

export type AnalyticsFixture={
  id:string;competitionId:string;startsAt:string|null;status:string;
  homeTeamId:string|null;awayTeamId:string|null;homeScore:number;awayScore:number;opponentName?:string|null;stage?:string;roundNumber?:number;winnerTeamId?:string|null;
};
export type AnalyticsPlayerRow={
  matchId:string;competitionId:string;startsAt:string|null;userId:string;
  displayName:string;appeared:boolean;goals:number;assists:number;
  position?:string|null;imageUrl?:string|null;shirtNumber?:number|null;squadStatus?:string|null;publicProfile?:boolean;
  yellowCards:number;redCards:number;cleanSheet:boolean;playerOfMatch:boolean;
};
export type AnalyticsDetails={matches:AnalyticsFixture[];players:AnalyticsPlayerRow[]};
export type AnalyticsRange="ALL"|"D30"|"D90"|"D365";
export type AnalyticsFilters={competitionId:string;season:string;range:AnalyticsRange};
export type AnalyticsStats={
  played:number;wins:number;draws:number;losses:number;
  goalsFor:number;goalsAgainst:number;goalDifference:number;winRate:number;
};
export type AnalyticsPlayer={
  userId:string;displayName:string;matches:number;goals:number;assists:number;
  yellowCards:number;redCards:number;cleanSheets:number;playerOfMatch:number;
};
export type AnalyticsTrend={
  id:string;competitionId:string;startsAt:string;
  result:"WIN"|"DRAW"|"LOSS";goalsFor:number;goalsAgainst:number;
};
const ranges:Record<AnalyticsRange,number>={ALL:0,D30:30,D90:90,D365:365};
function isFinal(m:AnalyticsFixture){
  return (m.status==="COMPLETED"||m.status==="CORRECTED")&&
    Number.isInteger(m.homeScore)&&Number.isInteger(m.awayScore)&&
    m.homeScore>=0&&m.awayScore>=0;
}
function inScope(m:AnalyticsFixture,filters:AnalyticsFilters,nowMs:number){
  if(filters.competitionId!=="ALL"&&m.competitionId!==filters.competitionId)return false;
  if(filters.season!=="ALL"&&(!m.startsAt||
    kabulDay(m.startsAt).slice(0,4)!==filters.season))return false;
  const days=ranges[filters.range];
  if(days>0&&(!m.startsAt||!Number.isFinite(Date.parse(m.startsAt))||
    Date.parse(m.startsAt)<nowMs-days*86400000||
    Date.parse(m.startsAt)>nowMs))return false;
  return true;
}
export function analyticsSeasons(records:AnalyticsFixture[]){
  return [...new Set(records.map(row=>row.startsAt&&Number.isFinite(Date.parse(row.startsAt))
    ?kabulDay(row.startsAt).slice(0,4):null).filter((year):year is string=>!!year))]
    .sort((a,b)=>b.localeCompare(a));
}
export function scopedTeamAnalytics(details:AnalyticsDetails,teamId:string,
  filters:AnalyticsFilters,nowMs:number=Date.now()){
  const matches=details.matches.filter(m=>isFinal(m)&&
    (m.homeTeamId===teamId||m.awayTeamId===teamId)&&inScope(m,filters,nowMs));
  const ids=new Set(matches.map(m=>m.id));
  const players=new Map<string,AnalyticsPlayer>();
  for(const row of details.players){
    if(!ids.has(row.matchId))continue;
    const p=players.get(row.userId)??{userId:row.userId,displayName:row.displayName,
      matches:0,goals:0,assists:0,yellowCards:0,redCards:0,cleanSheets:0,playerOfMatch:0};
    p.matches+=row.appeared?1:0;p.goals+=row.goals;p.assists+=row.assists;
    p.yellowCards+=row.yellowCards;p.redCards+=row.redCards;
    p.cleanSheets+=row.cleanSheet?1:0;p.playerOfMatch+=row.playerOfMatch?1:0;
    players.set(row.userId,p);
  }
  let wins=0,draws=0,losses=0,goalsFor=0,goalsAgainst=0;
  const trend:AnalyticsTrend[]=[];
  for(const match of matches){
    const home=match.homeTeamId===teamId;
    const our=home?match.homeScore:match.awayScore;
    const their=home?match.awayScore:match.homeScore;
    goalsFor+=our;goalsAgainst+=their;
    const result=our>their?"WIN":our===their?"DRAW":"LOSS";
    if(result==="WIN")wins++;else if(result==="DRAW")draws++;else losses++;
    if(match.startsAt&&Number.isFinite(Date.parse(match.startsAt)))
      trend.push({id:match.id,competitionId:match.competitionId,
        startsAt:match.startsAt,result,goalsFor:our,goalsAgainst:their});
  }
  trend.sort((a,b)=>b.startsAt.localeCompare(a.startsAt)||b.id.localeCompare(a.id));
  const stats:AnalyticsStats={played:matches.length,wins,draws,losses,goalsFor,goalsAgainst,
    goalDifference:goalsFor-goalsAgainst,winRate:matches.length?Math.round(wins*100/matches.length):0};
  // Monthly chart aggregates every dated, scoped finalized fixture, not the ten-match preview.
  const months=new Map<string,{month:string;goalsFor:number;goalsAgainst:number}>();
  for(const match of trend){
    const month=kabulDay(match.startsAt).slice(0,7);
    const row=months.get(month)??{month,goalsFor:0,goalsAgainst:0};
    row.goalsFor+=match.goalsFor;row.goalsAgainst+=match.goalsAgainst;
    months.set(month,row);
  }
  const monthly=[...months.values()].sort((a,b)=>a.month.localeCompare(b.month));
  return {stats,players:[...players.values()],trend:trend.slice(0,10),monthly,
    matches,playerRows:details.players.filter(row=>ids.has(row.matchId)),
    matchingCompetitionIds:new Set(matches.map(m=>m.competitionId))};
}
export function rankTeamPlayers(players:AnalyticsPlayer[],
  metric:"GOALS"|"ASSISTS"|"APPEARANCES"){
  const key=metric==="GOALS"?"goals":metric==="ASSISTS"?"assists":"matches";
  return [...players].sort((a,b)=>b[key]-a[key]||b.goals-a.goals||
    b.assists-a.assists||b.matches-a.matches||
    a.displayName.localeCompare(b.displayName)||a.userId.localeCompare(b.userId));
}

export type PlayerMetric="GOALS"|"ASSISTS"|"APPEARANCES"|"CONTRIBUTIONS"|"GOALS_RATE"|"ASSISTS_RATE"|"YELLOW"|"RED"|"CLEAN_SHEETS"|"POM";
export function playerMetricValue(p:AnalyticsPlayer,metric:PlayerMetric):number|null{
 switch(metric){
  case "GOALS":return p.goals;case "ASSISTS":return p.assists;case "APPEARANCES":return p.matches;
  case "CONTRIBUTIONS":return p.goals+p.assists;
  case "GOALS_RATE":return p.matches?p.goals/p.matches:null;
  case "ASSISTS_RATE":return p.matches?p.assists/p.matches:null;
  case "YELLOW":return p.yellowCards;case "RED":return p.redCards;
  case "CLEAN_SHEETS":return p.cleanSheets;case "POM":return p.playerOfMatch;
 }
}
export function rankedPlayerMetrics(players:AnalyticsPlayer[],metric:PlayerMetric){
 const sorted=[...players].sort((a,b)=>(playerMetricValue(b,metric)??-Infinity)-(playerMetricValue(a,metric)??-Infinity)||b.goals-a.goals||b.assists-a.assists||b.matches-a.matches||a.displayName.localeCompare(b.displayName)||a.userId.localeCompare(b.userId));
 let previous:number|null|undefined,rank=0;
 return sorted.map((player,index)=>{const value=playerMetricValue(player,metric);if(value!==previous){rank=index+1;previous=value;}return {player,rank:value===null?null:rank,value};});
}
export function teamSideSummary(matches:AnalyticsFixture[],teamId:string,side:"HOME"|"AWAY"){
 const filtered=matches.filter(m=>isFinal(m)&&(side==="HOME"?m.homeTeamId===teamId:m.awayTeamId===teamId));
 let wins=0,draws=0,losses=0,scored=0,conceded=0;
 for(const m of filtered){const home=m.homeTeamId===teamId,a=home?m.homeScore:m.awayScore,b=home?m.awayScore:m.homeScore;scored+=a;conceded+=b;if(a>b)wins++;else if(a===b)draws++;else losses++;}
 return {played:filtered.length,wins,draws,losses,scored,conceded};
}
export function playerBreakdown(rows:AnalyticsPlayerRow[],userId:string){
 const matches=rows.filter(r=>r.userId===userId);
 const competitions=new Map<string,{id:string;matches:number;goals:number;assists:number}>();
 const monthly=new Map<string,{month:string;goals:number;assists:number}>();
 for(const r of matches){
  const c=competitions.get(r.competitionId)??{id:r.competitionId,matches:0,goals:0,assists:0};
  c.matches+=Number(r.appeared);c.goals+=r.goals;c.assists+=r.assists;competitions.set(c.id,c);
  if(r.startsAt&&Number.isFinite(Date.parse(r.startsAt))){const month=kabulDay(r.startsAt).slice(0,7);const m=monthly.get(month)??{month,goals:0,assists:0};m.goals+=r.goals;m.assists+=r.assists;monthly.set(month,m);}
 }
 return {competitions:[...competitions.values()].sort((a,b)=>b.matches-a.matches||a.id.localeCompare(b.id)),monthly:[...monthly.values()].sort((a,b)=>a.month.localeCompare(b.month)),matches:[...matches].sort((a,b)=>(b.startsAt??"").localeCompare(a.startsAt??"")||a.matchId.localeCompare(b.matchId))};
}
