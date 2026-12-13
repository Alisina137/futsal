import type {PublicPlayerCareerRecord} from "@leaguekick/contracts";
export type PublicCareerFilter={team:string;competition:string;year:string;result:string};
export const publicCareerDefaultFilter:PublicCareerFilter={team:"ALL",competition:"ALL",year:"ALL",result:"ALL"};
export function publicCareerRows(rows:readonly PublicPlayerCareerRecord[],filter:PublicCareerFilter,yearOf:(date:string)=>string){
 const seen=new Set<string>();return [...rows].sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt)||a.matchId.localeCompare(b.matchId)).filter(row=>{
  if(seen.has(row.matchId))return false;seen.add(row.matchId);
  return (filter.team==="ALL"||row.teamId===filter.team)&&(filter.competition==="ALL"||row.competitionId===filter.competition)&&(filter.year==="ALL"||yearOf(row.recordedAt)===filter.year)&&(filter.result==="ALL"||row.result===filter.result);
 });
}
export function publicCareerTotals(rows:readonly PublicPlayerCareerRecord[]){
 const r={matches:0,goals:0,assists:0,yellowCards:0,redCards:0,cleanSheets:0,playerOfMatch:0,wins:0,draws:0,losses:0,unknown:0};
 const seen=new Set<string>();for(const row of rows){if(seen.has(row.matchId))continue;seen.add(row.matchId);r.matches++;r.goals+=row.goals;r.assists+=row.assists;r.yellowCards+=row.yellowCards;r.redCards+=row.redCards;r.cleanSheets+=Number(row.cleanSheet);r.playerOfMatch+=Number(row.playerOfMatch);if(row.result==="WIN")r.wins++;else if(row.result==="DRAW")r.draws++;else if(row.result==="LOSS")r.losses++;else r.unknown++;}
 const decided=r.wins+r.draws+r.losses;return {...r,contributions:r.goals+r.assists,goalsPerMatch:r.matches?r.goals/r.matches:null,assistsPerMatch:r.matches?r.assists/r.matches:null,contributionsPerMatch:r.matches?(r.goals+r.assists)/r.matches:null,winRate:decided?r.wins/decided*100:null};
}
export function publicCareerChoices(rows:readonly PublicPlayerCareerRecord[]){
 return {teams:[...new Map(rows.map(r=>[r.teamId,{id:r.teamId,name:r.teamName}])).values()].sort((a,b)=>a.name.localeCompare(b.name)),competitions:[...new Map(rows.map(r=>[r.competitionId,{id:r.competitionId,name:r.competitionName}])).values()].sort((a,b)=>a.name.localeCompare(b.name))};
}
