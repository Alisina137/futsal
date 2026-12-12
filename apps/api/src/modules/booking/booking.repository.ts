import type { BookingDto, VenueOpeningHourInput } from "@leaguekick/contracts";
import type { Database } from "@leaguekick/database";
import {
  bookings,
  bookingAttendanceEvents,
  bookingSeries,
  bookingSeriesEntries,
  competitionMatches,
  users,
  venueAreas,
  venueBlocks,
  venueOpeningHours,
  venuePromotions,
  socialFollows,
  venueReviews,venueReviewDetails,
  venueSavedTimes,
  venueSlotWatches,
  venueSubscriptions,
  venues,
} from "@leaguekick/database";
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import {nextAttendanceEvent,type AttendanceWrite} from "./attendance.js";
import { AppError, errors } from "../../lib/errors.js";
import { recheckPublishedSchedule,DrizzleTimetableRepository } from "../timetable/timetable.repository.js";
import {TimetableService} from "../timetable/timetable.service.js";
import {BookingService} from "./booking.service.js";
import type {
  BookingRepository,
  BookingVenueRecord,
  CreateBookingRecordInput,
  CreateBookingSeriesInput,
  BookingSeriesRecord,
  OccupancyRecord,
  OwnerBookingDirectoryFilters,
} from "./booking.types.js";

type DbBookingProjection = {
  id: string;
  seriesId:string|null;
  venueId: string;
  venueName: string;
  areaId: string;
  areaName: string;
  playerUserId: string | null;
  source: "ONLINE" | "MANUAL";
  status: "PENDING" | "CONFIRMED" | "CANCELLED";
  startsAt: Date;
  endsAt: Date;
  priceAfn: number;
  currency: string;
  customerName: string | null;
  customerPhone: string | null;
  playerName: string | null;
  playerPhone: string | null;
  note: string | null;
  cancellationPolicySnapshot: string;
  cancelledAt: Date | null;
  cancellationReason: string | null;
};

function bookingDto(row: DbBookingProjection): BookingDto {
  return {
    id: row.id,
    seriesId:row.seriesId,
    venueId: row.venueId,
    venueName: row.venueName,
    areaId: row.areaId,
    areaName: row.areaName,
    playerUserId: row.playerUserId,
    source: row.source,
    status: row.status,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    priceAfn: row.priceAfn,
    currency: "AFN",
    customerName: row.customerName ?? row.playerName,
    customerPhone: row.customerPhone ?? row.playerPhone,
    note: row.note,
    cancellationPolicySnapshot: row.cancellationPolicySnapshot,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancellationReason: row.cancellationReason,
  };
}

function mapHour(row: typeof venueOpeningHours.$inferSelect): VenueOpeningHourInput {
  return {
    dayOfWeek: row.dayOfWeek,
    isClosed: row.isClosed,
    opensAt: row.opensAt ? row.opensAt.slice(0, 5) : null,
    closesAt: row.closesAt ? row.closesAt.slice(0, 5) : null,
  };
}

import {customerDirectory,customerDetail} from "./owner-customers.js";

export class DrizzleBookingRepository implements BookingRepository {
  constructor(private readonly db: Database) {}
  ownerCustomerDirectory(ownerUserId:string,venueId:string,query:import("@leaguekick/contracts").OwnerCustomerQuery,now:Date){return customerDirectory(this.db,ownerUserId,venueId,query,now);}
  ownerCustomerDetail(ownerUserId:string,venueId:string,kind:import("@leaguekick/contracts").OwnerCustomerKind,id:string,query:import("@leaguekick/contracts").OwnerCustomerHistoryQuery,now:Date){return customerDetail(this.db,ownerUserId,venueId,kind,id,query,now);}

  async ensureAttendanceReady(){
    const result=await this.db.execute(sql`select to_regclass('public.booking_attendance_events') is not null as ready`);
    if(result.rows[0]?.ready!==true)throw new AppError(503,"ATTENDANCE_NOT_READY","Attendance is not enabled yet.");
  }
  async attendanceHistory(bookingId:string){
    const rows=await this.db.select().from(bookingAttendanceEvents).where(eq(bookingAttendanceEvents.bookingId,bookingId)).orderBy(asc(bookingAttendanceEvents.revision));
    return rows.map(({bookingId:_,recordedAt,...row})=>({...row,recordedAt:recordedAt.toISOString()}));
  }
  async recordAttendance(input:AttendanceWrite){
    await this.ensureAttendanceReady();
    await this.db.transaction(async tx=>{
      // The same booking row is locked by approval/cancellation updates.
      const [booking]=await tx.select().from(bookings).where(and(eq(bookings.id,input.bookingId),eq(bookings.venueId,input.venueId))).for("update");
      if(!booking)throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this booking.");
      const rows=await tx.select().from(bookingAttendanceEvents).where(eq(bookingAttendanceEvents.bookingId,input.bookingId)).orderBy(asc(bookingAttendanceEvents.revision));
      const history=rows.map(({bookingId:_,recordedAt,...row})=>({...row,recordedAt:recordedAt.toISOString()}));
      const event=nextAttendanceEvent(booking,history,input);
      await tx.insert(bookingAttendanceEvents).values({...event,bookingId:booking.id,recordedAt:new Date(event.recordedAt)});
    });
  }


