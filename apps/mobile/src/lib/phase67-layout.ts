/** Shared layout decisions, in logical dp, preserving the default approved compact navigation. */
export function canUseInlineField(width:number,fontScale:number){
 return Number.isFinite(width)&&width>=300*Math.max(1,fontScale);
}
export function billingWide(width:number,fontScale:number){
 return width>=680*Math.max(1,fontScale);
}
export function analyticsColumns(width:number,fontScale:number){
 return width>=840*Math.max(1,fontScale)?3:width>=520*Math.max(1,fontScale)?2:1;
}
export const businessMetricGroups={
 accounts:["newUsers","newVerifiedUsers","engagedUsers"],
 bookings:["newBookings","confirmedBookings","cancelledBookings","pendingBookings","onlineBookings"],
 community:["posts","likes","comments","follows","reviews"],
 finance:["recordedRevenueAfn","voidedReceiptsAfn","venueRevenueAfn","roleRevenueAfn","extraTeamRevenueAfn"],
} as const;
export const subscriptionStatusKeys={
 ALL:"phase67.all",PENDING:"roles.subscription.PENDING",ACTIVE:"roles.subscription.ACTIVE",TRIAL:"phase67.trial",EXPIRED:"roles.subscription.EXPIRED",CANCELLED:"roles.subscription.CANCELLED",NOT_STARTED:"phase67.notStarted",NONE:"roles.subscription.NONE",
} as const;
export function subscriptionStatusKey(status:string):typeof subscriptionStatusKeys[keyof typeof subscriptionStatusKeys]|"phase67.unknownStatus"{
 return Object.prototype.hasOwnProperty.call(subscriptionStatusKeys,status)?subscriptionStatusKeys[status as keyof typeof subscriptionStatusKeys]:"phase67.unknownStatus";
}
