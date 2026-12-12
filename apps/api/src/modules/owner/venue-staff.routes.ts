import {randomBytes} from "node:crypto";
import argon2 from "argon2";
import {Router} from "express";
import {z} from "zod";
import {venueStaffCreateSchema,venueStaffEditSchema,venueStaffActionSchema,venueStaffDtoSchema,type VenueStaffDto,type VenueStaffEdit,type VenueStaffPermission} from "@leaguekick/contracts";
import type {Database} from "@leaguekick/database";
import {auditLogs,roleSubscriptions,sessions,userRoles,users,venues,venueSubscriptions,venueStaffMemberships} from "@leaguekick/database";
import {and,asc,eq,gt,ne,sql} from "drizzle-orm";
import {errors} from "../../lib/errors.js";
import {requireAuth,requireRole} from "../../middleware/auth.js";
import type {TokenService} from "../auth/token.service.js";
import {hasPremiumWriteAccess} from "../billing/entitlement.js";

const expiryMs=7*24*60*60*1000;
const maxStaff=50;
type Tx=Parameters<Parameters<Database["transaction"]>[0]>[0];
const fields={member:venueStaffMemberships,displayName:users.displayName,username:users.username,accountStatus:users.status};
function dto(row:{member:typeof venueStaffMemberships.$inferSelect;displayName:string;username:string|null;accountStatus:typeof users.$inferSelect.status}):VenueStaffDto{
 const m=row.member;
 return venueStaffDtoSchema.parse({userId:m.userId,displayName:row.displayName,username:row.username,status:row.accountStatus==="SUSPENDED"&&m.status==="ACTIVE"?"SUSPENDED":m.status,permissions:m.permissions,mustChangeCredentials:m.mustChangeCredentials,credentialExpiresAt:m.credentialExpiresAt?.toISOString()??null,credentialsChangedAt:m.credentialsChangedAt?.toISOString()??null,createdAt:m.createdAt.toISOString(),updatedAt:m.updatedAt.toISOString()});
}
async function issue(now:Date){
 const username="s"+randomBytes(5).toString("hex"),password="A9!"+randomBytes(24).toString("base64url");
 return {username,password,passwordHash:await argon2.hash(password),expiresAt:new Date(now.getTime()+expiryMs)};
}
function uniqueViolation(error:unknown,depth=0):boolean{
 if(depth>4||!error||typeof error!=="object")return false;
 const e=error as {code?:string;cause?:unknown};return e.code==="23505"||uniqueViolation(e.cause,depth+1);
}
export class VenueStaffService{
 constructor(private readonly db:Database){}
 private async scope(tx:Tx,actor:string,now:Date,write=false){
  const [account]=await tx.select({status:users.status}).from(users).where(eq(users.id,actor)).for("update").limit(1);
  const [grant]=await tx.select({id:userRoles.userId}).from(userRoles).innerJoin(roleSubscriptions,and(eq(roleSubscriptions.userId,userRoles.userId),eq(roleSubscriptions.role,userRoles.role))).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"VENUE_OWNER"),eq(roleSubscriptions.status,"ACTIVE"),gt(roleSubscriptions.activeUntil,now))).for("share").limit(1);
  if(account?.status!=="ACTIVE"||!grant)throw errors.forbidden("VENUE_OWNER_REQUIRED","An active venue owner account is required.");
  const [venue]=await tx.select().from(venues).where(eq(venues.ownerUserId,actor)).for("update").limit(1);
  if(!venue||!venue.setupCompletedAt)throw errors.forbidden("VENUE_REQUIRED","Complete venue setup first.");
  const [subscription]=await tx.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId,venue.id)).for("share").limit(1);
  const canManage=venue.status==="ACTIVE"&&hasPremiumWriteAccess(subscription,now);
  if(write&&!canManage)throw errors.forbidden("VENUE_SUBSCRIPTION_REQUIRED","An active venue subscription is required.");
  return {venueId:venue.id,canManage};
 }
 private async target(tx:Tx,venueId:string,id:string,expected?:string){
  const [row]=await tx.select(fields).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).where(and(eq(venueStaffMemberships.venueId,venueId),eq(venueStaffMemberships.userId,id),ne(users.status,"DELETED"))).for("update").limit(1);
  if(!row)throw errors.forbidden("STAFF_ACCESS_DENIED","Staff account not available in your venue.");
  if(expected!==undefined&&row.member.updatedAt.toISOString()!==expected)throw errors.conflict("STAFF_CHANGED","Staff data changed. Refresh and try again.");
  return row;
 }
 private async audit(tx:Tx,actor:string,venueId:string,id:string,action:string,now:Date,permissions?:VenueStaffPermission[]){
  await tx.insert(auditLogs).values({actorUserId:actor,action,targetType:"VENUE_STAFF",targetId:id,metadata:{venueId,...(permissions?{permissions}:{})},createdAt:now});
 }
 async list(actor:string){
  return this.db.transaction(async tx=>{
   const scope=await this.scope(tx,actor,new Date());
   const rows=await tx.select(fields).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).where(and(eq(venueStaffMemberships.venueId,scope.venueId),ne(users.status,"DELETED"))).orderBy(asc(venueStaffMemberships.createdAt),asc(venueStaffMemberships.userId)).limit(maxStaff);
   return {...scope,staff:rows.map(dto)};
  });
 }
 async create(actor:string,input:z.output<typeof venueStaffCreateSchema>){
  const now=new Date(),secret=await issue(now);
  try{return await this.db.transaction(async tx=>{
   const {venueId}=await this.scope(tx,actor,now,true);
   const [count]=await tx.select({n:sql<number>`count(*)::int`}).from(venueStaffMemberships).where(eq(venueStaffMemberships.venueId,venueId));
   if((count?.n??0)>=maxStaff)throw errors.conflict("STAFF_LIMIT","This venue has reached its staff account limit.");
   const [user]=await tx.insert(users).values({displayName:input.displayName,username:secret.username,usernameNormalized:secret.username,passwordHash:secret.passwordHash,preferredLanguage:input.preferredLanguage,status:"SUSPENDED",createdAt:now,updatedAt:now}).returning({id:users.id});
   if(!user)throw Error("Staff account insert failed");
   await tx.insert(userRoles).values({userId:user.id,role:"VENUE_STAFF"});
   await tx.insert(venueStaffMemberships).values({venueId,userId:user.id,createdByUserId:actor,status:"PENDING",permissions:input.permissions,mustChangeCredentials:true,credentialExpiresAt:secret.expiresAt,createdAt:now,updatedAt:now});
   await this.audit(tx,actor,venueId,user.id,"VENUE_STAFF_CREATED",now,input.permissions);
   return {staff:dto(await this.target(tx,venueId,user.id)),credentials:{username:secret.username,password:secret.password,expiresAt:secret.expiresAt.toISOString()}};
  });}catch(e){if(uniqueViolation(e))throw errors.conflict("STAFF_CREATE_RETRY","Could not allocate credentials. Retry.");throw e;}
 }
 async edit(actor:string,id:string,input:VenueStaffEdit){
  return this.db.transaction(async tx=>{
   const now=new Date(),{venueId}=await this.scope(tx,actor,now,true);
   const row=await this.target(tx,venueId,id,input.expectedUpdatedAt);
   const revision=new Date(Math.max(now.getTime(),row.member.updatedAt.getTime()+1));
   await tx.update(users).set({displayName:input.displayName,updatedAt:revision}).where(eq(users.id,id));
   await tx.update(venueStaffMemberships).set({permissions:input.permissions,updatedAt:revision}).where(and(eq(venueStaffMemberships.venueId,venueId),eq(venueStaffMemberships.userId,id)));
   await this.audit(tx,actor,venueId,id,"VENUE_STAFF_EDITED",revision,input.permissions);
   return {staff:dto(await this.target(tx,venueId,id))};
  });
 }
 async suspend(actor:string,id:string,expected:string){
  return this.db.transaction(async tx=>{
   const now=new Date(),{venueId}=await this.scope(tx,actor,now);
   const row=await this.target(tx,venueId,id,expected);
   const revision=new Date(Math.max(now.getTime(),row.member.updatedAt.getTime()+1));
   await tx.update(users).set({status:"SUSPENDED",sessionsRevokedAt:revision,updatedAt:revision}).where(eq(users.id,id));
   await tx.update(sessions).set({revokedAt:revision,lastSeenAt:revision}).where(eq(sessions.userId,id));
   await tx.update(venueStaffMemberships).set({status:"SUSPENDED",mustChangeCredentials:true,credentialExpiresAt:null,updatedAt:revision}).where(and(eq(venueStaffMemberships.venueId,venueId),eq(venueStaffMemberships.userId,id)));
   await this.audit(tx,actor,venueId,id,"VENUE_STAFF_SUSPENDED",revision);
   return {staff:dto(await this.target(tx,venueId,id))};
  });
 }
 async reset(actor:string,id:string,expected:string){
  const now=new Date(),secret=await issue(now);
  try{return await this.db.transaction(async tx=>{
   const {venueId}=await this.scope(tx,actor,now,true),row=await this.target(tx,venueId,id,expected);
   const revision=new Date(Math.max(now.getTime(),row.member.updatedAt.getTime()+1));
   await tx.update(users).set({username:secret.username,usernameNormalized:secret.username,passwordHash:secret.passwordHash,status:"SUSPENDED",sessionsRevokedAt:revision,updatedAt:revision}).where(eq(users.id,id));
   await tx.update(sessions).set({revokedAt:revision,lastSeenAt:revision}).where(eq(sessions.userId,id));
   await tx.update(venueStaffMemberships).set({status:"PENDING",mustChangeCredentials:true,credentialExpiresAt:secret.expiresAt,credentialsChangedAt:null,updatedAt:revision}).where(and(eq(venueStaffMemberships.venueId,venueId),eq(venueStaffMemberships.userId,id)));
   await this.audit(tx,actor,venueId,id,"VENUE_STAFF_CREDENTIALS_RESET",revision);
   return {staff:dto(await this.target(tx,venueId,id)),credentials:{username:secret.username,password:secret.password,expiresAt:secret.expiresAt.toISOString()}};
  });}catch(e){if(uniqueViolation(e))throw errors.conflict("STAFF_CREATE_RETRY","Could not allocate credentials. Retry.");throw e;}
 }
}
export function createVenueStaffRouter(service:VenueStaffService,tokens:TokenService){
 const router=Router();
 router.use((_req,res,next)=>{res.set("Cache-Control","no-store, private");next();},requireAuth(tokens),requireRole("VENUE_OWNER"));
 const id=z.string().uuid();
 router.get("/",async(req,res,next)=>{try{res.json(await service.list(req.auth!.userId));}catch(e){next(e);}});
 router.post("/",async(req,res,next)=>{try{res.status(201).json(await service.create(req.auth!.userId,venueStaffCreateSchema.parse(req.body)));}catch(e){next(e);}});
 router.patch("/:id",async(req,res,next)=>{try{res.json(await service.edit(req.auth!.userId,id.parse(req.params.id),venueStaffEditSchema.parse(req.body)));}catch(e){next(e);}});
 router.post("/:id/suspend",async(req,res,next)=>{try{res.json(await service.suspend(req.auth!.userId,id.parse(req.params.id),venueStaffActionSchema.parse(req.body).expectedUpdatedAt));}catch(e){next(e);}});
 router.post("/:id/reset",async(req,res,next)=>{try{res.json(await service.reset(req.auth!.userId,id.parse(req.params.id),venueStaffActionSchema.parse(req.body).expectedUpdatedAt));}catch(e){next(e);}});
 return router;
}
