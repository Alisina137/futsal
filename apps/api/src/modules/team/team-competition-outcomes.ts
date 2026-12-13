import type {CompetitionTieBreak} from "@leaguekick/contracts";
import {calculateStandings,type EngineTeam} from "../competition/competition.engine.js";
export type OutcomeFixture={stage:string;roundNumber:number;status:string;homeTeamId:string|null;awayTeamId:string|null;homeScore:number|null;awayScore:number|null;winnerTeamId:string|null};
export function teamCompetitionOutcome(c:{format:string;status:string;completedAt:Date|null;registrationStatus:string;winPoints:number;drawPoints:number;lossPoints:number;tieBreakOrder:string[]},teamId:string,teams:EngineTeam[],fixtures:OutcomeFixture[]){
 const empty={champion:false,finish:"UNVERIFIED",position:null as number|null,eliminatedRound:null as number|null,finalRound:null as number|null,standings:[] as ReturnType<typeof calculateStandings>};
 if(c.registrationStatus!=="ACCEPTED")return empty;
 if(c.status==="CANCELLED")return {...empty,finish:"CANCELLED"};
 if(c.status!=="COMPLETED"&&!(c.status==="ARCHIVED"&&c.completedAt))return {...empty,finish:"ONGOING"};
 const final=(m:OutcomeFixture)=>["COMPLETED","CORRECTED"].includes(m.status)&&m.homeTeamId!==null&&m.awayTeamId!==null&&m.homeTeamId!==m.awayTeamId&&m.homeScore!==null&&m.awayScore!==null&&Number.isInteger(m.homeScore)&&Number.isInteger(m.awayScore)&&m.homeScore>=0&&m.awayScore>=0;
 if(c.format==="LEAGUE"){
  const league=fixtures.filter(m=>m.stage==="LEAGUE");
  if(!league.length||league.some(m=>!final(m))||teams.length<2)return empty;
  const accepted=new Set(teams.map(t=>t.id));
  if(league.some(m=>!accepted.has(m.homeTeamId!)||!accepted.has(m.awayTeamId!)))return empty;
  const standings=calculateStandings(teams,league.map(m=>({homeTeamId:m.homeTeamId!,awayTeamId:m.awayTeamId!,homeScore:m.homeScore!,awayScore:m.awayScore!})),{win:c.winPoints,draw:c.drawPoints,loss:c.lossPoints},c.tieBreakOrder as CompetitionTieBreak[]);
  if(standings.some(s=>s.played===0))return empty;
  const row=standings.find(s=>s.teamId===teamId);
  if(!row?.played)return empty;
  const position=row.position;
  return {...empty,standings,position,champion:position===1,finish:position===1?"CHAMPION":position===2?"RUNNER_UP":position===3?"THIRD":"FINISHED"};
 }
 const bracket=fixtures.filter(m=>m.stage==="KNOCKOUT");
 if(!bracket.length)return empty;
 const last=Math.max(...bracket.map(m=>m.roundNumber));
 const finals=bracket.filter(m=>m.roundNumber===last);
 if(finals.length!==1)return empty;
 const f=finals[0]!;
 if(!final(f)||!f.winnerTeamId||![f.homeTeamId,f.awayTeamId].includes(f.winnerTeamId))return empty;
 if(f.winnerTeamId===teamId)return {...empty,champion:true,finish:"CHAMPION",position:1,finalRound:last};
 if([f.homeTeamId,f.awayTeamId].includes(teamId))return {...empty,finish:"RUNNER_UP",position:2,finalRound:last};
 const own=bracket.filter(m=>final(m)&&[m.homeTeamId,m.awayTeamId].includes(teamId)).sort((a,b)=>b.roundNumber-a.roundNumber);
 const lastOwn=own[0];
 if(lastOwn&&lastOwn.winnerTeamId&&lastOwn.winnerTeamId!==teamId&&[lastOwn.homeTeamId,lastOwn.awayTeamId].includes(lastOwn.winnerTeamId))
  return {...empty,finish:"ELIMINATED",finalRound:last,eliminatedRound:lastOwn.roundNumber,roundsFromFinal:last-lastOwn.roundNumber};
 if(c.format==="GROUP_KNOCKOUT"&&fixtures.some(m=>m.stage==="GROUP"&&final(m)&&[m.homeTeamId,m.awayTeamId].includes(teamId)))return {...empty,finish:"GROUP_EXIT",finalRound:last};
 return empty;
}
