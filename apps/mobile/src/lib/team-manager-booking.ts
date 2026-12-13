import type {BookingDto,AvailabilitySlotDto} from "@leaguekick/contracts";
export function matchingTeamBookingSlot(slots:readonly AvailabilitySlotDto[],selected:AvailabilitySlotDto,venueId:string){
 return slots.find(s=>s.venueId===venueId&&s.areaId===selected.areaId&&s.startsAt===selected.startsAt&&s.endsAt===selected.endsAt&&s.priceAfn===selected.priceAfn&&s.promotionId===selected.promotionId&&s.status==="AVAILABLE");
}
export type BookingActivityDraft={teamId:string;actorId:string;bookingId:string;location:string;startsAt:string;endsAt:string;expiresAt:number};
let pending:BookingActivityDraft|null=null;
/** A transient, actor/team-scoped prefill only. No reservation creates an activity automatically. */
export function stageBookingActivity(actorId:string,teamId:string,receipt:BookingDto){
 if(!teamId||receipt.playerUserId!==actorId||receipt.status!=="CONFIRMED"||Date.parse(receipt.startsAt)<=Date.now())return false;
 pending={teamId,actorId,bookingId:receipt.id,location:receipt.venueName,startsAt:receipt.startsAt,endsAt:receipt.endsAt,expiresAt:Date.now()+300000};return true;
}
export function takeBookingActivity(actorId:string,teamId:string){
 if(!pending)return null;
 if(pending.expiresAt<Date.now()||pending.actorId!==actorId){pending=null;return null;}
 if(pending.teamId!==teamId)return null;
 const draft=pending;pending=null;return draft;
}

export function pendingBookingTeam(actorId:string){return pending&&pending.actorId===actorId&&pending.expiresAt>Date.now()?pending.teamId:null;}
