import type {CompetitionMatchDto} from "@leaguekick/contracts";
type Fixture=Pick<CompetitionMatchDto,"id"|"startsAt"|"stage"|"roundNumber"|"slotNumber"|"status">;
const kickoff=(m:Fixture)=>{const n=m.startsAt?Date.parse(m.startsAt):NaN;return Number.isFinite(n)?n:Infinity;};
/** Never use status as a sorting criterion. Unknown kickoff is last. */
export function chronologicalCompetitionMatches<T extends Fixture>(matches:readonly T[]):T[]{
 return [...matches].sort((a,b)=>(kickoff(a)-kickoff(b)||0)||a.stage.localeCompare(b.stage)||a.roundNumber-b.roundNumber||a.slotNumber-b.slotNumber||a.id.localeCompare(b.id));
}
/** Contiguous round sections preserve global chronology even across rescheduled rounds. */
export function chronologicalCompetitionSections<T extends Fixture>(matches:readonly T[]){
 const sections:{key:string;stage:T["stage"];roundNumber:number;matches:T[]}[]=[];
 for(const match of chronologicalCompetitionMatches(matches)){
  const previous=sections.at(-1);
  if(previous?.stage===match.stage&&previous.roundNumber===match.roundNumber)previous.matches.push(match);
  else sections.push({key:match.stage+":"+match.roundNumber+":"+match.id,stage:match.stage,roundNumber:match.roundNumber,matches:[match]});
 }
 return sections;
}
/** Initial focus only, without moving any fixture in the timeline. */
export function initialCompetitionMatchFocus<T extends Fixture>(matches:readonly T[],now=Date.now()):string|null{
 const sorted=chronologicalCompetitionMatches(matches);
 return sorted.find(m=>m.status==="IN_PROGRESS")?.id??
 sorted.find(m=>m.status==="SCHEDULED"&&Number.isFinite(kickoff(m))&&kickoff(m)>=now)?.id??
 sorted.filter(m=>(m.status==="COMPLETED"||m.status==="CORRECTED")&&Number.isFinite(kickoff(m))).at(-1)?.id??
 sorted.find(m=>m.status==="SCHEDULED"||m.status==="UNSCHEDULED")?.id??sorted[0]?.id??null;
}
