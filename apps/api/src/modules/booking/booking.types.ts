import type {
  BookingDto,
  BookingMode,
  BookingSource,
  BookingStatus,
  ManualBookingRequest,
  PublicVenueDto,
  VenueBlockDto,
  VenueOpeningHourInput,
} from "@leaguekick/contracts";

export type BookingAreaRecord = {
  id: string;
  venueId: string;
  name: string;
  defaultSessionDurationMinutes: number;
  basePriceAfn: number;
  active: boolean;
};

export type BookingVenueRecord = {
  id: string;
  ownerUserId: string;
  name: string;
  province: string;
  city: string;
  address: string;
  publicPhone: string;
  whatsappPhone?: string | null;
  pageProfileImageUrl?: string | null;
  pageCoverImageUrl?: string | null;
  pageBio?: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  bookingMode: BookingMode;
  onlineBookingEnabled: boolean;
  minimumBookingNoticeMinutes: number;
  maximumAdvanceBookingDays: number;
  cancellationPolicy: string;
  amenities?:import("@leaguekick/contracts").VenueAmenity[];
  houseRules?:string|null;
  verificationStatus?:"PENDING"|"VERIFIED"|"REJECTED";
  status: "DRAFT" | "READY" | "ACTIVE" | "SUSPENDED";
  areas: BookingAreaRecord[];
  openingHours: VenueOpeningHourInput[];
  subscription: {
    status: "TRIAL" | "ACTIVE" | "EXPIRED" | "CANCELLED";
    trialEndsAt: Date | null;
    activeUntil: Date | null;
  } | null;
};

export type OccupancyRecord = {
  areaId: string;
  startsAt: Date;
  endsAt: Date;
  kind: "BOOKING" | "BLOCK" | "COMPETITION_MATCH";
};

export type PromotionPriceRecord = {
  id: string;
  areaId: string;
  startsAt: Date;
  endsAt: Date;
  discountedPriceAfn: number;
};

export type CreateBookingRecordInput = {
  venueId: string;
  areaId: string;
  playerUserId: string | null;
  createdByUserId: string;
  source: BookingSource;
  status: Exclude<BookingStatus, "CANCELLED">;
  startsAt: Date;
  endsAt: Date;
  priceAfn: number;
  customerName: string | null;
  customerPhone: string | null;
  note: string | null;
  cancellationPolicySnapshot: string;
  idempotencyKey: string | null;
};

export type VenueDiscoveryRecord = Pick<BookingVenueRecord, "id"|"name"|"province"|"city"|"address"|"status"|"subscription">;

export type OwnerBookingDirectoryFilters={
  scope:"UPCOMING"|"ALL"|"ACTIVE"|"HISTORY";
  status?:BookingStatus;source?:BookingSource;q:string;
  from?:Date;toExclusive?:Date;now:Date;page:number;pageSize:number;
};
export type OwnerBookingDirectoryPage={
  bookings:BookingDto[];page:number;pageSize:number;total:number;hasMore:boolean;
};

export type BookingSeriesRecord={id:string;playerUserId:string;venueId:string;areaId:string;frequency:"DAILY"|"WEEKLY";endDate:string;idempotencyKey:string;requestHash:string};
export type CreateBookingSeriesInput=Omit<BookingSeriesRecord,"id"> & {occurrences:CreateBookingRecordInput[]};
export interface BookingRepository {
  ownerCustomerDirectory?(ownerUserId:string,venueId:string,query:import("@leaguekick/contracts").OwnerCustomerQuery,now:Date):Promise<import("@leaguekick/contracts").OwnerCustomerDirectory>;
  ownerCustomerDetail?(ownerUserId:string,venueId:string,kind:import("@leaguekick/contracts").OwnerCustomerKind,id:string,query:import("@leaguekick/contracts").OwnerCustomerHistoryQuery,now:Date):Promise<import("@leaguekick/contracts").OwnerCustomerDetail>;
  ensureAttendanceReady():Promise<void>;
  attendanceHistory(bookingId:string):Promise<import("@leaguekick/contracts").AttendanceEvent[]>;
  recordAttendance(input:import("./attendance.js").AttendanceWrite):Promise<void>;

