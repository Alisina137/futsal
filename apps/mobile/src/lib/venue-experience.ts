import type {PublicVenueDto,VenueAvailabilityResponse} from "@leaguekick/contracts";

export function venueDirectionsUrl(latitude:number|null,longitude:number|null):string|null{
  if(latitude===null||longitude===null||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
  return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(latitude+","+longitude);
}
export function regularHoursToday(venue:Pick<PublicVenueDto,"timezone"|"openingHours">,now=new Date()){
  try{
    const day=new Intl.DateTimeFormat("en-US",{timeZone:venue.timezone,weekday:"short"}).format(now);
    const weekday=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(day);
    return venue.openingHours.find(hour=>hour.dayOfWeek===weekday)??null;
  }catch{return null;}
}
/** A published session is not proof the premises are physically open.
 * Distinguish a server-confirmed empty schedule from a full/expired schedule and failed reads.
 */
export function todayVenueAvailability(value:VenueAvailabilityResponse|null,venueId:string,date:string,now=Date.now()){
  if(!value||value.live!==true||value.venue.id!==venueId||value.date!==date)return {state:"unknown" as const,count:null};
  if(!value.venue.onlineBookingEnabled)return {state:"paused" as const,count:null};
  const slots=value.slots.filter(slot=>slot.venueId===venueId&&Date.parse(slot.startsAt)>now);
  if(slots.length)return {state:"available" as const,count:slots.length};
  if(Array.isArray(value.timeline)&&value.timeline.length===0)return {state:"noSchedule" as const,count:0};
  return {state:"unavailable" as const,count:0};
}
export function slotDayState(result:{slots:readonly unknown[];fresh:boolean;failed:boolean}|undefined){
  if(!result||result.failed)return "unknown" as const;
  if(!result.fresh)return "cached" as const;
  return result.slots.length?"scheduled" as const:"empty" as const;
}
