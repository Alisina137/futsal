import {kabulDay} from "./team-manager-schedule.ts";
import {scopedTeamAnalytics,rankedPlayerMetrics,type AnalyticsFixture,type AnalyticsDetails,type AnalyticsFilters} from "./team-manager-analytics.ts";
export type PeriodMode="MONTH"|"WEEK"|"MATCH";
export type HistoryEntry={id:string;name:string;status:string;registrationStatus:string;format:string;champion:boolean;finish?:string;position?:number|null;startsAt?:string|null;endsAt?:string|null;completedAt?:string|null};
export function datedResults(matches:AnalyticsFixture[],teamId:string){
 return matches.filter(m=>m.startsAt&&Number.isFinite(Date.parse(m.startsAt))&&["COMPLETED","CORRECTED"].includes(m.status)&&Number.isInteger(m.homeScore)&&Number.isInteger(m.awayScore)&&m.homeScore>=0&&m.awayScore>=0&&(m.homeTeamId===teamId||m.awayTeamId===teamId)).sort((a,b)=>Date.parse(a.startsAt!)-Date.parse(b.startsAt!)||a.id.localeCompare(b.id)).map(m=>{
  const home=m.homeTeamId===teamId,gf=home?m.homeScore:m.awayScore,ga=home?m.awayScore:m.homeScore;
  return {...m,gf,ga,result:gf>ga?"WIN" as const:gf===ga?"DRAW" as const:"LOSS" as const};
 });
}
function weekKey(iso:string){const day=kabulDay(iso);const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}
export function trendBuckets(matches:AnalyticsFixture[],teamId:string,mode:PeriodMode){
 const groups=new Map<string,{key:string;label:string;played:number;wins:number;draws:number;losses:number;scored:number;conceded:number;cleanSheets:number;winRate:number}>();
 for(const m of datedResults(matches,teamId)){
  const day=kabulDay(m.startsAt!),key=mode==="MATCH"?m.id:mode==="WEEK"?weekKey(m.startsAt!):day.slice(0,7);
  const row=groups.get(key)??{key,label:mode==="MATCH"?day: key,played:0,wins:0,draws:0,losses:0,scored:0,conceded:0,cleanSheets:0,winRate:0};
  row.played++;row.wins+=Number(m.result==="WIN");row.draws+=Number(m.result==="DRAW");row.losses+=Number(m.result==="LOSS");row.scored+=m.gf;row.conceded+=m.ga;row.cleanSheets+=Number(m.ga===0);row.winRate=Math.round(row.wins*100/row.played);groups.set(key,row);
 }
 return [...groups.values()];
}
export function streaks(matches:AnalyticsFixture[],teamId:string){
 const rows=datedResults(matches,teamId);
 let winning=0,unbeaten=0,longestWinning=0,longestUnbeaten=0;
 for(const m of rows){winning=m.result==="WIN"?winning+1:0;unbeaten=m.result==="LOSS"?0:unbeaten+1;longestWinning=Math.max(winning,longestWinning);longestUnbeaten=Math.max(unbeaten,longestUnbeaten);}
 return {winning,unbeaten,longestWinning,longestUnbeaten,dated:rows.length};
}
export function previousAnalytics(details:AnalyticsDetails,teamId:string,filters:AnalyticsFilters,now=Date.now()){
 if(filters.range==="ALL"||filters.season!=="ALL")return null;
 const days=Number(filters.range.slice(1)),duration=days*86400000;
 const previous={...details,matches:details.matches.filter(m=>m.startsAt&&Date.parse(m.startsAt)>=now-2*duration&&Date.parse(m.startsAt)<now-duration)};
 return scopedTeamAnalytics(previous,teamId,filters,now-duration).stats;
}
export function historyYear(c:HistoryEntry){const d=c.completedAt??c.endsAt??c.startsAt;return d&&Number.isFinite(Date.parse(d))?kabulDay(d).slice(0,4):null;}
export function teamRecords(details:AnalyticsDetails,teamId:string,history:HistoryEntry[]){
 const scoped=scopedTeamAnalytics(details,teamId,{competitionId:"ALL",season:"ALL",range:"ALL"});
 const results=datedResults(scoped.matches,teamId);
 const biggest=[...scoped.matches].map(m=>({m,gf:m.homeTeamId===teamId?m.homeScore:m.awayScore,ga:m.homeTeamId===teamId?m.awayScore:m.homeScore})).filter(m=>m.gf>m.ga).sort((a,b)=>(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf||a.m.id.localeCompare(b.m.id))[0];
 const years=new Map<string,number>();
 for(const c of history)if(c.registrationStatus==="ACCEPTED"&&c.finish==="CHAMPION"){const y=historyYear(c);if(y)years.set(y,(years.get(y)??0)+1);}
 const seasons=[...years.entries()].sort((a,b)=>b[1]-a[1]||b[0].localeCompare(a[0]));
 const leaders=(metric:"GOALS"|"APPEARANCES")=>rankedPlayerMetrics(scoped.players,metric).filter(r=>r.rank===1&&r.value!=null&&r.value>0);
 return {biggest,streaks:streaks(scoped.matches,teamId),scorer:leaders("GOALS"),appearances:leaders("APPEARANCES"),seasons:seasons.filter(s=>s[1]===seasons[0]?.[1]),played:scoped.stats.played,dated:results.length};
}