  ensureSeriesReady():Promise<void>;
  getSeriesByKey(playerUserId:string,key:string):Promise<BookingSeriesRecord|null>;
  getSeries(id:string):Promise<BookingSeriesRecord|null>;
  listSeriesBookings(id:string):Promise<BookingDto[]>;
  listOwnerSeries?(venueId:string,query:import("@leaguekick/contracts").OwnerSeriesDirectoryQuery,now:Date):Promise<Omit<import("@leaguekick/contracts").OwnerSeriesDirectoryResponse,"generatedAt">>;
  createSeriesAtomic(input:CreateBookingSeriesInput,clock?:()=>Date):Promise<{series:BookingSeriesRecord;bookings:BookingDto[];created:boolean}>;
  actOnSeriesOccurrencesAtomic?(input:{id:string;actor:string;recordedActor?:string;owner:boolean;now:Date;request:import("@leaguekick/contracts").SeriesOccurrenceAction}):Promise<BookingDto[]>;
  cancelSeriesAtomic(input:{id:string;actor:string;playerUserId?:string;venueId?:string;now:Date;reason:string|null}):Promise<BookingDto[]>;
  /** Private review ownership, used only by the authenticated player. */
  listReviewedBookingIds(userId:string,venueId:string):Promise<string[]>;
  listVerifiedReviews(venueId:string,limit:number,page?:number,sort?:import("@leaguekick/contracts").VenueReviewSort,filter?:{rating?:number;unanswered?:boolean;owner?:boolean;now?:Date}):Promise<{
    averageRating:number;reviewCount:number;ratingCounts:number[];page:number;hasMore:boolean;
    reviews:import("@leaguekick/contracts").VenueReviewDto[];
    reputation?:import("@leaguekick/contracts").VenueReviewSummary["reputation"];
  }>;
  reviewDetailsReady?():Promise<boolean>;
  myReviewDetails?(userId:string,venueId:string):Promise<Pick<import("@leaguekick/contracts").MyVenueReviews,"myReviews"|"ineligibleBookingIds">>;
  editReview?(userId:string,id:string,input:import("@leaguekick/contracts").VenueReviewEdit,now:Date):Promise<import("@leaguekick/contracts").VenueReviewDto>;
  replyReview?(ownerUserId:string,id:string,input:import("@leaguekick/contracts").VenueReviewReply,now:Date):Promise<import("@leaguekick/contracts").VenueReviewDto>;
  createVerifiedReview(input:{venueId:string;bookingId:string;userId:string;
    rating:number;body:string;createdAt:Date}):Promise<import("@leaguekick/contracts").VenueReviewDto>;
  getSavedVenueTime(userId:string,venueId:string):Promise<string|null>;
  setSavedVenueTime(userId:string,venueId:string,time:string|null,now:Date):Promise<void>;
  watchVenueSlot(input:{userId:string;venueId:string;areaId:string;startsAt:Date;
    expiresAt:Date}):Promise<import("@leaguekick/contracts").VenueSlotWatchDto>;
  listVenueSlotWatches(areaId:string,startsAt:Date,now:Date):Promise<Array<import("@leaguekick/contracts").VenueSlotWatchDto & {userId:string}>>;
  removeVenueSlotWatch(userId:string,watchId:string):Promise<boolean>;
  listMyVenueSlotWatches(userId:string,venueId:string,now:Date):Promise<import("@leaguekick/contracts").VenueSlotWatchDto[]>;

