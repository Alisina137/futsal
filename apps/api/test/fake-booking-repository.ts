import { randomUUID } from "node:crypto";
import type { BookingDto, VenueBlockDto } from "@leaguekick/contracts";
import {nextAttendanceEvent,type AttendanceWrite} from "../src/modules/booking/attendance.js";
import { errors } from "../src/lib/errors.js";
import type {
  BookingRepository,
  BookingVenueRecord,
  CreateBookingRecordInput,
  BookingSeriesRecord,CreateBookingSeriesInput,
  OccupancyRecord,
  PromotionPriceRecord,
  OwnerBookingDirectoryFilters,
} from "../src/modules/booking/booking.types.js";

function overlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();
}

export class FakeBookingRepository implements BookingRepository {
  attendance=new Map<string,import("@leaguekick/contracts").AttendanceEvent[]>();
  async ensureAttendanceReady(){}
  async attendanceHistory(id:string){return this.attendance.get(id)??[];}
  async recordAttendance(input:AttendanceWrite){
    await this.exclusive(()=>{
      const booking=this.bookings.get(input.bookingId);
      if(!booking||booking.venueId!==input.venueId)throw errors.forbidden("BOOKING_ACCESS_DENIED","You cannot manage this booking.");
      const history=this.attendance.get(booking.id)??[];
      this.attendance.set(booking.id,[...history,nextAttendanceEvent(booking,history,input)]);
    });
  }
  venues = new Map<string, BookingVenueRecord>();
  bookings = new Map<string, BookingDto>();
  blocks = new Map<string, VenueBlockDto>();
  promotionPrices: PromotionPriceRecord[] = [];
  followerCounts=new Map<string,number>();
  async countVenueFollowers(){return this.followerCounts;}
  async venueRatingAggregates(venueIds:string[]){
    const result=new Map<string,{averageRating:number;reviewCount:number}>();
    for(const id of venueIds){const rows=[...this.reviews.values()].filter(x=>x.venueId===id);
      if(rows.length)result.set(id,{averageRating:rows.reduce((sum,row)=>sum+row.rating,0)/rows.length,reviewCount:rows.length});}
    return result;
  }
  reviews=new Map<string,import("@leaguekick/contracts").VenueReviewDto>();
  savedTimes=new Map<string,string>();
  watches=new Map<string,import("@leaguekick/contracts").VenueSlotWatchDto&{userId:string}>();
  async listReviewedBookingIds(userId:string,venueId:string){
    return [...this.reviews.keys()].filter(bookingId=>
      this.bookings.get(bookingId)?.playerUserId===userId&&
      this.reviews.get(bookingId)?.venueId===venueId);
  }
  async listVerifiedReviews(venueId:string,limit:number,page=1,
    sort:import("@leaguekick/contracts").VenueReviewSort="recent"){
    const all=[...this.reviews.values()].filter(x=>x.venueId===venueId)
      .sort((a,b)=>sort==="highest"?b.rating-a.rating||b.createdAt.localeCompare(a.createdAt):
        sort==="lowest"?a.rating-b.rating||b.createdAt.localeCompare(a.createdAt):
        b.createdAt.localeCompare(a.createdAt));
    return {averageRating:all.length?all.reduce((n,x)=>n+x.rating,0)/all.length:0,
      reviewCount:all.length,ratingCounts:[1,2,3,4,5].map(n=>all.filter(x=>x.rating===n).length),
      page,hasMore:page*limit<all.length,reviews:all.slice((page-1)*limit,page*limit)};
  }
  async createVerifiedReview(input:{venueId:string;bookingId:string;userId:string;
    rating:number;body:string;createdAt:Date}){
    if(this.reviews.has(input.bookingId))throw errors.badRequest("ALREADY_REVIEWED","Already reviewed");
    const review={id:randomUUID(),venueId:input.venueId,
      rating:input.rating,body:input.body,createdAt:input.createdAt.toISOString(),verified:true as const};
    this.reviews.set(input.bookingId,review);
    return review;
  }
  async getSavedVenueTime(userId:string,venueId:string){
    return this.savedTimes.get(userId+"|"+venueId)??null;
  }
  async setSavedVenueTime(userId:string,venueId:string,time:string|null,_now:Date){
    const key=userId+"|"+venueId;
    if(time===null)this.savedTimes.delete(key);else this.savedTimes.set(key,time);
  }
  async watchVenueSlot(input:{userId:string;venueId:string;areaId:string;startsAt:Date;expiresAt:Date}){
    const old=[...this.watches.values()].find(x=>x.userId===input.userId&&
      x.areaId===input.areaId&&x.startsAt===input.startsAt.toISOString());
    const watch={id:old?.id??randomUUID(),userId:input.userId,venueId:input.venueId,
      areaId:input.areaId,startsAt:input.startsAt.toISOString(),expiresAt:input.expiresAt.toISOString()};
    this.watches.set(watch.id,watch);
    const {userId:_,...publicWatch}=watch;
    return publicWatch;
  }
  async listMyVenueSlotWatches(userId:string,venueId:string,now:Date){
    return [...this.watches.values()].filter(x=>x.userId===userId&&x.venueId===venueId&&
      Date.parse(x.expiresAt)>now.getTime()).map(({userId:_,...x})=>x);
  }
  async listVenueSlotWatches(areaId:string,startsAt:Date,now:Date){
    return [...this.watches.values()].filter(x=>x.areaId===areaId&&
      x.startsAt===startsAt.toISOString()&&Date.parse(x.expiresAt)>now.getTime());
  }
  async removeVenueSlotWatch(userId:string,watchId:string){
    if(this.watches.get(watchId)?.userId!==userId)return false;
    this.watches.delete(watchId);return true;
  }
  private tail: Promise<void> = Promise.resolve();

