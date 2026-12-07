import type {TranslationKey} from "@leaguekick/localization";
const statuses:Record<string,TranslationKey>={
 ALL:"phase67.allStatuses",PENDING:"roles.subscription.PENDING",ACTIVE:"roles.subscription.ACTIVE",
 EXPIRED:"roles.subscription.EXPIRED",CANCELLED:"roles.subscription.CANCELLED",TRIAL:"phase67.trial",
 NOT_STARTED:"phase67.notStarted",NONE:"roles.subscription.NONE",RECORDED:"phase7.payment.RECORDED",VOIDED:"phase7.payment.VOIDED",
};
export function subscriptionStatusKey(status:string):TranslationKey{return Object.hasOwn(statuses,status)?statuses[status]!:"phase67.unknownStatus";}
export function billingPageCount(total:number,pageSize=20){return Math.max(1,Math.ceil(total/pageSize));}
export function billingColumns(contentWidth:number,fontScale:number){return contentWidth>=640&&fontScale<=1.3?2:1;}
