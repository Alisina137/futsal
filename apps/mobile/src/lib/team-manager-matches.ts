/** Fixture-specific lineup and challenge policies. The backend remains authoritative. */
export type LineupFixture={status:string;startsAt:string|null;lineupLocked?:boolean|undefined;lineupReady?:boolean|undefined;lineup?:{starters:readonly string[];substitutes:readonly string[];captainUserId:string|null}|null;competitionId:string};
export function lineupCanEdit(fixture:LineupFixture,registration:{registrationStatus:string;status:string;rosterUserIds:readonly string[]}|undefined,canWrite:boolean,activeIds:readonly string[]|undefined,now=Date.now()){
 return !!registration&&canWrite&&Array.isArray(activeIds)&&fixture.lineupLocked===false&&fixture.status==="SCHEDULED"&&!!fixture.startsAt&&Date.parse(fixture.startsAt)>now&&registration.registrationStatus==="ACCEPTED"&&!["COMPLETED","ARCHIVED","CANCELLED"].includes(registration.status)&&registration.rosterUserIds.some(id=>activeIds.includes(id));
}
export function tacticalLineupValid(starters:readonly string[],substitutes:readonly string[],captain:string|null,eligible:ReadonlySet<string>){
 const ids=[...starters,...substitutes];return starters.length<=5&&substitutes.length<=25&&new Set(ids).size===ids.length&&ids.every(id=>eligible.has(id))&&(!captain||ids.includes(captain));
}
export function lineupDirectoryState(fixture:LineupFixture,now=Date.now()):"LOCKED"|"READY"|"DRAFT"|"MISSING"{
 if(fixture.lineupLocked!==false||fixture.status!=="SCHEDULED"||!fixture.startsAt||Date.parse(fixture.startsAt)<=now)return "LOCKED";
 return fixture.lineupReady===true?"READY":fixture.lineup?"DRAFT":"MISSING";
}
export function tacticalStarterSwap(starters:readonly string[],index:number,id:string,eligible:ReadonlySet<string>){
 if(!Number.isInteger(index)||index<0||index>=starters.length||!eligible.has(id))return null;
 const other=starters.indexOf(id);if(other<0||other===index)return null;
 const current=starters[index];if(!current||!eligible.has(current))return null;
 const next=[...starters];next[index]=id;next[other]=current;return next;
}
export function challengeDirection(c:{fromTeamId:string;toTeamId:string},teamId:string){return c.toTeamId===teamId&&c.fromTeamId!==teamId?"INCOMING":c.fromTeamId===teamId&&c.toTeamId!==teamId?"OUTGOING":null;}
export function challengeDraftValid(input:{teamId:string;opponent:{id:string;status:string}|null;proposedAt:string;venue:string;message:string},now=Date.now()){
 const time=Date.parse(input.proposedAt);return !!input.opponent&&input.opponent.id!==input.teamId&&input.opponent.status==="ACTIVE"&&Number.isFinite(time)&&time>=now+30*60_000&&input.venue.trim().length<=160&&input.message.trim().length<=500;
}
export function challengePendingWith(challenges:readonly {fromTeamId:string;toTeamId:string;status:string;proposedAt:string}[],teamId:string,opponentId:string,now=Date.now()){
 return challenges.some(c=>c.status==="PENDING"&&Date.parse(c.proposedAt)>now&&((c.fromTeamId===teamId&&c.toTeamId===opponentId)||(c.toTeamId===teamId&&c.fromTeamId===opponentId)));
}
