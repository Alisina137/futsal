import {and,asc,eq,isNull,or,sql} from "drizzle-orm";
import type {Database} from "@leaguekick/database";
import {roleSubscriptions,teamExtraSubscriptions,teams,users,auditLogs,paidEntitlementPayments,subscriptionPayments} from "@leaguekick/database";
import {errors} from "../../lib/errors.js";
import {addSubscriptionMonths,lockBillingAccounts} from "../billing/subscription-lifecycle.js";
export const EXTRA_TEAM_PRICE_AFN=300;
export const isPaid=(row:{status:string;activeUntil:Date|null}|undefined,now:Date)=>
  !!row&&row.status==="ACTIVE"&&!!row.activeUntil&&row.activeUntil>now;
export async function teamRolePaid(db:Pick<Database,"select">,userId:string,now:Date){
  const [role]=await db.select({status:roleSubscriptions.status,activeUntil:roleSubscriptions.activeUntil})
    .from(roleSubscriptions).where(and(eq(roleSubscriptions.userId,userId),
      eq(roleSubscriptions.role,"TEAM_MANAGER"))).limit(1);
  return isPaid(role,now);
}
/** First unmanaged add-on-free team uses the paid base role; subsequent teams need an
 * independently activated add-on attached to that particular team. */
export async function teamLicenseActive(db:Pick<Database,"select">,userId:string,teamId:string,now:Date){
  if(!await teamRolePaid(db,userId,now))return false;
  const [slot]=await db.select({status:teamExtraSubscriptions.status,
    activeUntil:teamExtraSubscriptions.activeUntil})
    .from(teamExtraSubscriptions).where(and(eq(teamExtraSubscriptions.userId,userId),
      eq(teamExtraSubscriptions.teamId,teamId))).limit(1);
  if(slot)return isPaid(slot,now);
  const unassigned=await db.select({id:teams.id}).from(teams)
    .leftJoin(teamExtraSubscriptions,eq(teamExtraSubscriptions.teamId,teams.id))
    .where(and(eq(teams.managerUserId,userId),eq(teams.status,"ACTIVE"),
      or(isNull(teams.offlineVenueId),sql`${teams.claimedAt} IS NOT NULL`),
      isNull(teamExtraSubscriptions.id))).orderBy(asc(teams.createdAt),asc(teams.id));
  return unassigned[0]?.id===teamId;
}
export async function requireTeamLicense(db:Pick<Database,"select">,userId:string,teamId:string,now:Date){
  if(!await teamLicenseActive(db,userId,teamId,now))
    throw errors.forbidden("TEAM_SUBSCRIPTION_REQUIRED","This team requires an active team-specific subscription in Settings.");
}
export type TeamCapacityTx=Parameters<Parameters<Database["transaction"]>[0]>[0];
export async function reserveTeamCapacity(tx:TeamCapacityTx,userId:string,now:Date){
  const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,userId)).for("update").limit(1);
  if(account?.status!=="ACTIVE")throw errors.forbidden("ACCOUNT_UNAVAILABLE","An active account is required.");
  if(!await teamRolePaid(tx,userId,now))throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","An active Team Manager subscription is required.");
  const [base]=await tx.select({id:teams.id}).from(teams).leftJoin(teamExtraSubscriptions,eq(teamExtraSubscriptions.teamId,teams.id))
    .where(and(eq(teams.managerUserId,userId),eq(teams.status,"ACTIVE"),or(isNull(teams.offlineVenueId),sql`${teams.claimedAt} IS NOT NULL`),isNull(teamExtraSubscriptions.id))).limit(1);
  if(!base)return null;
  const [slot]=await tx.select({id:teamExtraSubscriptions.id}).from(teamExtraSubscriptions).where(and(eq(teamExtraSubscriptions.userId,userId),isNull(teamExtraSubscriptions.teamId),eq(teamExtraSubscriptions.status,"ACTIVE"),sql`${teamExtraSubscriptions.activeUntil} > ${now}`)).orderBy(asc(teamExtraSubscriptions.requestedAt),asc(teamExtraSubscriptions.id)).for("update").limit(1);
  if(!slot)throw errors.forbidden("TEAM_ADDITIONAL_SUBSCRIPTION_REQUIRED","A separate paid and activated team subscription is required for another team.");
  return slot.id;
}
export async function consumeTeamCapacity(tx:TeamCapacityTx,userId:string,teamId:string,slotId:string|null,now:Date){
  if(!slotId)return;
  const [assigned]=await tx.update(teamExtraSubscriptions).set({teamId,updatedAt:now}).where(and(eq(teamExtraSubscriptions.id,slotId),eq(teamExtraSubscriptions.userId,userId),isNull(teamExtraSubscriptions.teamId),eq(teamExtraSubscriptions.status,"ACTIVE"),sql`${teamExtraSubscriptions.activeUntil} > ${now}`)).returning({id:teamExtraSubscriptions.id});
  if(!assigned)throw errors.conflict("TEAM_SLOT_CONSUMED","This subscription was already used. Refresh.");
}
const iso=(d:Date|null)=>d?.toISOString()??null;
function displaySlot(s:typeof teamExtraSubscriptions.$inferSelect,teamName:string|null,now:Date){
  return {id:s.id,userId:s.userId,teamId:s.teamId,teamName,
    status:s.status==="ACTIVE"&&!isPaid(s,now)?"EXPIRED":s.status,
    monthlyPriceAfn:s.monthlyPriceAfn,requestedAt:s.requestedAt.toISOString(),
    activeUntil:iso(s.activeUntil),paymentReference:s.paymentReference};
}
export class TeamSlotsService{
  constructor(private readonly db:Database,private readonly now:()=>Date=()=>new Date()){}
  async capacity(userId:string){
    return this.db.transaction(tx=>new TeamSlotsService(tx as unknown as Database,this.now).capacitySnapshot(userId),{isolationLevel:"repeatable read",accessMode:"read only"});
  }
  private async capacitySnapshot(userId:string){
    const now=this.now();
    const [owned,rows,baseActive]=await Promise.all([
      this.db.select({id:teams.id}).from(teams).where(and(eq(teams.managerUserId,userId),
        eq(teams.status,"ACTIVE"),or(isNull(teams.offlineVenueId),sql`${teams.claimedAt} IS NOT NULL`))).orderBy(asc(teams.createdAt),asc(teams.id)),
      this.db.select({slot:teamExtraSubscriptions,teamName:teams.name})
        .from(teamExtraSubscriptions).leftJoin(teams,eq(teamExtraSubscriptions.teamId,teams.id))
        .where(eq(teamExtraSubscriptions.userId,userId)).orderBy(asc(teamExtraSubscriptions.requestedAt)),
      teamRolePaid(this.db,userId,now),
    ]);
    const assigned=new Set(rows.filter(x=>!!x.slot.teamId).map(x=>x.slot.teamId));
    const baseTeamId=owned.find(x=>!assigned.has(x.id))?.id??null;
    const baseUsed=baseTeamId!==null;
    const unusedPaid=rows.some(x=>!x.slot.teamId&&isPaid(x.slot,now));
    return {baseActive,baseTeamId,monthlyPriceAfn:EXTRA_TEAM_PRICE_AFN,ownedTeams:owned.length,
      canCreate:baseActive&&(!baseUsed||unusedPaid),
      slots:rows.map(x=>displaySlot(x.slot,x.teamName,now))};
  }
  async request(userId:string,paymentReference:string|null,renewSlotId:string|null){
    if(!await teamRolePaid(this.db,userId,this.now()))
      throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","Activate the Team Manager subscription before requesting another team.");
    return this.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      const now=this.now();
      const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,userId)).for("update").limit(1);
      if(account?.status!=="ACTIVE")throw errors.forbidden("ACCOUNT_UNAVAILABLE","An active account is required.");
      if(!await teamRolePaid(tx,userId,now))throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","Activate the Team Manager subscription before requesting another team.");
      if(renewSlotId){
        const [slot]=await tx.select().from(teamExtraSubscriptions).where(and(
          eq(teamExtraSubscriptions.id,renewSlotId),eq(teamExtraSubscriptions.userId,userId))).limit(1);
        if(!slot)throw errors.badRequest("TEAM_SLOT_NOT_FOUND","Team subscription was not found.");
        if(isPaid(slot,now))throw errors.conflict("TEAM_SLOT_ACTIVE","This team subscription is already active.");
        if(slot.status==="PENDING")return {slot:displaySlot(slot,null,now)};
        const [newSlot]=await tx.update(teamExtraSubscriptions).set({status:"PENDING",
          paymentReference,requestedAt:now,updatedAt:now}).where(eq(teamExtraSubscriptions.id,slot.id)).returning();
        return {slot:displaySlot(newSlot!,null,now)};
      }
      const existing=await tx.select().from(teamExtraSubscriptions)
        .where(and(eq(teamExtraSubscriptions.userId,userId),isNull(teamExtraSubscriptions.teamId)));
      const active=existing.find(x=>isPaid(x,now));
      if(active)return {slot:displaySlot(active,null,now)};
      const pending=existing.find(x=>x.status==="PENDING");
      if(pending)return {slot:displaySlot(pending,null,now)};
      const reusable=existing.find(x=>!x.teamId);
      if(reusable){
        const [row]=await tx.update(teamExtraSubscriptions).set({status:"PENDING",
          requestedAt:now,updatedAt:now,paymentReference,activeUntil:null})
          .where(eq(teamExtraSubscriptions.id,reusable.id)).returning();
        return {slot:displaySlot(row!,null,now)};
      }
      const [created]=await tx.insert(teamExtraSubscriptions).values({userId,
        status:"PENDING",monthlyPriceAfn:EXTRA_TEAM_PRICE_AFN,paymentReference,
        requestedAt:now,updatedAt:now}).returning();
      return {slot:displaySlot(created!,null,now)};
    });
  }
  async adminList(){
    const now=this.now();
    const rows=await this.db.select({slot:teamExtraSubscriptions,teamName:teams.name,
      username:users.username,displayName:users.displayName})
      .from(teamExtraSubscriptions).innerJoin(users,eq(teamExtraSubscriptions.userId,users.id))
      .leftJoin(teams,eq(teamExtraSubscriptions.teamId,teams.id))
      .orderBy(asc(teamExtraSubscriptions.requestedAt));
    return {slots:rows.map(x=>({...displaySlot(x.slot,x.teamName,now),
      username:x.username,displayName:x.displayName}))};
  }
  async activate(adminUserId:string,slotId:string,months:number,paymentReference:string|null){
    paymentReference=paymentReference?.trim()||null;
    if(!paymentReference)throw errors.badRequest("PAYMENT_REFERENCE_REQUIRED",
      "A verified payment reference is required.");
    return this.db.transaction(async tx=>{
      const [target]=await tx.select({userId:teamExtraSubscriptions.userId}).from(teamExtraSubscriptions).where(eq(teamExtraSubscriptions.id,slotId)).limit(1);
      if(!target)throw errors.badRequest("TEAM_SLOT_NOT_FOUND","Subscription request not found.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${target.userId}))`);
      await lockBillingAccounts(tx,adminUserId,target.userId);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"billing:"+paymentReference}))`);
      const [oldVenue]=await tx.select({id:subscriptionPayments.id}).from(subscriptionPayments)
        .where(eq(subscriptionPayments.providerReference,paymentReference)).limit(1);
      const [oldPaid]=await tx.select({id:paidEntitlementPayments.id}).from(paidEntitlementPayments)
        .where(eq(paidEntitlementPayments.providerReference,paymentReference)).limit(1);
      if(oldVenue||oldPaid)throw errors.conflict("PAYMENT_REFERENCE_EXISTS",
        "This payment reference was already recorded.");
      const [slot]=await tx.select().from(teamExtraSubscriptions)
        .where(eq(teamExtraSubscriptions.id,slotId)).for("update").limit(1);
      if(!slot)throw errors.badRequest("TEAM_SLOT_NOT_FOUND","Subscription request not found.");
      const now=this.now();
      if(!await teamRolePaid(tx,slot.userId,now))throw errors.forbidden("TEAM_OWNER_SUBSCRIPTION_REQUIRED","Activate the base Team Manager subscription first.");
      if(slot.status==="ACTIVE"&&isPaid(slot,now))
        throw errors.conflict("TEAM_SLOT_ACTIVE","An active team subscription cannot be activated again without a renewal request.");
      if(slot.status!=="PENDING")
        throw errors.conflict("TEAM_SLOT_PAYMENT_NOT_REQUESTED","The manager must request this subscription before payment is approved.");
      const base=slot.activeUntil&&slot.activeUntil>now?slot.activeUntil:now;
      const until=addSubscriptionMonths(base,months);
      const [updated]=await tx.update(teamExtraSubscriptions).set({status:"ACTIVE",
        activeUntil:until,activatedAt:now,activatedByUserId:adminUserId,
        paymentReference:paymentReference??slot.paymentReference,updatedAt:now})
        .where(eq(teamExtraSubscriptions.id,slot.id)).returning();
      await tx.insert(paidEntitlementPayments).values({
        kind:"EXTRA_TEAM",targetId:slot.id,userId:slot.userId,role:"TEAM_EXTRA",
        amountAfn:slot.monthlyPriceAfn*months,months,
        periodStartsAt:base,periodEndsAt:until,provider:"MANUAL",
        providerReference:paymentReference,recordedByUserId:adminUserId,createdAt:now,
      });
      await tx.insert(auditLogs).values({actorUserId:adminUserId,action:"TEAM_EXTRA_SUBSCRIPTION_ACTIVATED",
        targetType:"USER",targetId:slot.userId,
        metadata:{slotId:slot.id,teamId:slot.teamId,months,
          amountAfn:slot.monthlyPriceAfn*months,activeUntil:until.toISOString()},
        createdAt:now});
      return {slot:displaySlot(updated!,null,now)};
    });
  }
}