  async listReviewedBookingIds(userId:string,venueId:string){
    const rows=await this.db.select({bookingId:venueReviews.bookingId}).from(venueReviews)
      .where(and(eq(venueReviews.userId,userId),eq(venueReviews.venueId,venueId)));
    return rows.map(row=>row.bookingId);
  }
  async reviewDetailsReady(){
    const result=await this.db.execute(sql`select to_regclass('public.venue_review_details') is not null as ready`);
    return result.rows[0]?.ready===true;
  }
  private reviewDto(row:typeof venueReviews.$inferSelect,detail?:typeof venueReviewDetails.$inferSelect|null){
    return {id:row.id,venueId:row.venueId,rating:row.rating,body:row.body,createdAt:row.createdAt.toISOString(),verified:true as const,
      editedAt:detail?.editedAt?.toISOString()??null,
      ownerReply:detail?.ownerReply&&detail.replyUpdatedAt?{body:detail.ownerReply,updatedAt:detail.replyUpdatedAt.toISOString()}:null};
  }
  async myReviewDetails(userId:string,venueId:string){
    const ready=await this.reviewDetailsReady();
    const rows=ready?await this.db.select({review:venueReviews,detail:venueReviewDetails}).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(and(eq(venueReviews.userId,userId),eq(venueReviews.venueId,venueId))):[];
    const excluded=await this.db.execute(sql`select b.id from bookings b join lateral (select state from booking_attendance_events e where e.booking_id=b.id order by revision desc limit 1) a on true where b.player_user_id=${userId} and b.venue_id=${venueId} and a.state='NO_SHOW'`);
    return {myReviews:rows.map(({review,detail})=>({...this.reviewDto(review,detail),bookingId:review.bookingId,hidden:Boolean(detail?.hiddenAt)})),ineligibleBookingIds:excluded.rows.map(row=>String(row.id))};
  }
  async listVerifiedReviews(venueId:string,limit:number,page=1,sort:import("@leaguekick/contracts").VenueReviewSort="recent",filter:{rating?:number;unanswered?:boolean;owner?:boolean;now?:Date}={}){
    if(await this.reviewDetailsReady()){
      const visible=and(eq(venueReviews.venueId,venueId),isNull(venueReviewDetails.hiddenAt));
      const match=and(visible,filter.rating?eq(venueReviews.rating,filter.rating):undefined,filter.unanswered?isNull(venueReviewDetails.ownerReply):undefined);
      const order=sort==="highest"?[desc(venueReviews.rating),desc(venueReviews.createdAt),desc(venueReviews.id)]:sort==="lowest"?[asc(venueReviews.rating),desc(venueReviews.createdAt),desc(venueReviews.id)]:[desc(venueReviews.createdAt),desc(venueReviews.id)];
      const now=filter.now??new Date(), recent=new Date(now.getTime()-30*86400000), previous=new Date(now.getTime()-60*86400000);
      const [summary,stars,rows,filtered]=await Promise.all([
        this.db.select({average:sql<number>`coalesce(avg(${venueReviews.rating}),0)::float8`,total:sql<number>`count(*)::int`,
          replied:sql<number>`count(*) filter(where ${venueReviewDetails.ownerReply} is not null)::int`,
          recentCount:sql<number>`count(*) filter(where ${venueReviews.createdAt} >= ${recent} and ${venueReviews.createdAt} <= ${now})::int`,
          recentAverage:sql<number|null>`avg(${venueReviews.rating}) filter(where ${venueReviews.createdAt} >= ${recent} and ${venueReviews.createdAt} <= ${now})::float8`,
          previousCount:sql<number>`count(*) filter(where ${venueReviews.createdAt} >= ${previous} and ${venueReviews.createdAt} < ${recent})::int`,
          previousAverage:sql<number|null>`avg(${venueReviews.rating}) filter(where ${venueReviews.createdAt} >= ${previous} and ${venueReviews.createdAt} < ${recent})::float8`,
        }).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(visible).then(r=>r[0]),
        this.db.select({rating:venueReviews.rating,total:sql<number>`count(*)::int`}).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(visible).groupBy(venueReviews.rating),
        this.db.select({review:venueReviews,detail:venueReviewDetails}).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(match).orderBy(...order).limit(limit).offset((page-1)*limit),
        this.db.select({total:sql<number>`count(*)::int`}).from(venueReviews).leftJoin(venueReviewDetails,eq(venueReviewDetails.reviewId,venueReviews.id)).where(match).then(r=>r[0]),
      ]);
      const total=Number(summary?.total??0),replied=Number(summary?.replied??0);
      return {averageRating:Number(summary?.average??0),reviewCount:total,ratingCounts:[1,2,3,4,5].map(n=>Number(stars.find(s=>s.rating===n)?.total??0)),page,hasMore:page*limit<Number(filtered?.total??0),reviews:rows.map(r=>this.reviewDto(r.review,r.detail)),
        ...(filter.owner?{reputation:{replied,unanswered:total-replied,recentCount:Number(summary?.recentCount??0),recentAverage:summary?.recentAverage??null,previousCount:Number(summary?.previousCount??0),previousAverage:summary?.previousAverage??null}}:{})};
    }
    if(filter.owner||filter.rating||filter.unanswered)throw new AppError(503,"REVIEWS_NOT_READY","Review upgrades are not enabled yet.");
    const [summary,stars,reviews]=await Promise.all([
      this.db.select({
        average:sql<number>`coalesce(avg(${venueReviews.rating}),0)::float8`,
        total:sql<number>`count(*)::int`,
      }).from(venueReviews).where(eq(venueReviews.venueId,venueId)).then(rows=>rows[0]),
      this.db.select({rating:venueReviews.rating,total:sql<number>`count(*)::int`})
        .from(venueReviews).where(eq(venueReviews.venueId,venueId)).groupBy(venueReviews.rating),
      this.db.select().from(venueReviews).where(eq(venueReviews.venueId,venueId))
        .orderBy(...(sort==="highest"
          ?[desc(venueReviews.rating),desc(venueReviews.createdAt),desc(venueReviews.id)]
          :sort==="lowest"
          ?[asc(venueReviews.rating),desc(venueReviews.createdAt),desc(venueReviews.id)]
          :[desc(venueReviews.createdAt),desc(venueReviews.id)]))
        .limit(limit).offset((page-1)*limit),
    ]);
    const count=Number(summary?.total??0);
    return {
      averageRating:Number(summary?.average??0),reviewCount:count,
      ratingCounts:[1,2,3,4,5].map(n=>Number(stars.find(row=>row.rating===n)?.total??0)),
      page,hasMore:page*limit<count,
      reviews:reviews.map(row=>({id:row.id,venueId:row.venueId,
        rating:row.rating,body:row.body,createdAt:row.createdAt.toISOString(),verified:true as const})),
    };
  }
  async createVerifiedReview(input:{venueId:string;bookingId:string;userId:string;
    rating:number;body:string;createdAt:Date}){
    const created=await this.db.transaction(async tx=>{
      const [b]=await tx.select().from(bookings).where(eq(bookings.id,input.bookingId)).for("update").limit(1);
      if(!b||b.venueId!==input.venueId||b.playerUserId!==input.userId||b.source!=="ONLINE"||b.status!=="CONFIRMED"||b.endsAt>input.createdAt)
        throw errors.forbidden("REVIEW_NOT_ELIGIBLE","Only an ended confirmed online booking is eligible.");
      const [attendance]=await tx.select({state:bookingAttendanceEvents.state}).from(bookingAttendanceEvents).where(eq(bookingAttendanceEvents.bookingId,b.id)).orderBy(desc(bookingAttendanceEvents.revision)).limit(1);
      if(attendance?.state==="NO_SHOW")throw errors.forbidden("REVIEW_NOT_ELIGIBLE","A recorded no-show is not eligible.");
      const [row]=await tx.insert(venueReviews).values(input).onConflictDoNothing({target:venueReviews.bookingId}).returning();
      return row;
    });
    if(!created)throw errors.badRequest("ALREADY_REVIEWED","This booking already has a review.");
    return {id:created.id,venueId:created.venueId,
      rating:created.rating,body:created.body,createdAt:created.createdAt.toISOString(),
      verified:true as const};
  }
  async editReview(userId:string,id:string,input:import("@leaguekick/contracts").VenueReviewEdit,now:Date){
    if(!await this.reviewDetailsReady())throw new AppError(503,"REVIEWS_NOT_READY","Review upgrades are not enabled yet.");
    return this.db.transaction(async tx=>{
      const [row]=await tx.select().from(venueReviews).where(and(eq(venueReviews.id,id),eq(venueReviews.userId,userId))).for("update").limit(1);
      if(!row)throw errors.forbidden("REVIEW_ACCESS_DENIED","You cannot edit this review.");
      const [b]=await tx.select().from(bookings).where(eq(bookings.id,row.bookingId)).for("update").limit(1);
      const [attendance]=await tx.select({state:bookingAttendanceEvents.state}).from(bookingAttendanceEvents).where(eq(bookingAttendanceEvents.bookingId,row.bookingId)).orderBy(desc(bookingAttendanceEvents.revision)).limit(1);
      if(!b||b.playerUserId!==userId||b.source!=="ONLINE"||b.status!=="CONFIRMED"||b.endsAt>now||attendance?.state==="NO_SHOW")throw errors.forbidden("REVIEW_NOT_ELIGIBLE","This reservation is not eligible.");
      const [detail]=await tx.select().from(venueReviewDetails).where(eq(venueReviewDetails.reviewId,id));
      if(detail?.hiddenAt)throw errors.forbidden("REVIEW_HIDDEN","A moderated review cannot be edited.");
      if((detail?.editedAt?.toISOString()??null)!==input.expectedEditedAt)throw errors.conflict("REVIEW_CHANGED","Review changed. Refresh before editing.");
      const at=new Date(Math.max(now.getTime(),(detail?.editedAt?.getTime()??0)+1));
      const [updated]=await tx.update(venueReviews).set({rating:input.rating,body:input.body}).where(eq(venueReviews.id,id)).returning();
      const [meta]=await tx.insert(venueReviewDetails).values({reviewId:id,editedAt:at}).onConflictDoUpdate({target:venueReviewDetails.reviewId,set:{editedAt:at}}).returning();
      return this.reviewDto(updated!,meta);
    });
  }
  async replyReview(ownerUserId:string,id:string,input:import("@leaguekick/contracts").VenueReviewReply,now:Date){
    if(!await this.reviewDetailsReady())throw new AppError(503,"REVIEWS_NOT_READY","Review upgrades are not enabled yet.");
    return this.db.transaction(async tx=>{
      const [row]=await tx.select({review:venueReviews,owner:venues.ownerUserId,status:venues.status}).from(venueReviews).innerJoin(venues,eq(venues.id,venueReviews.venueId)).where(eq(venueReviews.id,id)).for("update",{of:venueReviews}).limit(1);
      if(!row||row.owner!==ownerUserId||row.status==="SUSPENDED")throw errors.forbidden("REVIEW_ACCESS_DENIED","You cannot reply to this review.");
      const [detail]=await tx.select().from(venueReviewDetails).where(eq(venueReviewDetails.reviewId,id));
      if(detail?.hiddenAt)throw errors.forbidden("REVIEW_HIDDEN","A moderated review cannot receive replies.");
      if((detail?.replyUpdatedAt?.toISOString()??null)!==input.expectedReplyAt||(detail?.editedAt?.toISOString()??null)!==input.expectedEditedAt)throw errors.conflict("REVIEW_CHANGED","Review changed. Refresh before replying.");
      const at=new Date(Math.max(now.getTime(),(detail?.replyUpdatedAt?.getTime()??0)+1));
      const [meta]=await tx.insert(venueReviewDetails).values({reviewId:id,ownerReply:input.body,replyUpdatedAt:at}).onConflictDoUpdate({target:venueReviewDetails.reviewId,set:{ownerReply:input.body,replyUpdatedAt:at}}).returning();
      return this.reviewDto(row.review,meta);
    });
  }
  async getSavedVenueTime(userId:string,venueId:string){
    const [row]=await this.db.select({value:venueSavedTimes.preferredStart})
      .from(venueSavedTimes).where(and(eq(venueSavedTimes.userId,userId),
        eq(venueSavedTimes.venueId,venueId))).limit(1);
    return row?.value.slice(0,5)??null;
  }
  async setSavedVenueTime(userId:string,venueId:string,time:string|null,now:Date){
    if(time===null){
      await this.db.delete(venueSavedTimes).where(and(eq(venueSavedTimes.userId,userId),
        eq(venueSavedTimes.venueId,venueId)));
      return;
    }
    await this.db.insert(venueSavedTimes).values({userId,venueId,preferredStart:time,updatedAt:now})
      .onConflictDoUpdate({target:[venueSavedTimes.userId,venueSavedTimes.venueId],
        set:{preferredStart:time,updatedAt:now}});
  }
  private watchDto(row:typeof venueSlotWatches.$inferSelect){
    return {id:row.id,venueId:row.venueId,areaId:row.areaId,
      startsAt:row.startsAt.toISOString(),expiresAt:row.expiresAt.toISOString()};
  }
  async watchVenueSlot(input:{userId:string;venueId:string;areaId:string;startsAt:Date;expiresAt:Date}){
    const [row]=await this.db.insert(venueSlotWatches).values(input)
      .onConflictDoUpdate({target:[venueSlotWatches.userId,venueSlotWatches.areaId,venueSlotWatches.startsAt],
        set:{expiresAt:input.expiresAt}}).returning();
    if(!row)throw new Error("Could not create slot alert");
    return this.watchDto(row);
  }
  async listMyVenueSlotWatches(userId:string,venueId:string,now:Date){
    const rows=await this.db.select().from(venueSlotWatches).where(and(
      eq(venueSlotWatches.userId,userId),eq(venueSlotWatches.venueId,venueId),
      gt(venueSlotWatches.expiresAt,now))).orderBy(venueSlotWatches.startsAt).limit(100);
    return rows.map(row=>this.watchDto(row));
  }
  async listVenueSlotWatches(areaId:string,startsAt:Date,now:Date){
    const rows=await this.db.select().from(venueSlotWatches).where(and(
      eq(venueSlotWatches.areaId,areaId),eq(venueSlotWatches.startsAt,startsAt),
      gt(venueSlotWatches.expiresAt,now))).limit(200);
    return rows.map(row=>({...this.watchDto(row),userId:row.userId}));
  }
  async removeVenueSlotWatch(userId:string,watchId:string){
    const rows=await this.db.delete(venueSlotWatches).where(and(
      eq(venueSlotWatches.userId,userId),eq(venueSlotWatches.id,watchId)))
      .returning({id:venueSlotWatches.id});
    return rows.length>0;
  }

