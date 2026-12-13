import type {BookingDto,AvailabilitySlotDto} from "@leaguekick/contracts";
export function matchingTeamBookingSlot(slots:readonly AvailabilitySlotDto[],selected:AvailabilitySlotDto,venueId:string){
 return slots.find(s=>s.venueId===venueId&&s.areaId===selected.areaId&&s.startsAt===selected.startsAt&&s.endsAt===selected.endsAt&&s.priceAfn===selected.priceAfn&&s.promotionId===selected.promotionId&&s.status==="AVAILABLE");
}
export type BookingActivityOrigin="OVERVIEW"|"PROGRAM";
export type BookingActivityDraft={teamId:string;actorId:string;bookingId:string;location:string;startsAt:string;endsAt:string;expiresAt:number;origin?:BookingActivityOrigin};
let pending:BookingActivityDraft|null=null;
/** A transient, actor/team-scoped prefill only. No reservation creates an activity automatically. */
export function stageBookingActivity(actorId:string,teamId:string,receipt:BookingDto,origin:BookingActivityOrigin="OVERVIEW"){
 if(!teamId||receipt.playerUserId!==actorId||receipt.status!=="CONFIRMED"||Date.parse(receipt.startsAt)<=Date.now())return false;
 pending={teamId,actorId,bookingId:receipt.id,location:receipt.venueName,startsAt:receipt.startsAt,endsAt:receipt.endsAt,expiresAt:Date.now()+300000,origin};return true;
}
export function takeBookingActivity(actorId:string,teamId:string){
 if(!pending)return null;
 if(pending.expiresAt<Date.now()||pending.actorId!==actorId){pending=null;return null;}
 if(pending.teamId!==teamId)return null;
 const draft=pending;pending=null;return draft;
}

export function pendingBookingTeam(actorId:string){return pending&&pending.actorId===actorId&&pending.expiresAt>Date.now()?pending.teamId:null;}

/** A bounded, in-session reference, not a database relationship. Only an explicit
 * confirmed receipt handoff and a successful unchanged activity creation can
 * establish the reference. Re-check booking ownership/status in the receipt screen. */
type ActivitySlot={location:string|null;startsAt:string;endsAt:string};
type ProgramBookingRef={actorId:string;teamId:string;activityId:string;bookingId:string;slot:ActivitySlot};
const programReferences=new Map<string,ProgramBookingRef>();
const referenceKey=(actor:string,team:string,activity:string)=>JSON.stringify([actor,team,activity]);
function sameSlot(a:ActivitySlot,b:ActivitySlot){return (a.location??"").trim()===(b.location??"").trim()&&Number.isFinite(Date.parse(a.startsAt))&&Date.parse(a.startsAt)===Date.parse(b.startsAt)&&Number.isFinite(Date.parse(a.endsAt))&&Date.parse(a.endsAt)===Date.parse(b.endsAt);}
export function recordProgramBooking(actorId:string,teamId:string,activityId:string,draft:BookingActivityDraft,activity:ActivitySlot){
 if(!actorId||!teamId||!activityId||!draft.bookingId||draft.actorId!==actorId||draft.teamId!==teamId||!sameSlot(draft,activity)||Date.parse(draft.startsAt)<=Date.now())return false;
 const key=referenceKey(actorId,teamId,activityId);
 programReferences.delete(key);programReferences.set(key,{actorId,teamId,activityId,bookingId:draft.bookingId,slot:{startsAt:activity.startsAt,endsAt:activity.endsAt,location:activity.location}});
 if(programReferences.size>100){const oldest=programReferences.keys().next().value;if(oldest!==undefined)programReferences.delete(oldest);}
 return true;
}
export function programBookingFor(actorId:string,teamId:string,activity:ActivitySlot&{id:string;teamId:string}){
 if(activity.teamId!==teamId)return null;
 const key=referenceKey(actorId,teamId,activity.id),ref=programReferences.get(key);
 if(!ref)return null;
 if(!sameSlot(ref.slot,activity)){programReferences.delete(key);return null;}
 return ref.bookingId;
}
