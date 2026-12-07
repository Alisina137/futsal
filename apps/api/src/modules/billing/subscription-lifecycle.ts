import type {Database} from "@leaguekick/database";
import {users,userRoles} from "@leaguekick/database";
import {and,eq} from "drizzle-orm";
import {errors} from "../../lib/errors.js";

/** Calendar-month renewal, clamped at the last valid UTC day. */
export function addSubscriptionMonths(date:Date,months:number){
  const next=new Date(date),day=next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth()+months);
  const last=new Date(next);last.setUTCMonth(last.getUTCMonth()+1,0);
  next.setUTCDate(Math.min(day,last.getUTCDate()));
  return next;
}
/** Lock accounts in stable order, and verify live administrator authority. */
export async function lockBillingAccounts(tx:Pick<Database,"select">,actor:string,target?:string,verified=false){
  for(const id of [...new Set([actor,...(target?[target]:[])])].sort()){
    await tx.select({id:users.id}).from(users).where(eq(users.id,id)).for("update").limit(1);
  }
  const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,actor)).limit(1);
  const [grant]=await tx.select({id:userRoles.userId}).from(userRoles).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"PLATFORM_ADMIN"))).for("share").limit(1);
  if(account?.status!=="ACTIVE"||!grant)throw errors.forbidden("ADMIN_ACCESS_REVOKED","Administrator privileges have been revoked.");
  if(target){
    const [user]=await tx.select({status:users.status,emailVerifiedAt:users.emailVerifiedAt}).from(users).where(eq(users.id,target)).limit(1);
    if(user?.status!=="ACTIVE")throw errors.forbidden("ACCOUNT_UNAVAILABLE","An active account is required.");
    if(verified&&!user.emailVerifiedAt)throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify your email before activating a paid role.");
  }
}