  seedVenue(ownerUserId: string, options?: { trialEndsAt?: Date; status?: BookingVenueRecord["status"] }) {
    const venueId = randomUUID();
    const areaId = randomUUID();
    const venue: BookingVenueRecord = {
      id: venueId,
      ownerUserId,
      name: "Kabul Arena",
      province: "Kabul",
      city: "Kabul",
      address: "District 10, Kabul",
      publicPhone: "+93795556677",
      latitude: null,
      longitude: null,
      timezone: "Asia/Kabul",
      bookingMode: "INSTANT",
      onlineBookingEnabled: true,
      minimumBookingNoticeMinutes: 0,
      maximumAdvanceBookingDays: 30,
      cancellationPolicy: "Cancel before start time.",
      status: options?.status ?? "ACTIVE",
      areas: [{
        id: areaId,
        venueId,
        name: "Pitch 1",
        defaultSessionDurationMinutes: 90,
        basePriceAfn: 1800,
        active: true,
      }],
      openingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
        dayOfWeek,
        isClosed: false,
        opensAt: "08:00",
        closesAt: "22:00",
      })),
      subscription: {
        status: "TRIAL",
        trialEndsAt: options?.trialEndsAt ?? new Date("2026-10-07T00:00:00.000Z"),
        activeUntil: null,
      },
    };
    this.venues.set(venue.id, venue);
    return { venue, areaId };
  }

  private async exclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await fn(); }
    finally { release(); }
  }

  async listVenueDiscoveryRecords(){
    return [...this.venues.values()].map(venue=>({
      id:venue.id,name:venue.name,province:venue.province,city:venue.city,
      address:venue.address,status:venue.status,subscription:venue.subscription,
    }));
  }

  async listPublicVenueRecords(filters: { city?: string; province?: string; q?: string }) {
    return [...this.venues.values()].filter((venue) =>
      (!filters.city || venue.city === filters.city) &&
      (!filters.province || venue.province === filters.province) &&
      (!filters.q || [venue.name,venue.city,venue.province,venue.address]
        .some(text=>text.toLocaleLowerCase("en-US").includes(filters.q!.toLocaleLowerCase("en-US")))));
  }

  async getVenueRecord(venueId: string) { return this.venues.get(venueId) ?? null; }
  async getVenueRecordByAreaId(areaId: string) {
    return [...this.venues.values()].find((venue) => venue.areas.some((area) => area.id === areaId)) ?? null;
  }
  async getOwnerVenueRecord(ownerUserId: string) {
    return [...this.venues.values()].find((venue) => venue.ownerUserId === ownerUserId) ?? null;
  }

  async listActivePromotionPrices(venueId: string, startsAt: Date, endsAt: Date, now: Date) {
    const areaIds = new Set(this.venues.get(venueId)?.areas.map((area) => area.id) ?? []);
    return this.promotionPrices.filter((promotion) =>
      areaIds.has(promotion.areaId) &&
      promotion.endsAt.getTime() > now.getTime() &&
      overlap(promotion.startsAt, promotion.endsAt, startsAt, endsAt));
  }

  async listOccupancies(venueId: string, startsAt: Date, endsAt: Date): Promise<OccupancyRecord[]> {
    const bookingRows: OccupancyRecord[] = [...this.bookings.values()]
      .filter((booking) => booking.venueId === venueId && booking.status !== "CANCELLED" &&
        overlap(new Date(booking.startsAt), new Date(booking.endsAt), startsAt, endsAt))
      .map((booking) => ({ areaId: booking.areaId, startsAt: new Date(booking.startsAt), endsAt: new Date(booking.endsAt), kind: "BOOKING" }));
    const blockRows: OccupancyRecord[] = [...this.blocks.values()]
      .filter((block) => block.venueId === venueId && overlap(new Date(block.startsAt), new Date(block.endsAt), startsAt, endsAt))
      .map((block) => ({ areaId: block.areaId, startsAt: new Date(block.startsAt), endsAt: new Date(block.endsAt), kind: "BLOCK" }));
    return [...bookingRows, ...blockRows];
  }

  series=new Map<string,BookingSeriesRecord>();
  async ensureSeriesReady(){}
  async getSeriesByKey(playerUserId:string,key:string){return [...this.series.values()].find(s=>s.playerUserId===playerUserId&&s.idempotencyKey===key)??null;}
  async getSeries(id:string){return this.series.get(id)??null;}
  async listSeriesBookings(id:string){return [...this.bookings.values()].filter(b=>b.seriesId===id).sort((a,b)=>a.startsAt.localeCompare(b.startsAt));}
  async createSeriesAtomic(input:CreateBookingSeriesInput){
    return this.exclusive(async()=>{
      const prior=await this.getSeriesByKey(input.playerUserId,input.idempotencyKey);
      if(prior){
        if(prior.requestHash!==input.requestHash)throw errors.conflict("SERIES_KEY_REUSED","Different series");
        return {series:prior,bookings:await this.listSeriesBookings(prior.id),created:false};
      }
      for(const slot of input.occurrences){
        const occupied=await this.listOccupancies(slot.venueId,slot.startsAt,slot.endsAt);
        if(occupied.some(x=>x.areaId===slot.areaId))throw errors.conflict("SERIES_SLOT_UNAVAILABLE","Conflict");
      }
      const {occurrences,...rest}=input;
      const series={...rest,id:randomUUID()};
      const rows:BookingDto[]=occurrences.map(slot=>{
        const venue=this.venues.get(slot.venueId)!;const area=venue.areas.find(a=>a.id===slot.areaId)!;
        return {id:randomUUID(),seriesId:series.id,venueId:venue.id,venueName:venue.name,areaId:area.id,areaName:area.name,playerUserId:slot.playerUserId,source:slot.source,status:slot.status,startsAt:slot.startsAt.toISOString(),endsAt:slot.endsAt.toISOString(),priceAfn:slot.priceAfn,currency:"AFN",customerName:slot.customerName,customerPhone:slot.customerPhone,note:slot.note,cancellationPolicySnapshot:slot.cancellationPolicySnapshot,cancelledAt:null,cancellationReason:null};
      });
      this.series.set(series.id,series);
      for(const row of rows)this.bookings.set(row.id,row);
      for(const slot of occurrences)this.promotionPrices=this.promotionPrices.filter(p=>!(p.areaId===slot.areaId&&overlap(p.startsAt,p.endsAt,slot.startsAt,slot.endsAt)));
      return {series,bookings:rows,created:true};
    });
  }
  async actOnSeriesOccurrencesAtomic(input:{id:string;actor:string;owner:boolean;now:Date;request:import("@leaguekick/contracts").SeriesOccurrenceAction}){
    return this.exclusive(async()=>{
      const s=this.series.get(input.id);const venue=s?this.venues.get(s.venueId):null;
      if(!s||!venue||(input.owner?venue.ownerUserId!==input.actor:s.playerUserId!==input.actor)||(!input.owner&&input.request.action==="APPROVE"))
        throw errors.forbidden("BOOKING_ACCESS_DENIED","Forbidden");
      if(input.request.action==="APPROVE"&&venue.status==="SUSPENDED")throw errors.forbidden("VENUE_SUSPENDED","Suspended");
      const selected=input.request.occurrences;
      const rows=selected.map(row=>this.bookings.get(row.id));
      if(!selected.length||selected.length>30||new Set(selected.map(row=>row.id)).size!==selected.length||rows.some((row,i)=>!row||row.seriesId!==s.id||row.status!==selected[i]!.expectedStatus||Date.parse(row.startsAt)<=input.now.getTime()||(input.request.action==="APPROVE"&&row.status!=="PENDING")))
        throw errors.conflict("SERIES_SELECTION_CHANGED","Selection changed");
      return Promise.all(rows.map(row=>input.request.action==="APPROVE"?this.confirmBooking(row!.id,input.now):this.cancelBooking({bookingId:row!.id,cancelledByUserId:input.actor,reason:input.request.reason?.trim()||null,cancelledAt:input.now})));
    });
  }
  async cancelSeriesAtomic(input:{id:string;actor:string;playerUserId?:string;venueId?:string;now:Date;reason:string|null}){
    return this.exclusive(async()=>{
      const s=this.series.get(input.id);
      if(!s||(!input.playerUserId&&!input.venueId)||(input.playerUserId&&s.playerUserId!==input.playerUserId)||(input.venueId&&s.venueId!==input.venueId))throw errors.forbidden("BOOKING_ACCESS_DENIED","Forbidden");
      const rows=(await this.listSeriesBookings(input.id)).filter(b=>b.status!=="CANCELLED"&&Date.parse(b.startsAt)>input.now.getTime());
      return Promise.all(rows.map(b=>this.cancelBooking({bookingId:b.id,cancelledByUserId:input.actor,reason:input.reason,cancelledAt:input.now})));
    });
  }
  async createBookingAtomic(input: CreateBookingRecordInput): Promise<BookingDto> {
    return this.exclusive(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (input.idempotencyKey) {
        const existing = [...this.bookings.values()].find((booking) => {
          const value = booking as BookingDto & { idempotencyKey?: string; createdByUserId?: string };
          return value.idempotencyKey === input.idempotencyKey && value.createdByUserId === input.createdByUserId;
        });
        if (existing) return existing;
      }
      const occupancies = await this.listOccupancies(input.venueId, input.startsAt, input.endsAt);
      if (occupancies.some((item) => item.areaId === input.areaId)) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is no longer available.");
      }
      const venue = this.venues.get(input.venueId)!;
      const area = venue.areas.find((candidate) => candidate.id === input.areaId)!;
      const booking: BookingDto & { idempotencyKey?: string } = {
        id: randomUUID(),
        venueId: input.venueId,
        venueName: venue.name,
        areaId: input.areaId,
        areaName: area.name,
        playerUserId: input.playerUserId,
        source: input.source,
        status: input.status,
        startsAt: input.startsAt.toISOString(),
        endsAt: input.endsAt.toISOString(),
        priceAfn: input.priceAfn,
        currency: "AFN",
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        note: input.note,
        cancellationPolicySnapshot: input.cancellationPolicySnapshot,
        cancelledAt: null,
        cancellationReason: null,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        createdByUserId: input.createdByUserId,
      } as BookingDto & { idempotencyKey?: string; createdByUserId: string };
      this.bookings.set(booking.id, booking);
      this.promotionPrices = this.promotionPrices.filter((promotion) =>
        !(promotion.areaId === input.areaId && overlap(promotion.startsAt, promotion.endsAt, input.startsAt, input.endsAt)));
      return booking;
    });
  }

  async createBlockAtomic(input: {
    venueId: string;
    areaId: string;
    ownerUserId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
  }) {
    return this.exclusive(async () => {
      const occupancies = await this.listOccupancies(input.venueId, input.startsAt, input.endsAt);
      if (occupancies.some((item) => item.areaId === input.areaId)) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is already occupied.");
      }
      const venue = this.venues.get(input.venueId)!;
      const area = venue.areas.find((candidate) => candidate.id === input.areaId)!;
      const block: VenueBlockDto = {
        id: randomUUID(),
        venueId: input.venueId,
        areaId: input.areaId,
        areaName: area.name,
        startsAt: input.startsAt.toISOString(),
        endsAt: input.endsAt.toISOString(),
        reason: input.reason,
      };
      this.blocks.set(block.id, block);
      this.promotionPrices = this.promotionPrices.filter((promotion) =>
        !(promotion.areaId === input.areaId && overlap(promotion.startsAt, promotion.endsAt, input.startsAt, input.endsAt)));
      return block;
    });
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
    return this.exclusive(async () => {
      const current = this.blocks.get(input.blockId);
      const venue = this.venues.get(input.venueId);
      if (!current || current.venueId !== input.venueId || !venue || venue.ownerUserId !== input.ownerUserId) {
        return null;
      }

      const bookingConflict = [...this.bookings.values()].some((booking) =>
        booking.venueId === input.venueId
        && booking.areaId === input.areaId
        && booking.status !== "CANCELLED"
        && overlap(new Date(booking.startsAt), new Date(booking.endsAt), input.startsAt, input.endsAt)
      );
      const blockConflict = [...this.blocks.values()].some((block) =>
        block.id !== input.blockId
        && block.venueId === input.venueId
        && block.areaId === input.areaId
        && overlap(new Date(block.startsAt), new Date(block.endsAt), input.startsAt, input.endsAt)
      );
      if (bookingConflict || blockConflict) {
        throw errors.conflict("SLOT_UNAVAILABLE", "That time is already occupied.");
      }

      const area = venue.areas.find((candidate) => candidate.id === input.areaId);
      if (!area) return null;
      const updated: VenueBlockDto = {
        ...current,
        areaId: input.areaId,
        areaName: area.name,
        startsAt: input.startsAt.toISOString(),
        endsAt: input.endsAt.toISOString(),
        reason: input.reason,
      };
      this.blocks.set(updated.id, updated);
      this.promotionPrices = this.promotionPrices.filter((promotion) =>
        !(promotion.areaId === input.areaId && overlap(promotion.startsAt, promotion.endsAt, input.startsAt, input.endsAt))
      );
      return updated;
    });
  }

  async deleteBlock(ownerUserId: string, blockId: string) {
    const block = this.blocks.get(blockId);
    if (!block) return false;
    const venue = this.venues.get(block.venueId);
    if (!venue || venue.ownerUserId !== ownerUserId) return false;
    return this.blocks.delete(blockId);
  }

  async getBooking(bookingId: string) { return this.bookings.get(bookingId) ?? null; }

  async getBookingByIdempotency(createdByUserId: string, idempotencyKey: string) {
    return [...this.bookings.values()].find((booking) => {
      const value = booking as BookingDto & { idempotencyKey?: string; createdByUserId?: string };
      return value.createdByUserId === createdByUserId && value.idempotencyKey === idempotencyKey;
    }) ?? null;
  }

  async listPlayerBookings(playerUserId: string) {
    return [...this.bookings.values()].filter((booking) => booking.playerUserId === playerUserId);
  }

  async listPendingOnlineVenueBookings(venueId:string):Promise<BookingDto[]>{
    return [...this.bookings.values()]
      .filter(booking=>booking.venueId===venueId&&booking.source==="ONLINE"&&booking.status==="PENDING")
      .sort((a,b)=>a.startsAt.localeCompare(b.startsAt));
  }

  async listOwnerBookingDirectory(venueId:string,f:OwnerBookingDirectoryFilters){
    const needle=f.q.trim().toLocaleLowerCase("en-US");
    const items=[...this.bookings.values()].filter(booking=>{
      if(booking.venueId!==venueId)return false;
      if(f.scope==="UPCOMING"&&!(booking.status==="CONFIRMED"&&
        Date.parse(booking.startsAt)>=f.now.getTime()))return false;
      if(f.scope==="ACTIVE"&&!(booking.status==="CONFIRMED"&&
        Date.parse(booking.endsAt)>f.now.getTime()))return false;
      if(f.scope==="HISTORY"&&!(booking.status==="CONFIRMED"&&
        Date.parse(booking.endsAt)<=f.now.getTime()))return false;
      if(f.status&&booking.status!==f.status)return false;
      if(f.source&&booking.source!==f.source)return false;
      if(f.from&&Date.parse(booking.startsAt)<f.from.getTime())return false;
      if(f.toExclusive&&Date.parse(booking.startsAt)>=f.toExclusive.getTime())return false;
      if(needle&&![booking.customerName,booking.customerPhone,booking.areaName].some(
        item=>item?.toLocaleLowerCase("en-US").includes(needle)))return false;
      return true;
    }).sort((a,b)=>{
      const date=a.startsAt.localeCompare(b.startsAt);
      return f.scope==="UPCOMING"?(date||a.id.localeCompare(b.id)):
        (-date||b.id.localeCompare(a.id));
    });
    const start=(f.page-1)*f.pageSize;
    return {bookings:items.slice(start,start+f.pageSize),page:f.page,
      pageSize:f.pageSize,total:items.length,hasMore:start+f.pageSize<items.length};
  }

  async listVenueBookings(venueId: string, startsAt: Date, endsAt: Date) {
    return [...this.bookings.values()].filter((booking) =>
      booking.venueId === venueId && overlap(new Date(booking.startsAt), new Date(booking.endsAt), startsAt, endsAt));
  }

  async listVenueBlocks(venueId: string, startsAt: Date, endsAt: Date) {
    return [...this.blocks.values()].filter((block) =>
      block.venueId === venueId && overlap(new Date(block.startsAt), new Date(block.endsAt), startsAt, endsAt));
  }

  async confirmBooking(bookingId: string, _confirmedAt: Date) {
    const current = this.bookings.get(bookingId);
    if (!current || current.status !== "PENDING") {
      throw errors.badRequest("BOOKING_NOT_PENDING", "This booking is no longer pending approval.");
    }
    const next: BookingDto = { ...current, status: "CONFIRMED" };
    this.bookings.set(next.id, next);
    return next;
  }

  async cancelBooking(input: { bookingId: string; cancelledByUserId: string; reason: string | null; cancelledAt: Date }) {
    const current = this.bookings.get(input.bookingId);
    if (!current) throw errors.badRequest("BOOKING_NOT_FOUND", "The booking was not found.");
    if(current.status==="CANCELLED")return current;
    const next: BookingDto = {
      ...current,
      status: "CANCELLED",
      cancelledAt: input.cancelledAt.toISOString(),
      cancellationReason: input.reason,
    };
    this.bookings.set(next.id, next);
    return next;
  }
}
