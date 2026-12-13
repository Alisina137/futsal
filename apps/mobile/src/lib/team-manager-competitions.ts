export const COMPETITION_ROSTER_LIMIT=40;
type CompetitionState={status:string;registrationStatus:string;registrationClosesAt:string|null;startsAt:string|null;rosterLocked:boolean};
export function rosterDeadline(c:Pick<CompetitionState,"registrationClosesAt"|"startsAt">):string|null{
 return [c.registrationClosesAt,c.startsAt].filter((v):v is string=>!!v&&Number.isFinite(Date.parse(v))).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]??null;
}
export function managerRosterEditable(c:CompetitionState,canWrite:boolean,now=Date.now()){
 const deadline=rosterDeadline(c);
 return canWrite&&!c.rosterLocked&&c.registrationStatus==="ACCEPTED"&&!["IN_PROGRESS","COMPLETED","ARCHIVED","CANCELLED"].includes(c.status)&&(!deadline||Date.parse(deadline)>now);
}
export function competitionRosterEligibility(members:readonly {userId:string}[],activeIds:readonly string[]|undefined){
 const active=new Set(activeIds??[]);return new Set(members.filter(p=>active.has(p.userId)).map(p=>p.userId));
}
export function addEligibleRoster(ids:readonly string[],eligible:readonly string[],limit=COMPETITION_ROSTER_LIMIT){
 const result=[...new Set(ids)];
 for(const id of eligible){if(result.length>=limit)break;if(!result.includes(id))result.push(id);}
 return result;
}
export function validCompetitionRoster(ids:readonly string[],eligible:ReadonlySet<string>){
 return ids.length<=COMPETITION_ROSTER_LIMIT&&new Set(ids).size===ids.length&&ids.every(id=>eligible.has(id));
}
export function registrationAvailability(c:{published:boolean;status:string;registrationClosesAt:string|null;startsAt:string|null;acceptedTeams:number;maxTeams:number},now=Date.now()){
 const deadline=rosterDeadline(c);
 return c.published&&c.status==="REGISTRATION_OPEN"&&(!deadline||Date.parse(deadline)>now)&&c.acceptedTeams<c.maxTeams;
}
export function sortManagerCompetitions<T extends {id:string;startsAt:string|null;registrationStatus:string;rosterLocked:boolean;rosterUserIds:readonly string[]}>(items:readonly T[]){
 const incomplete=(c:T)=>c.registrationStatus==="ACCEPTED"&&!c.rosterLocked&&c.rosterUserIds.length===0;
 return [...items].sort((a,b)=>Number(incomplete(b))-Number(incomplete(a))||(a.startsAt??"9999").localeCompare(b.startsAt??"9999")||a.id.localeCompare(b.id));
}
export function rosterSelectionChanged(before:readonly string[],after:readonly string[]){return before.length!==after.length||new Set(before).size!==new Set(after).size||after.some(id=>!before.includes(id));}
