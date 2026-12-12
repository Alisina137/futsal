import argon2 from "argon2";
import {randomUUID} from "node:crypto";
import {DrizzleBookingRepository} from "../booking/booking.repository.js";
import {BookingService} from "../booking/booking.service.js";
import {DrizzleTimetableRepository} from "../timetable/timetable.repository.js";
import {TimetableService} from "../timetable/timetable.service.js";
import {DrizzleMarketingRepository} from "../marketing/marketing.repository.js";
import {MarketingService} from "../marketing/marketing.service.js";
import type {NotificationPublisher} from "../notifications/notification.types.js";
import {manualBookingRequestSchema,venueBlockRequestSchema,attendanceUpdateSchema,promotionCreateRequestSchema,staffPaymentRequestSchema,staffReservationActionSchema,dateOnlySchema,type ManualBookingRequest,type VenueBlockRequest,type AttendanceUpdate,type PromotionCreateRequest,type StaffPaymentRequest,type StaffReservationAction} from "@leaguekick/contracts";
import {bookingPaymentReceipts,venueAreas,bookingSeriesEntries,bookingSeries} from "@leaguekick/database";
import {asc} from "drizzle-orm";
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
 constructor(private readonly db:Database,private readonly notifications?:NotificationPublisher){}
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
 async withPermission<T>(actor:string,permission:VenueStaffPermission|readonly VenueStaffPermission[]|null,operation:(tx:Tx,scope:{venueId:string;venueName:string;ownerId:string;permissions:VenueStaffPermission[]})=>Promise<T>){
  return this.db.transaction(async tx=>{
   const [initial]=await tx.select({venueId:venueStaffMemberships.venueId,ownerId:venues.ownerUserId}).from(venueStaffMemberships).innerJoin(venues,eq(venues.id,venueStaffMemberships.venueId)).where(eq(venueStaffMemberships.userId,actor)).limit(1);
   if(!initial)throw unavailable();
   const venue=await this.ownerScope(tx,initial.ownerId,initial.venueId,new Date());
   const [row]=await tx.select({member:venueStaffMemberships,status:users.status}).from(venueStaffMemberships).innerJoin(users,eq(users.id,venueStaffMemberships.userId)).where(and(eq(venueStaffMemberships.userId,actor),eq(venueStaffMemberships.venueId,venue.id))).for("share").limit(1);
   const [role]=await tx.select({id:userRoles.userId}).from(userRoles).where(and(eq(userRoles.userId,actor),eq(userRoles.role,"VENUE_STAFF"))).for("share").limit(1);
   if(!row||!role||row.status!=="ACTIVE"||row.member.status!=="ACTIVE"||row.member.mustChangeCredentials)throw unavailable();
   const permissions=venueStaffPermissionsSchema.parse(row.member.permissions);
   if(permission&&!(typeof permission==='string'?[permission]:permission).some(p=>permissions.includes(p)))throw errors.forbidden("STAFF_PERMISSION_DENIED","Your venue owner has not assigned this permission.");
   return operation(tx,{venueId:venue.id,venueName:venue.name,ownerId:initial.ownerId,permissions});
  });
 }
 access(actor:string){return this.withPermission(actor,null,async(_tx,{ownerId:_owner,...scope})=>scope);}
 reservations(actor:string){return this.withPermission(actor,"VIEW_RESERVATIONS",async(tx,scope)=>({reservations:await tx.select({id:bookings.id,startsAt:bookings.startsAt,endsAt:bookings.endsAt,status:bookings.status,areaId:bookings.areaId}).from(bookings).where(eq(bookings.venueId,scope.venueId)).orderBy(desc(bookings.startsAt)).limit(100)}));}
 slots(actor:string){return this.withPermission(actor,"MANAGE_SLOTS",async(tx,scope)=>({blocks:await tx.select({id:venueBlocks.id,areaId:venueBlocks.areaId,areaName:venueAreas.name,startsAt:venueBlocks.startsAt,endsAt:venueBlocks.endsAt,reason:venueBlocks.reason}).from(venueBlocks).innerJoin(venueAreas,eq(venueBlocks.areaId,venueAreas.id)).where(and(eq(venueBlocks.venueId,scope.venueId),gt(venueBlocks.endsAt,new Date()))).orderBy(asc(venueBlocks.startsAt)).limit(100)}));}
 promotions(actor:string){return this.withPermission(actor,"MANAGE_PROMOTIONS",async(tx,scope)=>({promotions:(await new DrizzleMarketingRepository(tx as unknown as Database).listOwnerPromotions(scope.ownerId)).slice(0,100)}));}
 private booking(db:Database,notify=false){return new BookingService(new DrizzleBookingRepository(db),undefined,notify?this.notifications:undefined,new TimetableService(new DrizzleTimetableRepository(db)));}
 private marketing(db:Database){return new MarketingService(new DrizzleMarketingRepository(db),this.booking(db));}
 private async event(tx:Tx,actor:string,venueId:string,action:string,id:string,kind:string){await tx.insert(auditLogs).values({actorUserId:actor,action,targetType:kind,targetId:id,metadata:{venueId},createdAt:new Date()});}
 workItems(actor:string){return this.withPermission(actor,["VIEW_RESERVATIONS","MANAGE_RESERVATIONS","CHECK_IN_CUSTOMERS","VIEW_PAYMENTS","RECORD_PAYMENTS"],async(tx,scope)=>({items:await tx.select({id:bookings.id,areaId:bookings.areaId,areaName:venueAreas.name,startsAt:bookings.startsAt,endsAt:bookings.endsAt,status:bookings.status}).from(bookings).innerJoin(venueAreas,eq(bookings.areaId,venueAreas.id)).where(eq(bookings.venueId,scope.venueId)).orderBy(desc(bookings.startsAt)).limit(100)}));}
 availability(actor:string,date:string){return this.withPermission(actor,["CREATE_RESERVATIONS","MANAGE_SLOTS","MANAGE_PROMOTIONS"],async(tx,scope)=>this.booking(tx as unknown as Database).getAvailability(scope.venueId,date));}
 createReservation(actor:string,input:ManualBookingRequest){return this.withPermission(actor,"CREATE_RESERVATIONS",async(tx,scope)=>{
  const {priceAfn:_price,...safe}=input;
  const result=await this.booking(tx as unknown as Database).createManualBooking(scope.ownerId,safe,actor);
  await this.event(tx,actor,scope.venueId,"STAFF_RESERVATION_CREATED",result.id,"BOOKING");return {id:result.id};
 });}
 async reservationAction(actor:string,id:string,input:StaffReservationAction){
  const result=await this.withPermission(actor,"MANAGE_RESERVATIONS",async(tx,scope)=>{
   const [series]=await tx.select({id:bookingSeries.id,areaId:bookingSeries.areaId}).from(bookingSeriesEntries).innerJoin(bookingSeries,eq(bookingSeriesEntries.seriesId,bookingSeries.id)).where(and(eq(bookingSeriesEntries.bookingId,id),eq(bookingSeries.venueId,scope.venueId))).for("update",{of:bookingSeries}).limit(1);
   if(series)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${series.areaId}))`);
   const [row]=await tx.select({status:bookings.status,startsAt:bookings.startsAt}).from(bookings).where(and(eq(bookings.id,id),eq(bookings.venueId,scope.venueId))).for("update").limit(1);
   if(!row)throw unavailable();
   if(row.status!==input.expectedStatus||row.startsAt<=new Date())throw errors.conflict("BOOKING_CHANGED","Review the current reservation before changing it.");
   if(input.action==="APPROVE"&&row.status!=="PENDING")throw errors.conflict("BOOKING_NOT_PENDING","Only pending bookings may be approved.");
   if(input.action==="CANCEL"){
    const [paid]=await tx.select({id:bookingPaymentReceipts.id}).from(bookingPaymentReceipts).where(eq(bookingPaymentReceipts.bookingId,id)).limit(1);
    if(paid)throw errors.conflict("PAYMENT_RECONCILIATION_REQUIRED","Ask the venue owner to reconcile the recorded payment before cancellation.");
   }
   const service=this.booking(tx as unknown as Database);
   const booking=input.action==="APPROVE"?await service.confirmOwnerBooking(scope.ownerId,id,actor):await service.cancelOwnerBooking(scope.ownerId,id,input.reason,actor);
   await this.event(tx,actor,scope.venueId,"STAFF_RESERVATION_"+input.action,id,"BOOKING");return booking;
  });
  try{if(result.playerUserId){if(input.action==="APPROVE")await this.notifications?.bookingConfirmed({userId:result.playerUserId,bookingId:id,venueName:result.venueName,startsAt:result.startsAt});else await this.notifications?.bookingCancelled({userId:result.playerUserId,bookingId:id,venueName:result.venueName});}
  }catch{/* committed */}
  if(input.action==="CANCEL")await this.booking(this.db,true).announceReopenedSlot(result);
  return {id:result.id,status:result.status};
 }
 attendance(actor:string,id:string){return this.withPermission(actor,"CHECK_IN_CUSTOMERS",async(tx,scope)=>{
  const {state,revision,allowed,correctionTargets}=await this.booking(tx as unknown as Database).ownerAttendance(scope.ownerId,id);
  return {state,revision,allowed,correctionTargets};
 });}
 changeAttendance(actor:string,id:string,input:AttendanceUpdate){return this.withPermission(actor,"CHECK_IN_CUSTOMERS",async(tx,scope)=>{
  const {state,revision,allowed,correctionTargets}=await this.booking(tx as unknown as Database).updateOwnerAttendance(scope.ownerId,id,input,actor);
  await this.event(tx,actor,scope.venueId,"STAFF_ATTENDANCE_UPDATED",id,"BOOKING");return {state,revision,allowed,correctionTargets};
 });}
 createSlotBlock(actor:string,input:VenueBlockRequest){return this.withPermission(actor,"MANAGE_SLOTS",async(tx,scope)=>{
  const result=await this.booking(tx as unknown as Database).createBlock(scope.ownerId,input,actor);
  await this.event(tx,actor,scope.venueId,"STAFF_BLOCK_CREATED",result.id,"VENUE_BLOCK");return result;
 });}
 deleteSlotBlock(actor:string,id:string){return this.withPermission(actor,"MANAGE_SLOTS",async(tx,scope)=>{
  await this.booking(tx as unknown as Database).deleteBlock(scope.ownerId,id);
  await this.event(tx,actor,scope.venueId,"STAFF_BLOCK_REMOVED",id,"VENUE_BLOCK");
 });}
 async createPromotion(actor:string,input:PromotionCreateRequest){
  const promotion=await this.withPermission(actor,"MANAGE_PROMOTIONS",async(tx,scope)=>{
   const result=await this.marketing(tx as unknown as Database).createPromotion(scope.ownerId,input,actor);
   await this.event(tx,actor,scope.venueId,"STAFF_PROMOTION_CREATED",result.id,"VENUE_PROMOTION");return result;
  });
  if(input.notifyFollowers)try{await this.notifications?.promotionPublished({venueId:promotion.venueId,promotionId:promotion.id,venueName:promotion.venueName,title:promotion.title,followerUserIds:await new DrizzleMarketingRepository(this.db).listFollowerUserIds(promotion.venueId)});}catch{/* committed */}
  return promotion;
 }
 closePromotion(actor:string,id:string){return this.withPermission(actor,"MANAGE_PROMOTIONS",async(tx,scope)=>{
  const result=await this.marketing(tx as unknown as Database).closePromotion(scope.ownerId,id);
  await this.event(tx,actor,scope.venueId,"STAFF_PROMOTION_CLOSED",id,"VENUE_PROMOTION");return result;
 });}
 async paymentSummary(tx:Tx,venueId:string,id:string){
  const [booking]=await tx.select({id:bookings.id,priceAfn:bookings.priceAfn}).from(bookings).where(and(eq(bookings.id,id),eq(bookings.venueId,venueId))).limit(1);
  if(!booking)throw unavailable();
  const receipts=await tx.select({id:bookingPaymentReceipts.id,bookingId:bookingPaymentReceipts.bookingId,amountAfn:bookingPaymentReceipts.amountAfn,method:bookingPaymentReceipts.method,recordedByUserId:bookingPaymentReceipts.recordedByUserId,recordedAt:bookingPaymentReceipts.recordedAt}).from(bookingPaymentReceipts).where(eq(bookingPaymentReceipts.bookingId,id)).orderBy(asc(bookingPaymentReceipts.recordedAt),asc(bookingPaymentReceipts.id));
  return {bookingId:id,priceAfn:booking.priceAfn,receivedAfn:receipts.reduce((n,r)=>n+r.amountAfn,0),receipts};
 }
 payments(actor:string,id:string){return this.withPermission(actor,"VIEW_PAYMENTS",(tx,scope)=>this.paymentSummary(tx,scope.venueId,id));}
 paymentKey(actor:string,id:string){return this.withPermission(actor,"RECORD_PAYMENTS",async(tx,scope)=>{
  const [booking]=await tx.select({id:bookings.id}).from(bookings).where(and(eq(bookings.id,id),eq(bookings.venueId,scope.venueId),eq(bookings.status,"CONFIRMED"))).limit(1);
  if(!booking)throw unavailable();return {requestId:randomUUID()};
 });}
 recordPayment(actor:string,id:string,input:StaffPaymentRequest){return this.withPermission(actor,"RECORD_PAYMENTS",async(tx,scope)=>{
  const [booking]=await tx.select({priceAfn:bookings.priceAfn,status:bookings.status}).from(bookings).where(and(eq(bookings.id,id),eq(bookings.venueId,scope.venueId))).for("update").limit(1);
  if(!booking)throw unavailable();
  const [prior]=await tx.select().from(bookingPaymentReceipts).where(and(eq(bookingPaymentReceipts.bookingId,id),eq(bookingPaymentReceipts.requestId,input.requestId))).limit(1);
  if(prior){if(prior.amountAfn!==input.amountAfn||prior.method!==input.method||prior.recordedByUserId!==actor)throw errors.conflict("PAYMENT_KEY_REUSED","This request has already been used.");return {id:prior.id};}
  if(booking.status!=="CONFIRMED")throw errors.conflict("PAYMENT_BOOKING_INVALID","Only confirmed bookings can receive payments.");
  const summary=await this.paymentSummary(tx,scope.venueId,id);
  if(summary.receivedAfn+input.amountAfn>booking.priceAfn)throw errors.conflict("PAYMENT_EXCEEDS_BALANCE","Payment exceeds the unpaid booking amount.");
  const [receipt]=await tx.insert(bookingPaymentReceipts).values({bookingId:id,amountAfn:input.amountAfn,method:input.method,requestId:input.requestId,recordedByUserId:actor}).returning({id:bookingPaymentReceipts.id});
  if(!receipt)throw Error("Receipt insert failed");
  await this.event(tx,actor,scope.venueId,"STAFF_PAYMENT_RECORDED",receipt.id,"BOOKING_PAYMENT");return receipt;
 });}
 ownerPayments(actor:string,id:string){return this.db.transaction(async tx=>{
  const [venue]=await tx.select({id:venues.id}).from(venues).where(eq(venues.ownerUserId,actor)).limit(1);
  if(!venue)throw unavailable();
  await this.ownerScope(tx,actor,venue.id,new Date());
  return this.paymentSummary(tx,venue.id,id);
 });}
 analytics(actor:string){return this.withPermission(actor,"VIEW_ANALYTICS",async(tx,scope)=>({counts:await tx.select({status:bookings.status,count:sql<number>`count(*)::int`}).from(bookings).where(eq(bookings.venueId,scope.venueId)).groupBy(bookings.status)}));}
}
export function createStaffWorkspaceRouter(service:StaffAccessService,tokens:TokenService){
 const router=Router();
 router.use((_req,res,next)=>{res.set("Cache-Control","no-store, private");next();},requireAuth(tokens),requireRole("VENUE_STAFF"));
 router.get("/access",async(req,res,next)=>{try{res.json(await service.access(req.auth!.userId));}catch(e){next(e);}});
 router.get("/reservations",async(req,res,next)=>{try{res.json(await service.reservations(req.auth!.userId));}catch(e){next(e);}});
 router.get("/slots",async(req,res,next)=>{try{res.json(await service.slots(req.auth!.userId));}catch(e){next(e);}});
 router.get("/promotions",async(req,res,next)=>{try{res.json(await service.promotions(req.auth!.userId));}catch(e){next(e);}});
 const id=z.string().uuid();
 router.get("/work-items",async(req,res,next)=>{try{res.json(await service.workItems(req.auth!.userId));}catch(e){next(e);}});
 router.get("/availability",async(req,res,next)=>{try{res.json(await service.availability(req.auth!.userId,dateOnlySchema.parse(req.query.date)));}catch(e){next(e);}});
 router.post("/reservations",async(req,res,next)=>{try{res.status(201).json(await service.createReservation(req.auth!.userId,manualBookingRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.post("/reservations/:id/action",async(req,res,next)=>{try{res.json(await service.reservationAction(req.auth!.userId,id.parse(req.params.id),staffReservationActionSchema.parse(req.body)));}catch(e){next(e);}});
 router.get("/reservations/:id/attendance",async(req,res,next)=>{try{res.json(await service.attendance(req.auth!.userId,id.parse(req.params.id)));}catch(e){next(e);}});
 router.post("/reservations/:id/attendance",async(req,res,next)=>{try{res.json(await service.changeAttendance(req.auth!.userId,id.parse(req.params.id),attendanceUpdateSchema.parse(req.body)));}catch(e){next(e);}});
 router.post("/slots",async(req,res,next)=>{try{res.status(201).json(await service.createSlotBlock(req.auth!.userId,venueBlockRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.delete("/slots/:id",async(req,res,next)=>{try{await service.deleteSlotBlock(req.auth!.userId,id.parse(req.params.id));res.status(204).send();}catch(e){next(e);}});
 router.post("/promotions",async(req,res,next)=>{try{res.status(201).json(await service.createPromotion(req.auth!.userId,promotionCreateRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.post("/promotions/:id/close",async(req,res,next)=>{try{res.json(await service.closePromotion(req.auth!.userId,id.parse(req.params.id)));}catch(e){next(e);}});
 router.get("/reservations/:id/payments",async(req,res,next)=>{try{res.json(await service.payments(req.auth!.userId,id.parse(req.params.id)));}catch(e){next(e);}});
 router.get("/reservations/:id/payment-key",async(req,res,next)=>{try{res.json(await service.paymentKey(req.auth!.userId,id.parse(req.params.id)));}catch(e){next(e);}});
 router.post("/reservations/:id/payments",async(req,res,next)=>{try{res.status(201).json(await service.recordPayment(req.auth!.userId,id.parse(req.params.id),staffPaymentRequestSchema.parse(req.body)));}catch(e){next(e);}});
 router.get("/analytics",async(req,res,next)=>{try{res.json(await service.analytics(req.auth!.userId));}catch(e){next(e);}});
 return router;
}