  listVenueDiscoveryRecords():Promise<VenueDiscoveryRecord[]>;
  /** Public aggregate only, never individual follower identities. */
  countVenueFollowers?():Promise<Map<string,number>>;
  venueRatingAggregates?(venueIds:string[]):Promise<Map<string,{averageRating:number;reviewCount:number}>>;
  listPublicVenueRecords(filters: { city?: string; province?: string; q?: string }): Promise<BookingVenueRecord[]>;
  getVenueRecord(venueId: string): Promise<BookingVenueRecord | null>;
  getVenueRecordByAreaId(areaId: string): Promise<BookingVenueRecord | null>;
  getOwnerVenueRecord(ownerUserId: string): Promise<BookingVenueRecord | null>;
  listOccupancies(venueId: string, startsAt: Date, endsAt: Date): Promise<OccupancyRecord[]>;
  listActivePromotionPrices(venueId: string, startsAt: Date, endsAt: Date, now: Date): Promise<PromotionPriceRecord[]>;
  createBookingAtomic(input: CreateBookingRecordInput,clock?:()=>Date): Promise<BookingDto>;
  createBlockAtomic(input: {
    venueId: string;
    areaId: string;
    ownerUserId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
  }): Promise<VenueBlockDto>;
  updateBlockAtomic(input: {
    blockId: string;
    venueId: string;
    areaId: string;
    ownerUserId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
  }): Promise<VenueBlockDto | null>;
  deleteBlock(ownerUserId: string, blockId: string): Promise<boolean>;
  getBooking(bookingId: string): Promise<BookingDto | null>;
  getBookingByIdempotency(createdByUserId: string, idempotencyKey: string): Promise<BookingDto | null>;
  listPlayerBookings(playerUserId: string): Promise<BookingDto[]>;
  listVenueBookings(venueId: string, startsAt: Date, endsAt: Date): Promise<BookingDto[]>;
  listOwnerBookingDirectory(venueId:string,filters:OwnerBookingDirectoryFilters):Promise<OwnerBookingDirectoryPage>;
  /** Approval inbox: includes pending requests across all dates, not just
   * the owner calendar's currently selected day/week/month. */
  listPendingOnlineVenueBookings(venueId: string): Promise<BookingDto[]>;
  listVenueBlocks(venueId: string, startsAt: Date, endsAt: Date): Promise<VenueBlockDto[]>;
  confirmBooking(bookingId: string, confirmedAt: Date): Promise<BookingDto>;
  cancelBooking(input: { bookingId: string; cancelledByUserId: string; reason: string | null; cancelledAt: Date }): Promise<BookingDto>;
}

export function toPublicVenueDto(venue: BookingVenueRecord): PublicVenueDto {
  return {
    id: venue.id,
    name: venue.name,
    province: venue.province,
    city: venue.city,
    address: venue.address,
    publicPhone: venue.publicPhone,
    whatsappPhone: venue.whatsappPhone ?? null,
    pageProfileImageUrl: venue.pageProfileImageUrl ?? null,
    pageCoverImageUrl: venue.pageCoverImageUrl ?? null,
    pageBio: venue.pageBio ?? null,
    latitude: venue.latitude,
    longitude: venue.longitude,
    timezone: venue.timezone,
    bookingMode: venue.bookingMode,
    onlineBookingEnabled: venue.onlineBookingEnabled,
    minimumBookingNoticeMinutes: venue.minimumBookingNoticeMinutes,
    maximumAdvanceBookingDays: venue.maximumAdvanceBookingDays,
    cancellationPolicy: venue.cancellationPolicy,
    verificationStatus:venue.verificationStatus??"PENDING",
    amenities:venue.amenities??[],
    houseRules:venue.houseRules??null,
    openingHours:venue.openingHours,
    areas: venue.areas.filter((area) => area.active).map((area) => ({
      id: area.id,
      name: area.name,
      defaultSessionDurationMinutes: area.defaultSessionDurationMinutes,
      basePriceAfn: area.basePriceAfn,
    })),
  };
}

export type { ManualBookingRequest };