  async venueRatingAggregates(venueIds:string[]){
    const result=new Map<string,{averageRating:number;reviewCount:number}>();
    // Bounded batches; the only data exposed is counts and averages of verified reviews.
    for(let start=0;start<venueIds.length;start+=500){
      const rows=await this.db.select({venueId:venueReviews.venueId,
        averageRating:sql<number>`avg(${venueReviews.rating})::float8`,
        reviewCount:sql<number>`count(*)::int`}).from(venueReviews)
        .where(inArray(venueReviews.venueId,venueIds.slice(start,start+500))).groupBy(venueReviews.venueId);
      for(const row of rows)result.set(row.venueId,{averageRating:Number(row.averageRating),reviewCount:Number(row.reviewCount)});
    }
    return result;
  }

  async countVenueFollowers(){
    const rows=await this.db.select({venueId:socialFollows.entityId,
      followers:sql<number>`count(*)::integer`}).from(socialFollows)
      .where(eq(socialFollows.entityType,"VENUE")).groupBy(socialFollows.entityId);
    return new Map(rows.map(row=>[row.venueId,Number(row.followers)]));
  }

  private async hydrateVenue(row: typeof venues.$inferSelect): Promise<BookingVenueRecord> {
    const [areas, hours, subscriptionRows] = await Promise.all([
      this.db.select().from(venueAreas).where(and(
      eq(venueAreas.venueId, row.id),
      eq(venueAreas.active, true),
    )),
      this.db.select().from(venueOpeningHours).where(eq(venueOpeningHours.venueId, row.id)),
      this.db.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId, row.id)).limit(1),
    ]);
    const subscription = subscriptionRows[0];
    return {
      id: row.id,
      ownerUserId: row.ownerUserId,
      name: row.name,
      province: row.province,
      city: row.city,
      address: row.address,
      publicPhone: row.publicPhone,
      whatsappPhone: row.whatsappPhone,
      pageProfileImageUrl: row.pageProfileImageUrl,
      pageCoverImageUrl: row.pageCoverImageUrl,
      pageBio: row.pageBio,
      latitude: row.latitude,
      longitude: row.longitude,
      timezone: row.timezone,
      bookingMode: row.bookingMode,
      onlineBookingEnabled: row.onlineBookingEnabled,
      minimumBookingNoticeMinutes: row.minimumBookingNoticeMinutes,
      maximumAdvanceBookingDays: row.maximumAdvanceBookingDays,
      cancellationPolicy: row.cancellationPolicy,
      verificationStatus:row.verificationStatus,
      amenities:row.amenities,
      houseRules:row.houseRules,
      status: row.status,
      areas: areas.map((area) => ({
        id: area.id,
        venueId: area.venueId,
        name: area.name,
        defaultSessionDurationMinutes: area.defaultSessionDurationMinutes,
        basePriceAfn: area.basePriceAfn,
        active: area.active,
      })),
      openingHours: hours.map(mapHour).sort((a, b) => a.dayOfWeek - b.dayOfWeek),
      subscription: subscription ? {
        status: subscription.status,
        trialEndsAt: subscription.trialEndsAt,
        activeUntil: subscription.activeUntil,
      } : null,
    };
  }

  async listVenueDiscoveryRecords(){
    return this.db.select({
      id:venues.id,name:venues.name,province:venues.province,city:venues.city,
      address:venues.address,status:venues.status,
      subscriptionStatus:venueSubscriptions.status,
      trialEndsAt:venueSubscriptions.trialEndsAt,
      activeUntil:venueSubscriptions.activeUntil,
    }).from(venues).innerJoin(venueSubscriptions,eq(venues.id,venueSubscriptions.venueId))
      .where(eq(venues.status,"ACTIVE"))
      .then(rows=>rows.map(row=>({
        id:row.id,name:row.name,province:row.province,city:row.city,
        address:row.address,status:row.status,
        subscription:{status:row.subscriptionStatus,trialEndsAt:row.trialEndsAt,activeUntil:row.activeUntil},
      })));
  }

  async listPublicVenueRecords(filters: { city?: string; province?: string; q?: string }): Promise<BookingVenueRecord[]> {
    const conditions = [eq(venues.status, "ACTIVE")];
    if (filters.city) conditions.push(eq(venues.city, filters.city));
    if (filters.province) conditions.push(eq(venues.province, filters.province));
    if (filters.q) {
      // ILIKE across venue identity and location. The search phrase remains data,
      // and user wildcard characters are escaped as literal input.
      const match="%"+filters.q.replace(/[\\%_]/g,(char)=>"\\"+char)+"%";
      conditions.push(or(
        ilike(venues.name,match),ilike(venues.city,match),
        ilike(venues.province,match),ilike(venues.address,match)
      )!);
    }
    const rows = await this.db.select().from(venues).where(and(...conditions));
    return Promise.all(rows.map((row) => this.hydrateVenue(row)));
  }

  async getVenueRecord(venueId: string) {
    const [row] = await this.db.select().from(venues).where(eq(venues.id, venueId)).limit(1);
    return row ? this.hydrateVenue(row) : null;
  }

  async getVenueRecordByAreaId(areaId: string) {
    const [row] = await this.db.select({ venue: venues }).from(venueAreas)
      .innerJoin(venues, eq(venueAreas.venueId, venues.id))
      .where(eq(venueAreas.id, areaId))
      .limit(1);
    return row ? this.hydrateVenue(row.venue) : null;
  }

  async getOwnerVenueRecord(ownerUserId: string) {
    const [row] = await this.db.select().from(venues).where(eq(venues.ownerUserId, ownerUserId)).limit(1);
    return row ? this.hydrateVenue(row) : null;
  }

  async listActivePromotionPrices(venueId: string, startsAt: Date, endsAt: Date, now: Date) {
    return this.db.select({
      id: venuePromotions.id,
      areaId: venuePromotions.areaId,
      startsAt: venuePromotions.startsAt,
      endsAt: venuePromotions.endsAt,
      discountedPriceAfn: venuePromotions.discountedPriceAfn,
    }).from(venuePromotions).where(and(
      eq(venuePromotions.venueId, venueId),
      eq(venuePromotions.status, "ACTIVE"),
      gt(venuePromotions.endsAt, now),
      lt(venuePromotions.startsAt, endsAt),
      gt(venuePromotions.endsAt, startsAt),
    ));
  }

  async listOccupancies(venueId: string, startsAt: Date, endsAt: Date): Promise<OccupancyRecord[]> {
    const [bookingRows, blockRows, matchRows] = await Promise.all([
      this.db.select({ areaId: bookings.areaId, startsAt: bookings.startsAt, endsAt: bookings.endsAt })
        .from(bookings)
        .where(and(
          eq(bookings.venueId, venueId),
          inArray(bookings.status, ["PENDING", "CONFIRMED"]),
          lt(bookings.startsAt, endsAt),
          gt(bookings.endsAt, startsAt),
        )),
      this.db.select({ areaId: venueBlocks.areaId, startsAt: venueBlocks.startsAt, endsAt: venueBlocks.endsAt })
        .from(venueBlocks)
        .where(and(eq(venueBlocks.venueId, venueId), lt(venueBlocks.startsAt, endsAt), gt(venueBlocks.endsAt, startsAt))),
      this.db.select({ areaId: competitionMatches.areaId, startsAt: competitionMatches.startsAt, endsAt: competitionMatches.endsAt })
        .from(competitionMatches)
        .where(and(
          eq(competitionMatches.venueId, venueId),
          inArray(competitionMatches.status, ["SCHEDULED", "IN_PROGRESS"]),
          lt(competitionMatches.startsAt, endsAt),
          gt(competitionMatches.endsAt, startsAt),
        )),
    ]);
    return [
      ...bookingRows.map((row) => ({ ...row, kind: "BOOKING" as const })),
      ...blockRows.map((row) => ({ ...row, kind: "BLOCK" as const })),
      ...matchRows
        .filter((row): row is { areaId: string; startsAt: Date; endsAt: Date } => Boolean(row.areaId && row.startsAt && row.endsAt))
        .map((row) => ({ ...row, kind: "COMPETITION_MATCH" as const })),
    ];
  }

  private async projectBooking(bookingId: string): Promise<BookingDto> {
    const [row] = await this.db.select({
      id: bookings.id,
      seriesId:sql<string|null>`substring(${bookings.idempotencyKey} from '^series-v1:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):[0-9]+$')`,
      venueId: bookings.venueId,
      venueName: venues.name,
      areaId: bookings.areaId,
      areaName: venueAreas.name,
      playerUserId: bookings.playerUserId,
      source: bookings.source,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      priceAfn: bookings.priceAfn,
      currency: bookings.currency,
      customerName: bookings.customerName,
      customerPhone: bookings.customerPhone,
      playerName: users.displayName,
      playerPhone: users.phoneE164,
      note: bookings.note,
      cancellationPolicySnapshot: bookings.cancellationPolicySnapshot,
      cancelledAt: bookings.cancelledAt,
      cancellationReason: bookings.cancellationReason,
    }).from(bookings)
      .innerJoin(venues, eq(bookings.venueId, venues.id))
      .innerJoin(venueAreas, eq(bookings.areaId, venueAreas.id))
      .leftJoin(users, eq(bookings.playerUserId, users.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!row) throw new Error("Booking could not be loaded.");
    return bookingDto(row);
  }

  private async overlapExists(
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
    areaId: string,
    startsAt: Date,
    endsAt: Date,
    excludeBlockId?: string,
  ) {
    const [bookingOverlap] = await tx.select({ id: bookings.id }).from(bookings).where(and(
      eq(bookings.areaId, areaId),
      inArray(bookings.status, ["PENDING", "CONFIRMED"]),
      lt(bookings.startsAt, endsAt),
      gt(bookings.endsAt, startsAt),
    )).limit(1);
    if (bookingOverlap) return true;

    const [blockOverlap] = await tx.select({ id: venueBlocks.id }).from(venueBlocks).where(
      excludeBlockId
        ? and(
            eq(venueBlocks.areaId, areaId),
            ne(venueBlocks.id, excludeBlockId),
            lt(venueBlocks.startsAt, endsAt),
            gt(venueBlocks.endsAt, startsAt),
          )
        : and(
            eq(venueBlocks.areaId, areaId),
            lt(venueBlocks.startsAt, endsAt),
            gt(venueBlocks.endsAt, startsAt),
          ),
    ).limit(1);
    if (blockOverlap) return true;

    const [matchOverlap] = await tx.select({ id: competitionMatches.id }).from(competitionMatches).where(and(
      eq(competitionMatches.areaId, areaId),
      inArray(competitionMatches.status, ["SCHEDULED", "IN_PROGRESS"]),
      lt(competitionMatches.startsAt, endsAt),
      gt(competitionMatches.endsAt, startsAt),
    )).limit(1);
    return Boolean(matchOverlap);
  }

  async ensureSeriesReady(){
    const result=await this.db.execute(sql`select to_regclass('public.booking_series') is not null and to_regclass('public.booking_series_entries') is not null as ready`);
    if(result.rows[0]?.ready!==true)throw new AppError(503,"SERIES_NOT_READY","Recurring reservations are not enabled yet.");
  }
  private mapSeries(row:typeof bookingSeries.$inferSelect):BookingSeriesRecord{
    return {...row,frequency:row.frequency==="DAILY"?"DAILY":"WEEKLY"};
  }
  async getSeriesByKey(playerUserId:string,key:string){
    const [row]=await this.db.select().from(bookingSeries).where(and(eq(bookingSeries.playerUserId,playerUserId),eq(bookingSeries.idempotencyKey,key))).limit(1);
    return row?this.mapSeries(row):null;
  }
  async getSeries(id:string){
    const [row]=await this.db.select().from(bookingSeries).where(eq(bookingSeries.id,id)).limit(1);
    return row?this.mapSeries(row):null;
  }
  async listOwnerSeries(venueId:string,query:import("@leaguekick/contracts").OwnerSeriesDirectoryQuery,now:Date){
    const future=sql`${bookings.startsAt} > ${now} and ${bookings.status} in ('PENDING','CONFIRMED')`;
    const futurePending=sql`${bookings.startsAt} > ${now} and ${bookings.status} = 'PENDING'`;
    const futureCount=sql<number>`count(*) filter (where ${future})`.mapWith(Number);
    const pendingCount=sql<number>`count(*) filter (where ${futurePending})`.mapWith(Number);
    const rows=await this.db.select({
      id:bookingSeries.id,customerName:users.displayName,frequency:bookingSeries.frequency,endDate:bookingSeries.endDate,
      firstStartsAt:sql<Date>`min(${bookings.startsAt})`,
      lastStartsAt:sql<Date>`max(${bookings.startsAt})`,
      nextStartsAt:sql<Date|null>`min(${bookings.startsAt}) filter (where ${future})`,
      total:sql<number>`count(*)`.mapWith(Number),
      pending:sql<number>`count(*) filter (where ${bookings.status} = 'PENDING')`.mapWith(Number),
      confirmed:sql<number>`count(*) filter (where ${bookings.status} = 'CONFIRMED')`.mapWith(Number),
      cancelled:sql<number>`count(*) filter (where ${bookings.status} = 'CANCELLED')`.mapWith(Number),
      future:futureCount,futurePending:pendingCount,
      nonCancelledValueAfn:sql<number>`coalesce(sum(${bookings.priceAfn}) filter (where ${bookings.status} <> 'CANCELLED'),0)`.mapWith(Number),
    }).from(bookingSeries).innerJoin(users,eq(users.id,bookingSeries.playerUserId))
      .innerJoin(bookingSeriesEntries,eq(bookingSeriesEntries.seriesId,bookingSeries.id))
      .innerJoin(bookings,and(eq(bookings.id,bookingSeriesEntries.bookingId),eq(bookings.venueId,bookingSeries.venueId)))
      .where(and(eq(bookingSeries.venueId,venueId),query.q?sql`strpos(lower(${users.displayName}),lower(${query.q})) > 0`:undefined))
      .groupBy(bookingSeries.id,users.displayName,bookingSeries.frequency,bookingSeries.endDate)
      .having(query.scope==="UPCOMING"?sql`${futureCount}>0`:query.scope==="HISTORY"?sql`${futureCount}=0`:query.scope==="PENDING"?sql`${pendingCount}>0`:undefined)
      .orderBy(desc(bookingSeries.createdAt),desc(bookingSeries.id))
      .limit(query.pageSize+1).offset((query.page-1)*query.pageSize);
    const series:import("@leaguekick/contracts").OwnerSeriesSummary[]=rows.slice(0,query.pageSize).map(row=>({
      ...row,frequency:row.frequency==="DAILY"?"DAILY":"WEEKLY",
      firstStartsAt:new Date(row.firstStartsAt).toISOString(),lastStartsAt:new Date(row.lastStartsAt).toISOString(),
      nextStartsAt:row.nextStartsAt?new Date(row.nextStartsAt).toISOString():null,
    }));
    return {series,page:query.page,pageSize:query.pageSize,hasMore:rows.length>query.pageSize};
  }
  async listSeriesBookings(id:string){
    const rows=await this.bookingProjectionQuery().where(inArray(bookings.id,this.db.select({id:bookingSeriesEntries.bookingId}).from(bookingSeriesEntries).where(eq(bookingSeriesEntries.seriesId,id)))).orderBy(asc(bookings.startsAt));
    return rows.map(bookingDto);
  }
  /** Recalculate online availability and price after acquiring the court lock.
   * The service clock is injectable for deterministic tests; use a fresh instant per transaction. */
  private async recheckOnlineQuotes(db:Database,slots:CreateBookingRecordInput[],now:Date){
    const scoped=new DrizzleBookingRepository(db);
    const service=new BookingService(scoped,()=>now,undefined,new TimetableService(new DrizzleTimetableRepository(db)));
    const first=slots[0];
    if(!first)return;
    const venue=await scoped.getVenueRecord(first.venueId);
    if(!venue||!venue.onlineBookingEnabled||venue.status!=="ACTIVE")throw errors.conflict("BOOKING_QUOTE_CHANGED","Booking rules changed. Review the current slot.");
    const days=new Map<string,Awaited<ReturnType<BookingService["getAvailability"]>>>();
    for(const slot of slots){
      if(slot.source!=="ONLINE")continue;
      if(slot.venueId!==venue.id||slot.status!==(venue.bookingMode==="APPROVAL"?"PENDING":"CONFIRMED")||slot.cancellationPolicySnapshot!==venue.cancellationPolicy)
        throw errors.conflict("BOOKING_QUOTE_CHANGED","Booking rules changed. Review the current slot.");
      const parts=new Intl.DateTimeFormat("en-CA",{timeZone:venue.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(slot.startsAt);
      const date=["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");
      let availability=days.get(date);
      if(!availability){availability=await service.getAvailability(venue.id,date);days.set(date,availability);}
      const actual=availability.slots.find(s=>s.areaId===slot.areaId&&s.startsAt===slot.startsAt.toISOString());
      if(!actual)throw errors.conflict("SLOT_UNAVAILABLE","That slot is no longer available.");
      if(actual.endsAt!==slot.endsAt.toISOString()||actual.priceAfn!==slot.priceAfn)
        throw errors.conflict("BOOKING_QUOTE_CHANGED","The price or duration changed. Review the current slot.");
    }
  }
  async createSeriesAtomic(input:CreateBookingSeriesInput,clock:()=>Date=()=>new Date()){
    const result=await this.db.transaction(async tx=>{
      // Serialize retries for the same account/key, then use the very same
      // area lock as single bookings, blocks and competition scheduling.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"series:"+input.playerUserId+":"+input.idempotencyKey}))`);
      const [existing]=await tx.select().from(bookingSeries).where(and(eq(bookingSeries.playerUserId,input.playerUserId),eq(bookingSeries.idempotencyKey,input.idempotencyKey))).limit(1);
      if(existing){
        if(existing.requestHash!==input.requestHash)throw errors.conflict("SERIES_KEY_REUSED","This request key already belongs to a different series.");
        return {series:this.mapSeries(existing),created:false};
      }
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.areaId}))`);
      for(const slot of input.occurrences){
        await recheckPublishedSchedule(tx as unknown as Database,slot);
        if(await this.overlapExists(tx,slot.areaId,slot.startsAt,slot.endsAt))
          throw errors.conflict("SERIES_SLOT_UNAVAILABLE","A recurring slot is no longer available.",{startsAt:slot.startsAt.toISOString()});
      }
      await this.recheckOnlineQuotes(tx as unknown as Database,input.occurrences,clock());
      const {occurrences,...seriesInput}=input;
      const [series]=await tx.insert(bookingSeries).values(seriesInput).returning();
      if(!series)throw new Error("Series could not be created.");
      const inserted=await tx.insert(bookings).values(occurrences.map((slot,i)=>({...slot,idempotencyKey:"series-v1:"+series.id+":"+i}))).returning({id:bookings.id});
      await tx.insert(bookingSeriesEntries).values(inserted.map(row=>({bookingId:row.id,seriesId:series.id})));
      const closedAt=new Date();
      for(const slot of occurrences)await tx.update(venuePromotions).set({status:"CLOSED",closedAt,closeReason:"BOOKED",updatedAt:closedAt}).where(and(
        eq(venuePromotions.areaId,slot.areaId),eq(venuePromotions.status,"ACTIVE"),
        lt(venuePromotions.startsAt,slot.endsAt),gt(venuePromotions.endsAt,slot.startsAt)));
      return {series:this.mapSeries(series),created:true};
    });
    return {...result,bookings:await this.listSeriesBookings(result.series.id)};
  }
  /** All selected rows must still match the reviewed states. No partial writes. */
  async actOnSeriesOccurrencesAtomic(input:{id:string;actor:string;recordedActor?:string;owner:boolean;now:Date;request:import("@leaguekick/contracts").SeriesOccurrenceAction}){
    const changed=await this.db.transaction(async tx=>{
      const request=input.request;
      const ids=request.occurrences.map(row=>row.id);
      if(!ids.length||ids.length>30||new Set(ids).size!==ids.length)
        throw errors.badRequest("SERIES_INVALID_SELECTION","Select between 1 and 30 distinct reservations.");
      if(request.action==="APPROVE"&&!input.owner)throw errors.forbidden("BOOKING_ACCESS_DENIED","Only the venue owner can approve reservations.");
      const [series]=await tx.select({id:bookingSeries.id,areaId:bookingSeries.areaId,venueId:bookingSeries.venueId,playerUserId:bookingSeries.playerUserId,ownerUserId:venues.ownerUserId,venueStatus:venues.status})
        .from(bookingSeries).innerJoin(venues,eq(venues.id,bookingSeries.venueId))
        .where(eq(bookingSeries.id,input.id)).for("update",{of:bookingSeries}).limit(1);
      if(!series||(input.owner?series.ownerUserId!==input.actor:series.playerUserId!==input.actor))
        throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this series.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${series.areaId}))`);
      const [currentVenue]=await tx.select({ownerUserId:venues.ownerUserId,status:venues.status}).from(venues).where(eq(venues.id,series.venueId)).for("share").limit(1);
      if(!currentVenue||(input.owner&&currentVenue.ownerUserId!==input.actor))throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this series.");
      if(input.owner&&request.action==="APPROVE"&&currentVenue.status==="SUSPENDED")
        throw errors.forbidden("VENUE_SUSPENDED","This venue is suspended.");
      const rows=await tx.select({id:bookings.id,status:bookings.status,startsAt:bookings.startsAt})
        .from(bookings).where(and(eq(bookings.venueId,series.venueId),eq(bookings.areaId,series.areaId),
          eq(bookings.playerUserId,series.playerUserId),inArray(bookings.id,ids),
          inArray(bookings.id,tx.select({id:bookingSeriesEntries.bookingId}).from(bookingSeriesEntries).where(eq(bookingSeriesEntries.seriesId,input.id)))))
        .orderBy(asc(bookings.id)).for("update");
      const at=new Date(Math.max(input.now.getTime(),Date.now()));
      const expected=new Map(request.occurrences.map(row=>[row.id,row.expectedStatus]));
      if(rows.length!==ids.length||rows.some(row=>row.startsAt<=at||row.status!==expected.get(row.id)||
        (row.status!=="PENDING"&&row.status!=="CONFIRMED")||(request.action==="APPROVE"&&row.status!=="PENDING")))
        throw errors.conflict("SERIES_SELECTION_CHANGED","One or more selected reservations changed. Refresh and review the selection.");
      const patch=request.action==="APPROVE"?{status:"CONFIRMED" as const,updatedAt:at}:{
        status:"CANCELLED" as const,cancelledAt:at,cancelledByUserId:input.recordedActor??input.actor,cancellationReason:request.reason?.trim()||null,updatedAt:at};
      return tx.update(bookings).set(patch).where(inArray(bookings.id,ids)).returning({id:bookings.id});
    });
    return Promise.all(changed.map(row=>this.projectBooking(row.id)));
  }
  async cancelSeriesAtomic(input:{id:string;actor:string;playerUserId?:string;venueId?:string;now:Date;reason:string|null}){
    const ids=await this.db.transaction(async tx=>{
      const [series]=await tx.select().from(bookingSeries).where(and(eq(bookingSeries.id,input.id),
        input.playerUserId?eq(bookingSeries.playerUserId,input.playerUserId):undefined,
        input.venueId?eq(bookingSeries.venueId,input.venueId):undefined)).for("update").limit(1);
      if(!series||(!input.playerUserId&&!input.venueId))throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this series.");
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${series.areaId}))`);
      const [currentVenue]=await tx.select({ownerUserId:venues.ownerUserId}).from(venues).where(eq(venues.id,series.venueId)).for("share").limit(1);
      if(!currentVenue||(input.venueId?currentVenue.ownerUserId!==input.actor:series.playerUserId!==input.actor))
        throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this series.");
      const rows=await tx.select({id:bookings.id,startsAt:bookings.startsAt,status:bookings.status}).from(bookings)
        .where(and(eq(bookings.venueId,series.venueId),eq(bookings.areaId,series.areaId),eq(bookings.playerUserId,series.playerUserId),
          inArray(bookings.id,tx.select({id:bookingSeriesEntries.bookingId}).from(bookingSeriesEntries).where(eq(bookingSeriesEntries.seriesId,input.id)))))
        .orderBy(asc(bookings.id)).for("update");
      const at=new Date(Math.max(input.now.getTime(),Date.now()));
      const eligible=rows.filter(row=>row.startsAt>at&&(row.status==="PENDING"||row.status==="CONFIRMED")).map(row=>row.id);
      if(!eligible.length)return [];
      return tx.update(bookings).set({status:"CANCELLED",cancelledAt:at,cancelledByUserId:input.actor,cancellationReason:input.reason,updatedAt:at})
        .where(inArray(bookings.id,eligible)).returning({id:bookings.id});
    });
    return Promise.all(ids.map(row=>this.projectBooking(row.id)));
  }

  async createBookingAtomic(input: CreateBookingRecordInput,clock:()=>Date=()=>new Date()): Promise<BookingDto> {
    const bookingId = await this.db.transaction(async (tx) => {
      if(input.idempotencyKey)await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"booking-key:"+input.createdByUserId+":"+input.idempotencyKey}))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.areaId}))`);

      if (input.idempotencyKey) {
        const [existing] = await tx.select({ id: bookings.id,areaId:bookings.areaId,startsAt:bookings.startsAt }).from(bookings).where(and(
          eq(bookings.createdByUserId, input.createdByUserId),
          eq(bookings.idempotencyKey, input.idempotencyKey),
        )).limit(1);
        if (existing){if(existing.areaId!==input.areaId||existing.startsAt.getTime()!==input.startsAt.getTime())throw errors.conflict("BOOKING_KEY_REUSED","This request key already belongs to a different booking.");return existing.id;}
      }

      await recheckPublishedSchedule(tx as unknown as Database,input);
      if (await this.overlapExists(tx, input.areaId, input.startsAt, input.endsAt)) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is no longer available.");
      }

      if(input.source==="ONLINE")await this.recheckOnlineQuotes(tx as unknown as Database,[input],clock());
      const [created] = await tx.insert(bookings).values({
        venueId: input.venueId,
        areaId: input.areaId,
        playerUserId: input.playerUserId,
        createdByUserId: input.createdByUserId,
        source: input.source,
        status: input.status,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        priceAfn: input.priceAfn,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        note: input.note,
        cancellationPolicySnapshot: input.cancellationPolicySnapshot,
        idempotencyKey: input.idempotencyKey,
      }).returning({ id: bookings.id });
      if (!created) throw new Error("Booking could not be created.");

      const closedAt = new Date();
      await tx.update(venuePromotions).set({
        status: "CLOSED",
        closedAt,
        closeReason: "BOOKED",
        updatedAt: closedAt,
      }).where(and(
        eq(venuePromotions.areaId, input.areaId),
        eq(venuePromotions.status, "ACTIVE"),
        lt(venuePromotions.startsAt, input.endsAt),
        gt(venuePromotions.endsAt, input.startsAt),
      ));

      return created.id;
    });
    return this.projectBooking(bookingId);
  }

  async createBlockAtomic(input: {
    venueId: string;
    areaId: string;
    ownerUserId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
  }) {
    const blockId = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.areaId}))`);
      await recheckPublishedSchedule(tx as unknown as Database,input);
      if (await this.overlapExists(tx, input.areaId, input.startsAt, input.endsAt)) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is already occupied.");
      }
      const [created] = await tx.insert(venueBlocks).values({
        venueId: input.venueId,
        areaId: input.areaId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason,
        createdByUserId: input.ownerUserId,
      }).returning({ id: venueBlocks.id });
      if (!created) throw new Error("Block could not be created.");

      const closedAt = new Date();
      await tx.update(venuePromotions).set({
        status: "CLOSED",
        closedAt,
        closeReason: "BLOCKED",
        updatedAt: closedAt,
      }).where(and(
        eq(venuePromotions.areaId, input.areaId),
        eq(venuePromotions.status, "ACTIVE"),
        lt(venuePromotions.startsAt, input.endsAt),
        gt(venuePromotions.endsAt, input.startsAt),
      ));

      return created.id;
    });

    const [row] = await this.db.select({
      id: venueBlocks.id,
      venueId: venueBlocks.venueId,
      areaId: venueBlocks.areaId,
      areaName: venueAreas.name,
      startsAt: venueBlocks.startsAt,
      endsAt: venueBlocks.endsAt,
      reason: venueBlocks.reason,
    }).from(venueBlocks)
      .innerJoin(venueAreas, eq(venueBlocks.areaId, venueAreas.id))
      .where(eq(venueBlocks.id, blockId))
      .limit(1);
    if (!row) throw new Error("Block could not be loaded.");
    return { ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() };
  }

  async updateBlockAtomic(input: {
    blockId: string;
    venueId: string;
    areaId: string;
    ownerUserId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
  }) {
    const updatedId = await this.db.transaction(async (tx) => {
      const [owned] = await tx.select({
        id: venueBlocks.id,
        areaId: venueBlocks.areaId,
      }).from(venueBlocks)
        .innerJoin(venues, eq(venueBlocks.venueId, venues.id))
        .where(and(
          eq(venueBlocks.id, input.blockId),
          eq(venueBlocks.venueId, input.venueId),
          eq(venues.ownerUserId, input.ownerUserId),
        ))
        .limit(1);
      if (!owned) return null;

      const lockIds = Array.from(new Set([owned.areaId, input.areaId])).sort();
      for (const areaId of lockIds) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${areaId}))`);
      }

      await recheckPublishedSchedule(tx as unknown as Database,input);
      if (await this.overlapExists(tx, input.areaId, input.startsAt, input.endsAt, input.blockId)) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is already occupied.");
      }

      const [updated] = await tx.update(venueBlocks).set({
        areaId: input.areaId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason,
      }).where(eq(venueBlocks.id, input.blockId)).returning({ id: venueBlocks.id });
      if (!updated) return null;

      const closedAt = new Date();
      await tx.update(venuePromotions).set({
        status: "CLOSED",
        closedAt,
        closeReason: "BLOCKED",
        updatedAt: closedAt,
      }).where(and(
        eq(venuePromotions.areaId, input.areaId),
        eq(venuePromotions.status, "ACTIVE"),
        lt(venuePromotions.startsAt, input.endsAt),
        gt(venuePromotions.endsAt, input.startsAt),
      ));

      return updated.id;
    });

    if (!updatedId) return null;
    const [row] = await this.db.select({
      id: venueBlocks.id,
      venueId: venueBlocks.venueId,
      areaId: venueBlocks.areaId,
      areaName: venueAreas.name,
      startsAt: venueBlocks.startsAt,
      endsAt: venueBlocks.endsAt,
      reason: venueBlocks.reason,
    }).from(venueBlocks)
      .innerJoin(venueAreas, eq(venueBlocks.areaId, venueAreas.id))
      .where(eq(venueBlocks.id, updatedId))
      .limit(1);
    if (!row) return null;
    return { ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() };
  }

  async deleteBlock(ownerUserId: string, blockId: string): Promise<boolean> {
    const [owned] = await this.db.select({ id: venueBlocks.id }).from(venueBlocks)
      .innerJoin(venues, eq(venueBlocks.venueId, venues.id))
      .where(and(eq(venueBlocks.id, blockId), eq(venues.ownerUserId, ownerUserId)))
      .limit(1);
    if (!owned) return false;
    const deleted = await this.db.delete(venueBlocks).where(eq(venueBlocks.id, blockId)).returning({ id: venueBlocks.id });
    return deleted.length > 0;
  }

  async getBooking(bookingId: string) {
    try { return await this.projectBooking(bookingId); }
    catch { return null; }
  }

  async getBookingByIdempotency(createdByUserId: string, idempotencyKey: string) {
    const [row] = await this.db.select({ id: bookings.id }).from(bookings).where(and(
      eq(bookings.createdByUserId, createdByUserId),
      eq(bookings.idempotencyKey, idempotencyKey),
    )).limit(1);
    return row ? this.projectBooking(row.id) : null;
  }

  private bookingProjectionQuery() {
    return this.db.select({
      id: bookings.id,
      seriesId:sql<string|null>`substring(${bookings.idempotencyKey} from '^series-v1:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):[0-9]+$')`,
      venueId: bookings.venueId,
      venueName: venues.name,
      areaId: bookings.areaId,
      areaName: venueAreas.name,
      playerUserId: bookings.playerUserId,
      source: bookings.source,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      priceAfn: bookings.priceAfn,
      currency: bookings.currency,
      customerName: bookings.customerName,
      customerPhone: bookings.customerPhone,
      playerName: users.displayName,
      playerPhone: users.phoneE164,
      note: bookings.note,
      cancellationPolicySnapshot: bookings.cancellationPolicySnapshot,
      cancelledAt: bookings.cancelledAt,
      cancellationReason: bookings.cancellationReason,
    }).from(bookings)
      .innerJoin(venues, eq(bookings.venueId, venues.id))
      .innerJoin(venueAreas, eq(bookings.areaId, venueAreas.id))
      .leftJoin(users, eq(bookings.playerUserId, users.id));
  }

  async listPlayerBookings(playerUserId: string) {
    const rows = await this.bookingProjectionQuery().where(eq(bookings.playerUserId, playerUserId));
    return rows.map(bookingDto).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async listVenueBookings(venueId: string, startsAt: Date, endsAt: Date) {
    const rows = await this.bookingProjectionQuery().where(and(
      eq(bookings.venueId, venueId),
      lt(bookings.startsAt, endsAt),
      gt(bookings.endsAt, startsAt),
    ));
    return rows.map(bookingDto).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async listOwnerBookingDirectory(venueId:string,filters:OwnerBookingDirectoryFilters){
    const q=filters.q.trim().replace(/[\\%_]/g,character=>"\\"+character);
    const conditions=[
      eq(bookings.venueId,venueId),
      ...(filters.status?[eq(bookings.status,filters.status)]:[]),
      ...(filters.source?[eq(bookings.source,filters.source)]:[]),
      ...(filters.from?[gte(bookings.startsAt,filters.from)]:[]),
      ...(filters.toExclusive?[lt(bookings.startsAt,filters.toExclusive)]:[]),
      ...(filters.scope==="UPCOMING"?[
        eq(bookings.status,"CONFIRMED" as const),gte(bookings.startsAt,filters.now),
      ]:filters.scope==="ACTIVE"?[
        eq(bookings.status,"CONFIRMED" as const),gt(bookings.endsAt,filters.now),
      ]:filters.scope==="HISTORY"?[
        eq(bookings.status,"CONFIRMED" as const),lte(bookings.endsAt,filters.now),
      ]:[]),
      ...(q?[or(
        ilike(bookings.customerName,`%${q}%`),
        ilike(bookings.customerPhone,`%${q}%`),
        ilike(users.displayName,`%${q}%`),
        ilike(users.phoneE164,`%${q}%`),
        ilike(venueAreas.name,`%${q}%`),
      )!]:[]),
    ];
    const where=and(...conditions);
    const sorting=filters.scope==="UPCOMING"?
      [asc(bookings.startsAt),asc(bookings.id)]:
      [desc(bookings.startsAt),desc(bookings.id)];
    const [rows,totals]=await Promise.all([
      this.bookingProjectionQuery().where(where)
        .orderBy(...sorting).limit(filters.pageSize+1)
        .offset((filters.page-1)*filters.pageSize),
      this.db.select({total:sql<number>`count(*)::int`}).from(bookings)
        .innerJoin(venueAreas,eq(bookings.areaId,venueAreas.id))
        .leftJoin(users,eq(bookings.playerUserId,users.id))
        .where(where),
    ]);
    return {
      bookings:rows.slice(0,filters.pageSize).map(bookingDto),
      page:filters.page,pageSize:filters.pageSize,
      total:Number(totals[0]?.total??0),hasMore:rows.length>filters.pageSize,
    };
  }

  async listPendingOnlineVenueBookings(venueId: string) {
    // Never filter by a selected calendar range. Pending requests across
    // future dates (and overdue items that require rejection) must be visible.
    const rows = await this.bookingProjectionQuery().where(and(
      eq(bookings.venueId, venueId),
      eq(bookings.source, "ONLINE"),
      eq(bookings.status, "PENDING"),
    ));
    return rows.map(bookingDto).sort((a,b)=>a.startsAt.localeCompare(b.startsAt));
  }

  async listVenueBlocks(venueId: string, startsAt: Date, endsAt: Date) {
    const rows = await this.db.select({
      id: venueBlocks.id,
      venueId: venueBlocks.venueId,
      areaId: venueBlocks.areaId,
      areaName: venueAreas.name,
      startsAt: venueBlocks.startsAt,
      endsAt: venueBlocks.endsAt,
      reason: venueBlocks.reason,
    }).from(venueBlocks)
      .innerJoin(venueAreas, eq(venueBlocks.areaId, venueAreas.id))
      .where(and(eq(venueBlocks.venueId, venueId), lt(venueBlocks.startsAt, endsAt), gt(venueBlocks.endsAt, startsAt)));
    return rows.map((row) => ({ ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async confirmBooking(bookingId:string,confirmedAt:Date){
    const [updated]=await this.db.update(bookings).set({
      status:"CONFIRMED",
      updatedAt:confirmedAt,
    }).where(and(
      eq(bookings.id,bookingId),
      eq(bookings.status,"PENDING"),
    )).returning({id:bookings.id});
    if(!updated)throw errors.badRequest("BOOKING_NOT_PENDING","This booking is no longer pending approval.");
    return this.projectBooking(updated.id);
  }

  async cancelBooking(input: { bookingId: string; cancelledByUserId: string; reason: string | null; cancelledAt: Date }) {
    const [updated] = await this.db.update(bookings).set({
      status: "CANCELLED",
      cancelledAt: input.cancelledAt,
      cancelledByUserId: input.cancelledByUserId,
      cancellationReason: input.reason,
      updatedAt: input.cancelledAt,
    }).where(and(eq(bookings.id, input.bookingId),inArray(bookings.status,["PENDING","CONFIRMED"]))).returning({ id: bookings.id });
    if (!updated){
      const current=await this.getBooking(input.bookingId);
      if(current?.status==="CANCELLED")return current;
      throw errors.badRequest("BOOKING_NOT_FOUND","The booking was not found.");
    }
    return this.projectBooking(updated.id);
  }
}
