import type {Database} from "@leaguekick/database";
import {venues,venueSubscriptions,roleSubscriptions,paidRolePrices,teamExtraSubscriptions,teams,users} from "@leaguekick/database";
import {and,asc,desc,eq,ilike,or,sql} from "drizzle-orm";
import type {AdminSubscriptionDirectoryFilter,AdminVenueDto,AdminRoleSubscriptionDto} from "@leaguekick/contracts";
import {evaluateVenueEntitlement} from "../billing/entitlement.js";

const iso=(d:Date|null)=>d?.toISOString()??null;
const paidState=(status:"PENDING"|"ACTIVE"|"EXPIRED"|"CANCELLED",until:Date|null,now:Date)=>status==="ACTIVE"&&(!until||until<=now)?"EXPIRED":status;

export class DrizzleSubscriptionDirectory{
 constructor(private readonly db:Database){}
 async page(f:AdminSubscriptionDirectoryFilter,now:Date){
  return this.db.transaction(async tx=>{
   const q="%"+(f.q??"")+"%",offset=(f.page-1)*f.pageSize;
   const response=<T,>(items:T[],total:number)=>({items,total,page:f.page,pageSize:f.pageSize,hasMore:f.page*f.pageSize<total});
   if(f.kind==="VENUE"){
    const state=sql`case when ${venueSubscriptions.venueId} is null then 'NOT_STARTED' when ${venueSubscriptions.status}='TRIAL' and (${venueSubscriptions.trialEndsAt} is null or ${venueSubscriptions.trialEndsAt}<=${now}) then 'EXPIRED' when ${venueSubscriptions.status}='ACTIVE' and ${venueSubscriptions.activeUntil} is not null and ${venueSubscriptions.activeUntil}<=${now} then 'EXPIRED' else ${venueSubscriptions.status}::text end`;
    const where=and(f.status?sql`${state}=${f.status}`:undefined,f.q?or(ilike(venues.name,q),ilike(venues.city,q),ilike(venues.province,q),sql`cast(${venues.id} as text) ilike ${q}`):undefined);
    const rows=await tx.select({v:venues,s:venueSubscriptions}).from(venues).leftJoin(venueSubscriptions,eq(venues.id,venueSubscriptions.venueId)).where(where).orderBy(desc(venues.createdAt),asc(venues.id)).limit(f.pageSize).offset(offset);
    const [count]=await tx.select({total:sql<number>`count(*)::int`}).from(venues).leftJoin(venueSubscriptions,eq(venues.id,venueSubscriptions.venueId)).where(where);
    const items:AdminVenueDto[]=rows.map(({v,s})=>({id:v.id,ownerUserId:v.ownerUserId,name:v.name,province:v.province,city:v.city,address:v.address,status:v.status,verificationStatus:v.verificationStatus,subscriptionState:evaluateVenueEntitlement(s,now).state,trialEndsAt:iso(s?.trialEndsAt??null),activeUntil:iso(s?.activeUntil??null),createdAt:v.createdAt.toISOString()}));
    return response(items,count?.total??0);
   }
   if(f.kind==="PAID_ROLE"){
    const state=sql`case when ${roleSubscriptions.status}='ACTIVE' and (${roleSubscriptions.activeUntil} is null or ${roleSubscriptions.activeUntil}<=${now}) then 'EXPIRED' else ${roleSubscriptions.status}::text end`;
    const where=and(f.status?sql`${state}=${f.status}`:undefined,f.q?or(ilike(users.displayName,q),ilike(users.username,q),sql`cast(${users.id} as text) ilike ${q}`,sql`${roleSubscriptions.role}::text ilike ${q}`):undefined);
    const rows=await tx.select({s:roleSubscriptions,displayName:users.displayName,username:users.username,currentMonthlyPriceAfn:paidRolePrices.monthlyPriceAfn}).from(roleSubscriptions).innerJoin(users,eq(users.id,roleSubscriptions.userId)).leftJoin(paidRolePrices,eq(paidRolePrices.role,roleSubscriptions.role)).where(where).orderBy(desc(roleSubscriptions.requestedAt),asc(roleSubscriptions.userId),asc(roleSubscriptions.role)).limit(f.pageSize).offset(offset);
    const [count]=await tx.select({total:sql<number>`count(*)::int`}).from(roleSubscriptions).innerJoin(users,eq(users.id,roleSubscriptions.userId)).where(where);
    const items:AdminRoleSubscriptionDto[]=rows.map(({s,displayName,username,currentMonthlyPriceAfn})=>({userId:s.userId,displayName,username,role:s.role as AdminRoleSubscriptionDto["role"],monthlyPriceAfn:s.monthlyPriceAfn,...(currentMonthlyPriceAfn!==null?{currentMonthlyPriceAfn}:{}),status:paidState(s.status,s.activeUntil,now),requestedAt:s.requestedAt.toISOString(),activeUntil:iso(s.activeUntil),paymentReference:s.paymentReference}));
    return response(items,count?.total??0);
   }
   const state=sql`case when ${teamExtraSubscriptions.status}='ACTIVE' and (${teamExtraSubscriptions.activeUntil} is null or ${teamExtraSubscriptions.activeUntil}<=${now}) then 'EXPIRED' else ${teamExtraSubscriptions.status}::text end`;
   const where=and(f.status?sql`${state}=${f.status}`:undefined,f.q?or(ilike(users.displayName,q),ilike(users.username,q),ilike(teams.name,q),sql`cast(${teamExtraSubscriptions.id} as text) ilike ${q}`):undefined);
   const rows=await tx.select({s:teamExtraSubscriptions,displayName:users.displayName,username:users.username,teamName:teams.name}).from(teamExtraSubscriptions).innerJoin(users,eq(users.id,teamExtraSubscriptions.userId)).leftJoin(teams,eq(teams.id,teamExtraSubscriptions.teamId)).where(where).orderBy(desc(teamExtraSubscriptions.requestedAt),asc(teamExtraSubscriptions.id)).limit(f.pageSize).offset(offset);
   const [count]=await tx.select({total:sql<number>`count(*)::int`}).from(teamExtraSubscriptions).innerJoin(users,eq(users.id,teamExtraSubscriptions.userId)).leftJoin(teams,eq(teams.id,teamExtraSubscriptions.teamId)).where(where);
   return response(rows.map(({s,displayName,username,teamName})=>({id:s.id,userId:s.userId,teamId:s.teamId,teamName,displayName,username,status:paidState(s.status,s.activeUntil,now),monthlyPriceAfn:s.monthlyPriceAfn,requestedAt:s.requestedAt.toISOString(),activeUntil:iso(s.activeUntil),paymentReference:s.paymentReference})),count?.total??0);
  },{isolationLevel:"repeatable read",accessMode:"read only"});
 }
}
