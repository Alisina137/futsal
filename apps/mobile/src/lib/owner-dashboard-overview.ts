import type {
  BookingDto,CompetitionListItemDto,OwnerAnalyticsResponse,
  OwnerOnboardingStatus,VenueCalendarDay,VenueCalendarEvent,
} from "@leaguekick/contracts";

export type OverviewTab="today"|"actions"|"performance";
export const overviewTabs:readonly OverviewTab[]=["today","actions","performance"];

export type OverviewSnapshot={
  day:VenueCalendarDay|null;
  pending:BookingDto[]|null;
  competitions:CompetitionListItemDto[]|null;
  analytics:OwnerAnalyticsResponse|null;
  failures:readonly ("calendar"|"pending"|"competitions"|"analytics")[];
};

const isBooking=(event:VenueCalendarEvent)=>event.type==="ONLINE_BOOKING"||event.type==="MANUAL_BOOKING";
const confirmed=(event:VenueCalendarEvent)=>isBooking(event)&&event.bookingStatus==="CONFIRMED";
export const activeCompetitionStatus=(status:string)=>[
  "REGISTRATION_OPEN","REGISTRATION_CLOSED","SCHEDULED","IN_PROGRESS",
].includes(status);

export function computeOwnerOverview(
  snapshot:OverviewSnapshot,status:OwnerOnboardingStatus,dayKey:string,nowMs:number,
){
  // Calendar is venue-scoped and already evaluates closures, reserved inventory
  // and promotions on the server. Do not infer bookable slots from opening hours.
  const day=snapshot.day?.date===dayKey?snapshot.day:null;
  const bookings=day?.events.filter(confirmed)??[];
  const uniqueBookings=[...new Map(bookings.map(item=>[item.id,item])).values()];
  const uniqueEvents=[...new Map((day?.events??[]).map(event=>[event.id,event])).values()];
  const upcoming=uniqueEvents
    .filter(event=>event.startsAt&&Date.parse(event.startsAt)>=nowMs
      &&(confirmed(event)||event.type==="COMPETITION"))
    .sort((a,b)=>Date.parse(a.startsAt!)-Date.parse(b.startsAt!));
  // A calendar day's availableCount can include slots that have already
  // elapsed. Only future AVAILABLE/PROMOTION events are still bookable.
  const remainingSlots=day?[...new Map(day.events
    .filter(event=>event.startsAt&&Date.parse(event.startsAt)>nowMs
      &&(event.type==="AVAILABLE"||event.type==="PROMOTION"))
    .map(event=>[event.id,event])).values()].length:null;
  const livePending=snapshot.pending===null?null:snapshot.pending
    .filter(booking=>booking.status==="PENDING"&&Date.parse(booking.startsAt)>nowMs);
  const active=snapshot.competitions===null?null:
    snapshot.competitions.filter(item=>activeCompetitionStatus(item.status));
  const pendingQueue=livePending===null?null:[...new Map(livePending.map(item=>[item.id,item])).values()].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.id.localeCompare(b.id));
  const expiration=status.subscription.state==="TRIAL"?status.subscription.trialEndsAt??status.subscription.activeUntil:status.subscription.activeUntil??status.subscription.trialEndsAt;
  const endsAt=expiration?Date.parse(expiration):NaN;
  const expiringSoon=(status.subscription.state==="TRIAL"||status.subscription.state==="ACTIVE")
    &&Number.isFinite(endsAt)&&endsAt>=nowMs&&endsAt-nowMs<=7*86_400_000;

  return {
    confirmedToday:day?uniqueBookings.length:null,
    availableToday:remainingSlots,
    confirmedBookingValueToday:day&&uniqueBookings.every(event=>event.priceAfn!==null&&Number.isFinite(event.priceAfn))?uniqueBookings.reduce(
      (sum,event)=>sum+event.priceAfn!,0):null,
    upcoming,
    upcomingMatchCount:day?upcoming.filter(event=>event.type==="COMPETITION").length:null,
    pendingCount:pendingQueue?.length??null,
    pendingQueue,
    urgentPendingCount:pendingQueue===null?null:pendingQueue.filter(booking=>Date.parse(booking.startsAt)-nowMs<=2*3_600_000).length,
    nextBooking:upcoming.find(confirmed)??null,
    nextMatch:upcoming.find(event=>event.type==="COMPETITION")??null,
    nextFreeSlot:uniqueEvents.filter(event=>event.type==="AVAILABLE"&&event.areaId&&event.startsAt&&event.endsAt&&Date.parse(event.startsAt)>nowMs).sort((a,b)=>Date.parse(a.startsAt!)-Date.parse(b.startsAt!))[0]??null,
    subscriptionDeadline:Number.isFinite(endsAt)?expiration:null,
    setupIncomplete:status.setupComplete===false,
    activeCompetitionCount:active?.length??null,
    registrationOpenCount:active?.filter(item=>item.status==="REGISTRATION_OPEN").length??null,
    expiringSoon,
    ended:status.subscription.state==="EXPIRED"||status.subscription.state==="CANCELLED",
    onlineBookingPaused:!status.venue?.onlineBookingEnabled,
  };
}

