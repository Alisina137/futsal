import argon2 from "argon2";
import {Router} from "express";
import {z} from "zod";
import {staffFirstLoginSchema,venueStaffPermissionsSchema,type VenueStaffPermission} from "@leaguekick/contracts";
import type {Database} from "@leaguekick/database";
import {auditLogs,bookings,roleSubscriptions,sessions,userRoles,users,venues,venueSubscriptions,venueStaffMemberships,venuePromotions,venueBlocks} from "@leaguekick/database";
import {and,eq,gt,desc,sql} from "drizzle-orm";
import {errors} from "../../lib/errors.js";
import {requireAuth,requireRole} from "../../middleware/auth.js";
import type {TokenService} from "../auth/token.service.js";
import {hasPremiumWriteAccess} from "../billing/entitlement.js";
type Tx=Parameters<Parameters<Database["transaction"]>[0]>[0];
const invalid=()=>errors.unauthorized("INVALID_CREDENTIALS","The identifier or password is incorrect.");
const unavailable=()=>errors.forbidden("STAFF_ACCESS_DENIED","This staff account or venue is unavailable.");
function uniqueViolation(e:unknown,depth=0):boolean{if(depth>4||!e||typeof e!=="object")return false;const x=e as {code?:string;cause?:unknown};return x.code==="23505"||uniqueViolation(x.cause,depth+1);}
const accountFields={user:users,member:venueStaffMemberships,ownerId:venues.ownerUserId};
export class StaffAccessService{
 constructor(private readonly db:Database){}
 private async candidate(username:string){
  const [row]=await this.db.select(accountFields).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).innerJoin(venues,eq(venues.id,venueStaffMemberships.venueId)).where(eq(users.usernameNormalized,username.trim().toLowerCase())).limit(1);
  return row;
 }
 async checkPending(identifier:string,password:string,platform?:string){
  const row=await this.candidate(identifier);
  if(!row||row.member.status!=="PENDING"||!row.member.mustChangeCredentials)return;
  if(!await argon2.verify(row.user.passwordHash,password))throw invalid();
  if(platform!=="MOBILE")throw errors.forbidden("PLATFORM_ROLE_DENIED","Use the mobile app.");
  if(row.user.status==="DELETED"||!row.member.credentialExpiresAt||row.member.credentialExpiresAt.getTime()<=Date.now())throw errors.forbidden("STAFF_CREDENTIALS_EXPIRED","Ask your venue owner to reset your credentials.");
  throw errors.forbidden("STAFF_FIRST_LOGIN_REQUIRED","Replace both temporary credentials before signing in.");
 }
 // Same lock order as the owner staff service: owner, venue, then staff identity.
 private async ownerScope(tx:Tx,ownerId:string,venueId:string,now:Date){
  const [owner]=await tx.select({status:users.status}).from(users).where(eq(users.id,ownerId)).for("share").limit(1);
  const [grant]=await tx.select({id:userRoles.userId}).from(userRoles).innerJoin(roleSubscriptions,and(eq(roleSubscriptions.userId,userRoles.userId),eq(roleSubscriptions.role,userRoles.role))).where(and(eq(userRoles.userId,ownerId),eq(userRoles.role,"VENUE_OWNER"),eq(roleSubscriptions.status,"ACTIVE"),gt(roleSubscriptions.activeUntil,now))).for("share").limit(1);
  const [venue]=await tx.select({id:venues.id,name:venues.name,status:venues.status}).from(venues).where(and(eq(venues.id,venueId),eq(venues.ownerUserId,ownerId))).for("share").limit(1);
  const [subscription]=await tx.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId,venueId)).for("share").limit(1);
  if(owner?.status!=="ACTIVE"||!grant||venue?.status!=="ACTIVE"||!hasPremiumWriteAccess(subscription,now))throw unavailable();
  return venue;
 }
 async complete(input:z.output<typeof staffFirstLoginSchema>){
  const initial=await this.candidate(input.temporaryUsername);
  if(!initial||initial.member.status!=="PENDING"||!initial.member.mustChangeCredentials||!await argon2.verify(initial.user.passwordHash,input.temporaryPassword))throw invalid();
  const newHash=await argon2.hash(input.password);
  try{await this.db.transaction(async tx=>{
   const now=new Date(),id=initial.user.id;
   await this.ownerScope(tx,initial.ownerId,initial.member.venueId,now);
   const [row]=await tx.select({user:users,member:venueStaffMemberships}).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).where(and(eq(venueStaffMemberships.userId,id),eq(venueStaffMemberships.venueId,initial.member.venueId))).for("update").limit(1);
   if(!row||row.user.status==="DELETED"||row.member.status!=="PENDING"||!row.member.mustChangeCredentials||row.user.passwordHash!==initial.user.passwordHash||row.user.usernameNormalized!==input.temporaryUsername.toLowerCase())throw invalid();
   if(!row.member.credentialExpiresAt||row.member.credentialExpiresAt<=now)throw errors.forbidden("STAFF_CREDENTIALS_EXPIRED","Ask your venue owner to reset your credentials.");
   const [role]=await tx.select({id:userRoles.userId}).from(userRoles).where(and(eq(userRoles.userId,id),eq(userRoles.role,"VENUE_STAFF"))).for("share").limit(1);
   if(!role)throw unavailable();
   const revision=new Date(Math.max(now.getTime(),row.member.updatedAt.getTime()+1));
   await tx.update(users).set({username:input.username,usernameNormalized:input.username.toLowerCase(),passwordHash:newHash,status:"ACTIVE",lastCredentialResetAt:revision,sessionsRevokedAt:revision,updatedAt:revision}).where(eq(users.id,id));
   await tx.update(sessions).set({revokedAt:revision,lastSeenAt:revision}).where(eq(sessions.userId,id));
   await tx.update(venueStaffMemberships).set({status:"ACTIVE",mustChangeCredentials:false,credentialExpiresAt:null,credentialsChangedAt:revision,updatedAt:revision}).where(eq(venueStaffMemberships.userId,id));
   await tx.insert(auditLogs).values({actorUserId:id,action:"VENUE_STAFF_FIRST_LOGIN_COMPLETED",targetType:"VENUE_STAFF",targetId:id,metadata:{venueId:row.member.venueId},createdAt:revision});
  });}catch(e){if(uniqueViolation(e))throw errors.conflict("USERNAME_ALREADY_EXISTS","That username is already registered.");throw e;}
 }
 // Permission and resource checks are made in the same transaction as the read or future mutation.
 async withPermission<T>(actor:string,permission:VenueStaffPermission|null,operation:(tx:Tx,scope:{venueId:string;venueName:string;permissions:VenueStaffPermission[]})=>Promise<T>){
  return this.db.transaction(async tx=>{
   const [initial]=await tx.select({venueId:venueStaffMemberships.venueId,ownerId:venues.ownerUserId}).from(venueStaffMemberships).innerJoin(venues,eq(venues.id,venueStaffMemberships.venueId)).where(eq(venueStaffMemberships.userId,actor)).limit(1);
   if(!initial)throw unavailable();
   const venue=await this.ownerScope(tx,initial.ownerId,initial.venueId,new Date());
   const [row]=await tx.select({member:venueStaffMemberships,status:users.status}).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).where(and(eq(venueStaffMemberships.userId,actor),eq(venueStaffMemberships.venueId,venue.id))).for("share").limit(1);
   const [role]=await tx.select({id:userRoles.userId}).from(userRoles).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"VENUE_STAFF"))).for("share").limit(1);
   if(!row||!role||row.status!=="ACTIVE"||row.member.status!=="ACTIVE"||row.member.mustChangeCredentials)throw unavailable();
   const permissions=venueStaffPermissionsSchema.parse(row.member.permissions);
   if(permission&&!permissions.includes(permission))throw errors.forbidden("STAFF_PERMISSION_DENIED","Your venue owner has not assigned this permission.");
   return operation(tx,{venueId:venue.id,venueName:venue.name,permissions});
  });
 }
 access(actor:string){return this.withPermission(actor,null,async(_tx,scope)=>scope);}
 reservations(actor:string){return this.withPermission(actor,"VIEW_RESERVATIONS",async(tx,scope)=>({reservations:await tx.select({id:bookings.id,startsAt:bookings.startsAt,endsAt:bookings.endsAt,status:bookings.status,areaId:bookings.areaId}).from(bookings).where(eq(bookings.venueId,scope.venueId)).orderBy(desc(bookings.startsAt)).limit(100)}));}
 slots(actor:string){return this.withPermission(actor,"MANAGE_SLOTS",async(tx,scope)=>({blocks:await tx.select().from(venueBlocks).where(eq(venueBlocks.venueId,scope.venueId)).limit(100)}));}
 promotions(actor:string){return this.withPermission(actor,"MANAGE_PROMOTIONS",async(tx,scope)=>({promotions:await tx.select().from(venuePromotions).where(eq(venuePromotions.venueId,scope.venueId)).limit(100)}));}
 analytics(actor:string){return this.withPermission(actor,"VIEW_ANALYTICS",async(tx,scope)=>({counts:await tx.select({status:bookings.status,count:sql<number>`count(*)::int`}).from(bookings).where(eq(bookings.venueId,scope.venueId)).groupBy(bookings.status)}));}
}
export function createStaffWorkspaceRouter(service:StaffAccessService,tokens:TokenService){
 const router=Router();
 router.use((_req,res,next)=>{res.set("Cache-Control","no-store, private");next();},requireAuth(tokens),requireRole("VENUE_STAFF"));
 router.get("/access",async(req,res,next)=>{try{res.json(await service.access(req.auth!.userId));}catch(e){next(e);}});
 router.get("/reservations",async(req,res,next)=>{try{res.json(await service.reservations(req.auth!.userId));}catch(e){next(e);}});
 router.get("/slots",async(req,res,next)=>{try{res.json(await service.slots(req.auth!.userId));}catch(e){next(e);}});
 router.get("/promotions",async(req,res,next)=>{try{res.json(await service.promotions(req.auth!.userId));}catch(e){next(e);}});
 router.get("/analytics",async(req,res,next)=>{try{res.json(await service.analytics(req.auth!.userId));}catch(e){next(e);}});
 return router;
}
