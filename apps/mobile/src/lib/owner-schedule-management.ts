import type {VenueCalendarDay,VenueCalendarEvent,VenueCalendarEventType} from "@leaguekick/contracts";

/** These are venue-local Gregorian calendar keys, not device/UTC dates. */
export function validOwnerScheduleDate(value:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T00:00:00.000Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function validOwnerBlockInterval(date:string,start:string,end:string):boolean{
  return validOwnerScheduleDate(date)
    &&/^([01]\d|2[0-3]):[0-5]\d$/.test(start)
    &&/^([01]\d|2[0-3]):[0-5]\d$/.test(end)
    &&start<end;
}
export function filteredOwnerCalendarDays(
  days:readonly VenueCalendarDay[],type:"ALL"|VenueCalendarEventType,
):VenueCalendarDay[]{
  if(type==="ALL")return [...days];
  // Keep all the authoritative server aggregates unchanged, because filters
  // are only applied in Day/Week, never in Month or financial summary cards.
  return days.map(day=>({...day,events:day.events.filter(event=>event.type===type)}));
}
export function ownerBlockedEvents(days:readonly VenueCalendarDay[]){
  return days.flatMap(day=>day.events
    .filter(event=>event.type==="BLOCKED"&&event.startsAt&&event.endsAt)
    .map(event=>({day:day.date,event})))
    .sort((a,b)=>a.event.startsAt!.localeCompare(b.event.startsAt!));
}
export function ownerBlockOverlaps(
  events:readonly VenueCalendarEvent[],areaId:string,startMs:number,endMs:number,
  excludeBlockId?:string|null,
):boolean{
  // Preflight only; the backend rechecks all writes atomically.
  return events.some(event=>{
    if(event.type!=="ONLINE_BOOKING"&&event.type!=="MANUAL_BOOKING"
      &&event.type!=="COMPETITION"&&event.type!=="BLOCKED")return false;
    if(event.type==="BLOCKED"&&event.id===excludeBlockId)return false;
    if(event.areaId!==null&&event.areaId!==areaId)return false;
    if(!event.startsAt||!event.endsAt)return false;
    return Date.parse(event.startsAt)<endMs&&Date.parse(event.endsAt)>startMs;
  });
}

/** The visible calendar must always correspond to the currently selected
 * account, court, day, view and query window. Never reuse an old court's data. */
export type OwnerCalendarSelection={
  token:string;areaId:string|null;view:"MONTH"|"WEEK"|"DAY";
  anchorDate:string;from:string;to:string;
};
export function ownerCalendarSelectionMatches(
  loaded:OwnerCalendarSelection|null,
  selected:OwnerCalendarSelection,
):boolean{
  return loaded!==null
    &&loaded.token===selected.token
    &&loaded.areaId===selected.areaId
    &&loaded.view===selected.view
    &&loaded.anchorDate===selected.anchorDate
    &&loaded.from===selected.from
    &&loaded.to===selected.to;
}

/** Resolve dashboard event links only against the freshly fetched exact day. */
export function focusedOwnerEvent(days:readonly VenueCalendarDay[],date:string,id:unknown){
  if(!validOwnerScheduleDate(date)||typeof id!=="string"||!id||id.length>200)return null;
  const day=days.find(item=>item.date===date);
  const event=day?.events.find(item=>item.id===id);
  return event?{event,date}:null;
}
