/** Program views use Kabul civil dates. No attendance or schedule writes are inferred here. */
const OFFSET=270*60_000,DAY=86_400_000;
export type ProgramSection="CALENDAR"|"ACTIVITIES"|"AVAILABILITY";
export type ProgramActivityFilter="UPCOMING"|"HISTORY";
export type AttendanceStatus="AVAILABLE"|"UNAVAILABLE"|"UNSURE"|"NONE";
export const attendanceStatuses=["AVAILABLE","UNAVAILABLE","UNSURE","NONE"] as const;
export function validProgramDay(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function programDay(value:string|number){
  const ms=typeof value==="number"?value:Date.parse(value);
  return Number.isFinite(ms)?new Date(ms+OFFSET).toISOString().slice(0,10):"";
}
/** Prefill a future selected civil date, without silently moving a past day to today. */
export function programDraftForDay(day:string,now=Date.now()){
  if(!validProgramDay(day)||day<programDay(now))return null;
  const midnight=Date.parse(day+"T00:00:00Z")-OFFSET,limit=midnight+DAY;
  const start=day===programDay(now)?Math.ceil((now+15*60_000+OFFSET)/(30*60_000))*30*60_000-OFFSET:midnight+9*3600_000;
  if(start<=now||start>=limit)return null;
  return {startsAt:new Date(start).toISOString(),endsAt:new Date(start+60*60_000).toISOString()};
}
export function programActivityStatus(item:{startsAt:string;endsAt:string},now=Date.now()):"UPCOMING"|"IN_PROGRESS"|"HISTORY"{
  if(Date.parse(item.endsAt)<=now)return "HISTORY";
  return Date.parse(item.startsAt)<=now?"IN_PROGRESS":"UPCOMING";
}
export function programCanModify(item:{startsAt:string},canWrite:boolean,now=Date.now()){
  return canWrite&&Number.isFinite(Date.parse(item.startsAt))&&Date.parse(item.startsAt)>now;
}
export function programActivityTimesValid(item:{startsAt:string;endsAt:string},now=Date.now()){
  const start=Date.parse(item.startsAt),end=Date.parse(item.endsAt);
  return Number.isFinite(start)&&Number.isFinite(end)&&start>now&&end>start;
}
export function validProgramActivity(item:{kind:string;title:string;location:string|null;notes:string|null;startsAt:string;endsAt:string},now=Date.now()){
  return ["TRAINING","MEETING","FRIENDLY","OTHER"].includes(item.kind)&&item.title.trim().length>=2&&item.title.trim().length<=120&&(item.location??"").trim().length<=200&&(item.notes??"").trim().length<=1000&&programActivityTimesValid(item,now);
}
export function programActivities<T extends {id:string;kind:string;startsAt:string;endsAt:string}>(items:readonly T[],filter:ProgramActivityFilter,kind:string,now=Date.now()){
  return items.filter(a=>(kind==="ALL"||a.kind===kind)&&(filter==="HISTORY"?programActivityStatus(a,now)==="HISTORY":programActivityStatus(a,now)!=="HISTORY")).sort((a,b)=>(filter==="HISTORY"?b.startsAt.localeCompare(a.startsAt):a.startsAt.localeCompare(b.startsAt))||a.id.localeCompare(b.id));
}
/** Select an explicit current activity or the first upcoming (otherwise latest history). */
export function programAvailabilitySelection<T extends {id:string;startsAt:string;endsAt:string}>(items:readonly T[],selected:string|null,now=Date.now()){
  const found=items.find(a=>a.id===selected);if(found)return found;
  return [...items].filter(a=>Date.parse(a.endsAt)>now).sort((a,b)=>a.startsAt.localeCompare(b.startsAt))[0]??[...items].sort((a,b)=>b.startsAt.localeCompare(a.startsAt))[0]??null;
}
export function activityAttendanceRows<T extends {userId:string;publicDisplayName:string;shirtNumber:number|null;position:string}>(members:readonly T[],activeIds:readonly string[]|undefined,responses:readonly {userId:string;availability:string}[]){
  if(!Array.isArray(activeIds))return null;
  const ids=new Set(activeIds),byId=new Map(members.filter(m=>ids.has(m.userId)).map(m=>[m.userId,m]));
  if(byId.size!==ids.size)return null; // Do not present incomplete roster data as a complete attendance report.
  const status=new Map<string,AttendanceStatus>();
  for(const row of responses)if(ids.has(row.userId)&&["AVAILABLE","UNAVAILABLE","UNSURE"].includes(row.availability))status.set(row.userId,row.availability as AttendanceStatus);
  return [...byId.values()].map(member=>({...member,availability:status.get(member.userId)??"NONE" as AttendanceStatus})).sort((a,b)=>(a.shirtNumber??100)-(b.shirtNumber??100)||a.publicDisplayName.localeCompare(b.publicDisplayName)||a.userId.localeCompare(b.userId));
}
export function programDayIndicators(day:string,activities:readonly {startsAt:string;endsAt:string}[],matches:readonly {startsAt:string|null;endsAt:string|null;status:string}[]){
  if(!validProgramDay(day))return {activity:false,match:false};
  const start=Date.parse(day+"T00:00:00Z")-OFFSET,end=start+DAY;
  const overlaps=(a:string,b:string|null)=>{const first=Date.parse(a),last=b?Date.parse(b):NaN;return Number.isFinite(first)&&(Number.isFinite(last)&&last>first?first<end&&last>start:first>=start&&first<end);};
  return {activity:activities.some(a=>overlaps(a.startsAt,a.endsAt)),match:matches.some(m=>m.status!=="CANCELLED"&&!!m.startsAt&&overlaps(m.startsAt,m.endsAt))};
}