export type OwnerAttention={
  key:"pending"|"subscription"|"paused"|"registrations"|"setup";
  amount?:number;
  href:"/owner/bookings"|"/owner/subscription"|"/owner/settings"|"/owner/competitions"|"/owner/onboarding";
  tone:"warning"|"info";
};

export function ownerAttentionItems(
  result:ReturnType<typeof computeOwnerOverview>,
):OwnerAttention[]{
  const items:OwnerAttention[]=[];
  if(result.pendingCount!==null&&result.pendingCount>0)
    items.push({key:"pending",amount:result.pendingCount,href:"/owner/bookings",tone:"warning"});
  if(result.setupIncomplete)items.push({key:"setup",href:"/owner/onboarding",tone:"warning"});
  if(result.ended||result.expiringSoon)
    items.push({key:"subscription",href:"/owner/subscription",tone:"warning"});
  if(result.onlineBookingPaused)
    items.push({key:"paused",href:"/owner/settings",tone:"warning"});
  if(result.registrationOpenCount!==null&&result.registrationOpenCount>0)
    items.push({key:"registrations",amount:result.registrationOpenCount,
      href:"/owner/competitions",tone:"info"});
  return items;
}

/** Null means unavailable/unmeasurable, never a fabricated 0% change. */
export function percentage(value:number|null|undefined):string{
  return value===null||value===undefined||!Number.isFinite(value)?"—":
    `${(100*value).toFixed(1)}%`;
}
export function ownerPerformance(analytics:OwnerAnalyticsResponse|null){
  return analytics===null?null:{
    grossBookingValue:analytics.grossBookingValueAfn,
    bookings:analytics.bookingCount,
    occupancy:analytics.occupancyRate,
    cancellations:analytics.cancellationRate,
    onlineShare:analytics.onlineBookingShare,
    revenueChangeRate:analytics.comparison.revenueChangeRate,
    bookingChangeRate:analytics.comparison.bookingChangeRate,
    occupancyChangeRate:analytics.comparison.occupancyChangeRate,
  };
}

/** Reject stale/mismatched responses instead of treating absent data as zero. */
export function ownerOverviewCalendarDay(value:{from:string;to:string;areaId:string|null;days:VenueCalendarDay[]}|null,date:string){
  return value&&value.from===date&&value.to===date&&value.areaId===null?value.days.find(day=>day.date===date)??null:null;
}
export function ownerOverviewAnalytics(value:OwnerAnalyticsResponse|null,from:string,to:string){
  return value&&value.from===from&&value.to===to?value:null;
}
export function ownerQuickSlotParams(event:VenueCalendarEvent|null,date:string,nowMs:number){
  if(!event||event.type!=="AVAILABLE"||!event.areaId||!event.startsAt||!event.endsAt||!Number.isFinite(Date.parse(event.startsAt))||!Number.isFinite(Date.parse(event.endsAt))||Date.parse(event.startsAt)<=nowMs||Date.parse(event.endsAt)<=Date.parse(event.startsAt))return null;
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kabul",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(event.startsAt));
  if(day!==date)return null;
  const clock=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kabul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  return {areaId:event.areaId,date,start:clock.format(new Date(event.startsAt)),end:clock.format(new Date(event.endsAt)),...(event.priceAfn!==null?{price:String(event.priceAfn)}:{})};
}
export function ownerOverviewCanCreate(status:OwnerOnboardingStatus|null){
  return Boolean(status?.venue&&status.setupComplete&&status.subscription.canCreateBookableInventory);
}
export function ownerOverviewAllClear(result:ReturnType<typeof computeOwnerOverview>){
  return result.pendingCount!==null&&result.registrationOpenCount!==null&&!result.setupIncomplete&&ownerAttentionItems(result).length===0;
}
