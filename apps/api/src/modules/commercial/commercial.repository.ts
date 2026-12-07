import type { Database } from "@leaguekick/database";
import {
  auditLogs,
  bookings,
  competitionMatches,
  competitions,
  competitionTeams,
  platformSettings,
  socialPostComments,
  socialPostLikes,
  socialPosts,
  subscriptionPayments,
  paidEntitlementPayments,
  userRoles,
  users,
  venueAreas,
  venueBlocks,
  venueFollows,
  venueOpeningHours,
  venuePosts,
  venuePromotions,
  venueTimetableExceptions,
  venueTimetablePeriods,
  venueTimetables,
  venueSubscriptions,
  venues,
} from "@leaguekick/database";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type {
  AdminAuditLogDto,
  AdminUserDto,
  AdminVenueDto,
  SubscriptionPaymentDto,
  UserRole,
  VenueOpeningHourInput,
} from "@leaguekick/contracts";
import { errors } from "../../lib/errors.js";
import {DrizzleAdminAnalyticsRepository} from "./admin-analytics.repository.js";
import { DrizzleAdminUsersRepository } from "./admin-users.repository.js";
import { DrizzleAdminOperationsRepository } from "./admin-operations.repository.js";
import {DrizzleSubscriptionDirectory} from "./subscription-directory.repository.js";
import { DrizzleAdminBillingRepository } from "./admin-billing.repository.js";
import {DrizzleAdminGovernanceRepository} from "./admin-governance.repository.js";
import { evaluateVenueEntitlement,hasPremiumWriteAccess } from "../billing/entitlement.js";
import {addSubscriptionMonths,lockBillingAccounts} from "../billing/subscription-lifecycle.js";
import type {
  CommercialRepository,
  CommercialSettingsRecord,
  CommercialSubscriptionRecord,
  CommercialVenueRecord,
  OwnerAnalyticsSnapshot,
} from "./commercial.types.js";

function trimDbTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null;
}

function subscriptionRecord(
  row: typeof venueSubscriptions.$inferSelect | undefined,
): CommercialSubscriptionRecord | null {
  if (!row) return null;
  return {
    venueId: row.venueId,
    status: row.status,
    trialStartedAt: row.trialStartedAt,
    trialEndsAt: row.trialEndsAt,
    activeUntil: row.activeUntil,
  };
}

function paymentDto(row: typeof subscriptionPayments.$inferSelect): SubscriptionPaymentDto {
  return {
    id: row.id,
    venueId: row.venueId,
    amountAfn: row.amountAfn,
    periodStartsAt: row.periodStartsAt.toISOString(),
    periodEndsAt: row.periodEndsAt.toISOString(),
    provider: row.provider,
    providerReference: row.providerReference,
    status: row.status,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

function auditDto(row: typeof auditLogs.$inferSelect): AdminAuditLogDto {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  };
}


function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "23505";
}

export class DrizzleCommercialRepository implements CommercialRepository {
  constructor(private readonly db: Database) {}

  private async hydrateVenue(row: typeof venues.$inferSelect): Promise<CommercialVenueRecord> {
    const [subscription] = await this.db
      .select()
      .from(venueSubscriptions)
      .where(eq(venueSubscriptions.venueId, row.id))
      .limit(1);

    return {
      id: row.id,
      ownerUserId: row.ownerUserId,
      name: row.name,
      province: row.province,
      city: row.city,
      address: row.address,
      timezone: row.timezone,
      status: row.status,
      verificationStatus: row.verificationStatus,
      createdAt: row.createdAt,
      subscription: subscriptionRecord(subscription),
    };
  }

  async getOwnerVenue(ownerUserId: string) {
    const [row] = await this.db
      .select()
      .from(venues)
      .where(eq(venues.ownerUserId, ownerUserId))
      .limit(1);
    return row ? this.hydrateVenue(row) : null;
  }

  async getVenue(venueId: string) {
    const [row] = await this.db.select().from(venues).where(eq(venues.id, venueId)).limit(1);
    return row ? this.hydrateVenue(row) : null;
  }

  async getSettings(): Promise<CommercialSettingsRecord | null> {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.id, "default")).limit(1);
    return row ? {
      monthlyPriceAfn: row.monthlyPriceAfn,
      annualPriceAfn: row.annualPriceAfn,
      trialDurationHours: row.trialDurationHours,
      featureFlags: row.featureFlags,
      notificationTemplates: row.notificationTemplates,
      updatedAt: row.updatedAt,
    } : null;
  }

  async listPayments(venueId: string) {
    const rows = await this.db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.venueId, venueId))
      .orderBy(desc(subscriptionPayments.createdAt))
      .limit(100);
    return rows.map(paymentDto);
  }

  async requestReactivation(ownerUserId: string, venueId: string, createdAt: Date) {
    await this.db.insert(auditLogs).values({
      actorUserId: ownerUserId,
      action: "SUBSCRIPTION_REACTIVATION_REQUESTED",
      targetType: "VENUE",
      targetId: venueId,
      metadata: { source: "OWNER_APP" },
      createdAt,
    });
  }

  async analyticsSnapshot(
    ownerUserId: string,
    startsAt: Date,
    endsAt: Date,
    from: string,
    to: string,
  ): Promise<OwnerAnalyticsSnapshot | null> {
    const venue = await this.getOwnerVenue(ownerUserId);
    if (!venue) return null;

    const [
      areaRows,
      hourRows,
      bookingRows,
      timetableRows,
      exceptionRows,
      blockRows,
      promotionRows,
      followerRows,
      postRows,
      competitionRows,
      competitionMatchRows,
    ] = await Promise.all([
      this.db
        .select({ id: venueAreas.id })
        .from(venueAreas)
        .where(and(eq(venueAreas.venueId, venue.id), eq(venueAreas.active, true))),
      this.db
        .select()
        .from(venueOpeningHours)
        .where(eq(venueOpeningHours.venueId, venue.id)),
      this.db
        .select({
          id: bookings.id,
          areaId: bookings.areaId,
          playerUserId: bookings.playerUserId,
          customerName: sql<null>`NULL`,
          customerPhone: sql<null>`NULL`,
          attendance:sql<"UNKNOWN"|"CHECKED_IN"|"COMPLETED"|"NO_SHOW">`coalesce((select e.state from booking_attendance_events e where e.booking_id=bookings.id order by e.revision desc limit 1),'UNKNOWN')`,
          status: bookings.status,
          source: bookings.source,
          startsAt: bookings.startsAt,
          endsAt: bookings.endsAt,
          priceAfn: bookings.priceAfn,
          cancellationReason: bookings.cancellationReason,
          cancelledAt: bookings.cancelledAt,
          createdAt: bookings.createdAt,
        })
        .from(bookings)
        .where(and(
          eq(bookings.venueId, venue.id),
          gte(bookings.startsAt, startsAt),
          lt(bookings.startsAt, endsAt),
        )),
      this.db
        .select()
        .from(venueTimetables)
        .where(and(
          eq(venueTimetables.venueId, venue.id),
          or(eq(venueTimetables.status, "PUBLISHED"), eq(venueTimetables.status, "ARCHIVED")),
        )),
      this.db
        .select()
        .from(venueTimetableExceptions)
        .where(eq(venueTimetableExceptions.venueId, venue.id)),
      this.db
        .select({ areaId: venueBlocks.areaId, startsAt: venueBlocks.startsAt, endsAt: venueBlocks.endsAt })
        .from(venueBlocks)
        .where(and(
          eq(venueBlocks.venueId, venue.id),
          gte(venueBlocks.startsAt, startsAt),
          lt(venueBlocks.startsAt, endsAt),
        )),
      this.db
        .select({
          id: venuePromotions.id,
          areaId: venuePromotions.areaId,
          startsAt: venuePromotions.startsAt,
          endsAt: venuePromotions.endsAt,
          originalPriceAfn: venuePromotions.originalPriceAfn,
          discountedPriceAfn: venuePromotions.discountedPriceAfn,
          status: venuePromotions.status,
          createdAt: venuePromotions.createdAt,
        })
        .from(venuePromotions)
        .where(and(
          eq(venuePromotions.venueId, venue.id),
          gte(venuePromotions.startsAt, startsAt),
          lt(venuePromotions.startsAt, endsAt),
        )),
      this.db
        .select({ createdAt: venueFollows.createdAt })
        .from(venueFollows)
        .where(eq(venueFollows.venueId, venue.id)),
      this.db
        .select({ id: socialPosts.id, publishedAt: socialPosts.publishedAt })
        .from(socialPosts)
        .where(and(
          eq(socialPosts.entityType, "VENUE"),
          eq(socialPosts.entityId, venue.id),
          eq(socialPosts.status, "PUBLISHED"),
          gte(socialPosts.publishedAt, startsAt),
          lt(socialPosts.publishedAt, endsAt),
        )),
      this.db
        .select({
          id: competitions.id,
          status: competitions.status,
          registrationFeeAfn: competitions.registrationFeeAfn,
          startsAt: competitions.startsAt,
          completedAt: competitions.completedAt,
          createdAt: competitions.createdAt,
        })
        .from(competitions)
        .where(eq(competitions.venueId, venue.id)),
      this.db
        .select({
          competitionId: competitionMatches.competitionId,
          status: competitionMatches.status,
          startsAt: competitionMatches.startsAt,
          endsAt: competitionMatches.endsAt,
        })
        .from(competitionMatches)
        .where(and(
          eq(competitionMatches.venueId, venue.id),
          gte(competitionMatches.startsAt, startsAt),
          lt(competitionMatches.startsAt, endsAt),
        )),
    ]);

    const timetableIds = timetableRows.map((item) => item.id);
    const postIds = postRows.map((item) => item.id);
    const competitionIds = competitionRows.map((item) => item.id);

    const [periodRows, likeRows, commentRows, competitionTeamRows] = await Promise.all([
      timetableIds.length
        ? this.db.select().from(venueTimetablePeriods).where(inArray(venueTimetablePeriods.timetableId, timetableIds))
        : Promise.resolve([]),
      postIds.length
        ? this.db.select({ postId: socialPostLikes.postId }).from(socialPostLikes).where(inArray(socialPostLikes.postId, postIds))
        : Promise.resolve([]),
      postIds.length
        ? this.db.select({ postId: socialPostComments.postId }).from(socialPostComments).where(inArray(socialPostComments.postId, postIds))
        : Promise.resolve([]),
      competitionIds.length
        ? this.db.select({
            competitionId: competitionTeams.competitionId,
            status: competitionTeams.status,
            feeStatus: competitionTeams.feeStatus,
          }).from(competitionTeams).where(inArray(competitionTeams.competitionId, competitionIds))
        : Promise.resolve([]),
    ]);

    return {
      venue,
      activeAreaCount: areaRows.length,
      openingHours: hourRows
        .map((hour): VenueOpeningHourInput => ({
          dayOfWeek: hour.dayOfWeek,
          isClosed: hour.isClosed,
          opensAt: trimDbTime(hour.opensAt),
          closesAt: trimDbTime(hour.closesAt),
        }))
        .sort((a, b) => a.dayOfWeek - b.dayOfWeek),
      bookings: bookingRows,
      timetables: timetableRows.map((row) => ({
        id: row.id,
        status: row.status as "PUBLISHED" | "ARCHIVED",
        effectiveFrom: row.effectiveFrom,
        effectiveUntil: row.effectiveUntil,
        periods: periodRows
          .filter((period) => period.timetableId === row.id)
          .map((period) => ({
            areaId: period.areaId,
            dayOfWeek: period.dayOfWeek,
            startsAt: trimDbTime(period.startsAt) ?? "00:00",
            endsAt: trimDbTime(period.endsAt) ?? "00:00",
            priceAfn: period.priceAfn,
          })),
      })),
      exceptions: exceptionRows.map((row) => ({
        date: row.date,
        areaId: row.areaId,
        isClosed: row.isClosed,
        periods: row.periods,
      })),
      blocks: blockRows,
      promotions: promotionRows,
      followerCount: followerRows.length,
      followerCreatedAt: followerRows.map((row) => row.createdAt),
      posts: postRows.map((post) => ({
        id: post.id,
        publishedAt: post.publishedAt,
        likeCount: likeRows.filter((like) => like.postId === post.id).length,
        commentCount: commentRows.filter((comment) => comment.postId === post.id).length,
      })),
      competitions: competitionRows,
      competitionTeams: competitionTeamRows,
      competitionMatches: competitionMatchRows,
    };
  }

  adminAnalytics(now:Date,days:import("@leaguekick/contracts").AdminAnalyticsDays){
    return new DrizzleAdminAnalyticsRepository(this.db).snapshot(now,days);
  }

  async adminDashboard(now: Date) {
    const [userRows, venueRows, subscriptionRows, paymentRows, bookingRows] = await Promise.all([
      this.db.select({ status: users.status }).from(users),
      this.db.select({
        status: venues.status,
        verificationStatus: venues.verificationStatus,
      }).from(venues),
      this.db.select().from(venueSubscriptions),
      this.db.select({
        amountAfn: subscriptionPayments.amountAfn,
        status: subscriptionPayments.status,
      }).from(subscriptionPayments),
      this.db.select({
        priceAfn: bookings.priceAfn,
        status: bookings.status,
      }).from(bookings),
    ]);

    let trialVenues = 0;
    let paidVenues = 0;
    let expiredVenues = 0;
    for (const row of subscriptionRows) {
      if (row.status === "TRIAL" && row.trialEndsAt && row.trialEndsAt.getTime() > now.getTime()) trialVenues += 1;
      else if (row.status === "ACTIVE" && (!row.activeUntil || row.activeUntil.getTime() > now.getTime())) paidVenues += 1;
      else expiredVenues += 1;
    }

    return {
      activeUsers: userRows.filter((row) => row.status === "ACTIVE").length,
      activeVenues: venueRows.filter((row) => row.status === "ACTIVE").length,
      pendingVenueVerifications: venueRows.filter((row) => row.verificationStatus === "PENDING").length,
      trialVenues,
      paidVenues,
      expiredVenues,
      recordedPaymentsAfn: paymentRows
        .filter((row) => row.status === "RECORDED")
        .reduce((sum, row) => sum + row.amountAfn, 0),
      bookingGmvAfn: bookingRows
        .filter((row) => row.status !== "CANCELLED")
        .reduce((sum, row) => sum + row.priceAfn, 0),
    };
  }

  private async rolesFor(userId: string): Promise<UserRole[]> {
    const rows = await this.db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, userId));
    return rows.map((row) => row.role as UserRole);
  }

  async listUsers(query?: string,page=1,pageSize=50,sort:"newest"|"oldest"="newest"): Promise<AdminUserDto[]> {
    const q = query?.trim();
    const rows = q
      ? await this.db
          .select()
          .from(users)
          .where(or(
            ilike(users.displayName, `%${q}%`),
            ilike(users.phoneE164, `%${q}%`),
            ilike(users.username, `%${q}%`),
          ))
          .orderBy(sort==="oldest"?asc(users.createdAt):desc(users.createdAt))
          .limit(pageSize).offset((page-1)*pageSize)
      : await this.db.select().from(users).orderBy(sort==="oldest"?asc(users.createdAt):desc(users.createdAt)).limit(pageSize).offset((page-1)*pageSize);

    return Promise.all(rows.map(async (row) => ({
      id: row.id,
      displayName: row.displayName,
      username: row.username,
      phone: row.phoneE164??"",
      status: row.status,
      roles: await this.rolesFor(row.id),
      createdAt: row.createdAt.toISOString(),
    })));
  }

  listUsersPageFiltered(query:string|undefined,page:number,pageSize:number,sort:"newest"|"oldest",filters:import("@leaguekick/contracts").AdminUserDirectoryFilter){
    return new DrizzleAdminUsersRepository(this.db).page(query,page,pageSize,sort,filters);
  }
  listUsersFiltered(query:string|undefined,page:number,pageSize:number,sort:"newest"|"oldest",filters:import("@leaguekick/contracts").AdminUserDirectoryFilter){
    return new DrizzleAdminUsersRepository(this.db).listUsers(query,page,pageSize,sort,filters);
  }
  countUsersFiltered(query:string|undefined,filters:import("@leaguekick/contracts").AdminUserDirectoryFilter){
    return new DrizzleAdminUsersRepository(this.db).countUsers(query,filters);
  }
  getUserDetail(userId:string){
    return new DrizzleAdminUsersRepository(this.db).detail(userId);
  }
  revokeUserSessions(actorUserId:string,userId:string,reason:string,now:Date){
    return new DrizzleAdminUsersRepository(this.db).revokeSessions(actorUserId,userId,reason,now);
  }
  noteUser(actorUserId:string,userId:string,note:string,reason:string,now:Date){
    return new DrizzleAdminUsersRepository(this.db).addNote(actorUserId,userId,note,reason,now);
  }

  subscriptionDirectory(filters:import("@leaguekick/contracts").AdminSubscriptionDirectoryFilter,now:Date){return new DrizzleSubscriptionDirectory(this.db).page(filters,now);}
  billingReport(filters:import("@leaguekick/contracts").AdminBillingFilters,now:Date){return new DrizzleAdminBillingRepository(this.db).report(filters,now);}
  billingReconcile(actor:string,id:string,input:import("@leaguekick/contracts").AdminBillingReconcile,now:Date){return new DrizzleAdminBillingRepository(this.db).reconcile(actor,id,input,now);}
  billingCsv(filters:import("@leaguekick/contracts").AdminBillingFilters){return new DrizzleAdminBillingRepository(this.db).csv(filters);}
  billingReceipts(filters:import("@leaguekick/contracts").AdminBillingFilters){
    return new DrizzleAdminBillingRepository(this.db).list(filters);
  }
  billingSummary(filters:import("@leaguekick/contracts").AdminBillingFilters,now:Date){
    return new DrizzleAdminBillingRepository(this.db).summary(filters,now);
  }
  voidPaidReceipt(actorUserId:string,id:string,reason:string,now:Date){
    return new DrizzleAdminBillingRepository(this.db).voidPaidReceipt(actorUserId,id,reason,now);
  }

  operationsPage(kind:import("@leaguekick/contracts").AdminOperationKind,
    filter:import("@leaguekick/contracts").AdminOperationFilters){
    return new DrizzleAdminOperationsRepository(this.db).list(kind,filter);
  }
  operationDetail(kind:import("@leaguekick/contracts").AdminOperationKind,id:string){
    return new DrizzleAdminOperationsRepository(this.db).detail(kind,id);
  }
  operationDuplicates(){return new DrizzleAdminOperationsRepository(this.db).duplicates();}
  adminCases(filters:{state?:"OPEN"|"UNDER_REVIEW"|"RESOLVED"|undefined;
    targetType?:import("@leaguekick/contracts").AdminOperationKind|undefined;page:number;pageSize:number}){
    return new DrizzleAdminOperationsRepository(this.db).cases(filters);
  }
  targetAdminCases(kind:import("@leaguekick/contracts").AdminOperationKind,id:string){
    return new DrizzleAdminOperationsRepository(this.db).targetCases(kind,id);
  }
  openAdminCase(actor:string,kind:import("@leaguekick/contracts").AdminOperationKind,
    id:string,reason:string,note:string,now:Date){
    return new DrizzleAdminOperationsRepository(this.db).createCase(actor,kind,id,reason,note,now);
  }
  updateAdminCase(actor:string,id:string,state:"OPEN"|"UNDER_REVIEW"|"RESOLVED",
    reason:string,note:string,now:Date,expectedUpdatedAt?:string){
    return new DrizzleAdminOperationsRepository(this.db).updateCase(actor,id,state,reason,note,now,expectedUpdatedAt);
  }

  async listVenues(query?: string,page=1,pageSize=50,sort:"newest"|"oldest"="newest"): Promise<AdminVenueDto[]> {
    const q = query?.trim();
    const rows = q
      ? await this.db
          .select()
          .from(venues)
          .where(or(
            ilike(venues.name, `%${q}%`),
            ilike(venues.city, `%${q}%`),
            ilike(venues.address, `%${q}%`),
          ))
          .orderBy(sort==="oldest"?asc(venues.createdAt):desc(venues.createdAt))
          .limit(pageSize).offset((page-1)*pageSize)
      : await this.db.select().from(venues).orderBy(sort==="oldest"?asc(venues.createdAt):desc(venues.createdAt)).limit(pageSize).offset((page-1)*pageSize);

    return Promise.all(rows.map(async (row) => {
      const [subscription] = await this.db
        .select()
        .from(venueSubscriptions)
        .where(eq(venueSubscriptions.venueId, row.id))
        .limit(1);
      const subscriptionState=evaluateVenueEntitlement(subscription,new Date()).state;
      return {
        id: row.id,
        ownerUserId: row.ownerUserId,
        name: row.name,
        province: row.province,
        city: row.city,
        address: row.address,
        status: row.status,
        verificationStatus: row.verificationStatus,
        subscriptionState,
        trialEndsAt: subscription?.trialEndsAt?.toISOString() ?? null,
        activeUntil: subscription?.activeUntil?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    }));
  }

  async countUsers(query?:string):Promise<number>{
    const q=query?.trim();
    const [row]=await this.db.select({total:sql<number>`count(*)::int`})
      .from(users).where(q?or(ilike(users.displayName,`%${q}%`),
        ilike(users.phoneE164,`%${q}%`),ilike(users.username,`%${q}%`)):undefined);
    return row?.total??0;
  }

  async countVenues(query?:string):Promise<number>{
    const q=query?.trim();
    const [row]=await this.db.select({total:sql<number>`count(*)::int`})
      .from(venues).where(q?or(ilike(venues.name,`%${q}%`),
        ilike(venues.city,`%${q}%`),ilike(venues.address,`%${q}%`)):undefined);
    return row?.total??0;
  }

  setUserStatus(actorUserId:string,userId:string,status:"ACTIVE"|"SUSPENDED",reason:string,now:Date){
    return new DrizzleAdminUsersRepository(this.db).setStatus(actorUserId,userId,status,reason,now);
  }

  async applyVenueAction(
    actorUserId: string,
    venueId: string,
    action: "VERIFY" | "REJECT" | "SUSPEND" | "RESTORE",
    reason: string,
    now: Date,
  ) {
    // Keep venue status, verification and audit in one transaction; never
    // commit an operation without its administrative reason.
    await this.db.transaction(async (tx) => {
      await lockBillingAccounts(tx,actorUserId);
      const [venue] = await tx.select().from(venues)
        .where(eq(venues.id, venueId)).for("update").limit(1);
      if (!venue) throw errors.badRequest("VENUE_NOT_FOUND", "Venue not found.");
      if ((action === "VERIFY" && venue.verificationStatus === "VERIFIED") ||
          (action === "REJECT" && venue.verificationStatus === "REJECTED") ||
          (action === "SUSPEND" && venue.status === "SUSPENDED") ||
          (action === "RESTORE" && venue.status !== "SUSPENDED")) {
        throw errors.conflict("VENUE_ACTION_NO_CHANGE", "Venue already has the requested status.");
      }
      if (action === "VERIFY" || action === "REJECT") {
        await tx.update(venues).set({
          verificationStatus: action === "VERIFY" ? "VERIFIED" : "REJECTED",
          verifiedAt: action === "VERIFY" ? now : null,
          verifiedByUserId: actorUserId,
          updatedAt: now,
        }).where(eq(venues.id, venueId));
      } else if (action === "SUSPEND") {
        await tx.update(venues).set({ status: "SUSPENDED", updatedAt: now })
          .where(eq(venues.id, venueId));
      } else {
        const [subscription] = await tx.select().from(venueSubscriptions)
          .where(eq(venueSubscriptions.venueId, venueId)).limit(1);
        const restoredStatus = hasPremiumWriteAccess(subscription ?? null, now)
          ? "ACTIVE" : venue.setupCompletedAt ? "READY" : "DRAFT";
        await tx.update(venues).set({ status: restoredStatus, updatedAt: now })
          .where(eq(venues.id, venueId));
      }
      const auditAction = {
        VERIFY: "VENUE_VERIFIED",
        REJECT: "VENUE_VERIFICATION_REJECTED",
        SUSPEND: "VENUE_SUSPENDED",
        RESTORE: "VENUE_RESTORED",
      }[action];
      await tx.insert(auditLogs).values({
        actorUserId, action: auditAction, targetType: "VENUE", targetId: venueId,
        metadata: {reason,previousStatus:venue.status,
          previousVerificationStatus:venue.verificationStatus}, createdAt: now,
      });
    });
  }

  async activateSubscription(input: {
    actorUserId: string;
    venueId: string;
    months: number;
    amountAfn: number;
    provider: string;
    providerReference: string | null;
    note: string | null;
    now: Date;
  }) {
    try {
      await this.db.transaction(async (tx) => {
        await lockBillingAccounts(tx,input.actorUserId);
        if(input.providerReference){
          input.providerReference=input.providerReference.trim();
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"billing:"+input.providerReference}))`);
          const [oldPaid]=await tx.select({id:paidEntitlementPayments.id})
            .from(paidEntitlementPayments)
            .where(eq(paidEntitlementPayments.providerReference,input.providerReference)).limit(1);
          const [oldVenue]=await tx.select({id:subscriptionPayments.id}).from(subscriptionPayments).where(eq(subscriptionPayments.providerReference,input.providerReference)).limit(1);
          if(oldVenue||oldPaid)throw errors.conflict("PAYMENT_REFERENCE_EXISTS",
            "This payment reference was already recorded.");
        }
        const [venue] = await tx.select().from(venues).where(eq(venues.id, input.venueId)).for("update").limit(1);
        if (!venue) throw errors.badRequest("VENUE_NOT_FOUND", "Venue not found.");

        const [current] = await tx
          .select()
          .from(venueSubscriptions)
          .where(eq(venueSubscriptions.venueId, input.venueId))
          .for("update").limit(1);
        if(current?.status==="ACTIVE"&&!current.activeUntil)throw errors.conflict("UNLIMITED_SUBSCRIPTION_ACTIVE","Existing unlimited venue access must be reviewed before recording a finite renewal.");
        const startsAt = current?.status === "ACTIVE" && current.activeUntil && current.activeUntil.getTime() > input.now.getTime()
          ? current.activeUntil
          : input.now;
        const endsAt = addSubscriptionMonths(startsAt, input.months);

        await tx.insert(subscriptionPayments).values({
          venueId: input.venueId,
          amountAfn: input.amountAfn,
          periodStartsAt: startsAt,
          periodEndsAt: endsAt,
          provider: input.provider,
          providerReference: input.providerReference,
          note: input.note,
          recordedByUserId: input.actorUserId,
          createdAt: input.now,
        });

        await tx.insert(venueSubscriptions).values({
          venueId: input.venueId,
          status: "ACTIVE",
          trialStartedAt: current?.trialStartedAt ?? null,
          trialEndsAt: current?.trialEndsAt ?? null,
          activeUntil: endsAt,
          updatedAt: input.now,
        }).onConflictDoUpdate({
          target: venueSubscriptions.venueId,
          set: {
            status: "ACTIVE",
            activeUntil: endsAt,
            cancelledAt: null,
            updatedAt: input.now,
          },
        });

        if (venue.status !== "SUSPENDED") {
          await tx.update(venues).set({ status: "ACTIVE", updatedAt: input.now }).where(eq(venues.id, input.venueId));
        }

        await tx.insert(auditLogs).values({
          actorUserId: input.actorUserId,
          action: "SUBSCRIPTION_ACTIVATED",
          targetType: "VENUE",
          targetId: input.venueId,
          metadata: {
            months: input.months,
            amountAfn: input.amountAfn,
            provider: input.provider,
            providerReference: input.providerReference,
            periodStartsAt: startsAt.toISOString(),
            periodEndsAt: endsAt.toISOString(),
          },
          createdAt: input.now,
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw errors.conflict("PAYMENT_REFERENCE_EXISTS", "That payment provider reference has already been recorded.");
      }
      throw error;
    }
  }

  async extendTrial(actorUserId: string, venueId: string, hours: number, reason: string, now: Date) {
    await this.db.transaction(async (tx) => {
    await lockBillingAccounts(tx,actorUserId);
    const [venue]=await tx.select({status:venues.status}).from(venues).where(eq(venues.id,venueId)).for("update").limit(1);
    if(!venue)throw errors.badRequest("VENUE_NOT_FOUND","Venue not found.");
    const [current] = await tx.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId, venueId)).for("update").limit(1);
    if (!current) throw errors.badRequest("TRIAL_NOT_FOUND", "This venue has no trial to extend.");
    if (current.status === "ACTIVE" && (!current.activeUntil || current.activeUntil.getTime() > now.getTime())) {
      throw errors.conflict("PAID_SUBSCRIPTION_ACTIVE", "An active paid subscription does not need a trial extension.");
    }

    const base = current.trialEndsAt && current.trialEndsAt.getTime() > now.getTime() ? current.trialEndsAt : now;
    const trialEndsAt = new Date(base.getTime() + hours * 60 * 60 * 1000);
      await tx.update(venueSubscriptions).set({
        status: "TRIAL",
        trialStartedAt: current.trialStartedAt ?? now,
        trialEndsAt,
        activeUntil: null,
        cancelledAt: null,
        updatedAt: now,
      }).where(eq(venueSubscriptions.venueId, venueId));
      if (venue.status !== "SUSPENDED") {
        await tx.update(venues).set({ status: "ACTIVE", updatedAt: now }).where(eq(venues.id, venueId));
      }
      await tx.insert(auditLogs).values({
        actorUserId,
        action: "TRIAL_EXTENDED",
        targetType: "VENUE",
        targetId: venueId,
        metadata: { hours, reason, trialEndsAt: trialEndsAt.toISOString() },
        createdAt: now,
      });
    });
  }

  async voidPayment(actorUserId: string, paymentId: string, reason: string, now: Date) {
    // Voiding corrects the financial ledger, never retroactively edits the
    // historical entitlement or an existing confirmed reservation.
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      const [current]=await tx.select().from(subscriptionPayments)
        .where(eq(subscriptionPayments.id,paymentId)).for("update").limit(1);
      if(!current)throw errors.badRequest("PAYMENT_NOT_FOUND","Payment record not found.");
      if(current.status!=="RECORDED")
        throw errors.conflict("PAYMENT_ALREADY_VOIDED","Payment was already voided.");
      await tx.update(subscriptionPayments).set({
        status:"VOIDED",voidedAt:now,voidedByUserId:actorUserId,
      }).where(eq(subscriptionPayments.id,paymentId));
      await tx.insert(auditLogs).values({
        actorUserId,action:"PAYMENT_VOIDED",targetType:"SUBSCRIPTION_PAYMENT",
        targetId:paymentId,metadata:{reason,venueId:current.venueId,amountAfn:current.amountAfn},
        createdAt:now,
      });
    });
  }

  async updateSettings(
    actorUserId:string,
    input:import("@leaguekick/contracts").PlatformSettingsUpdateRequest,
    now:Date,
  ):Promise<CommercialSettingsRecord>{
    const {reason,expectedUpdatedAt,...next}=input;
    return this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      // A transaction-scoped advisory lock also serializes the very first
      // update before the singleton configuration row exists.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('platform:configuration'))`);
      const [previous]=await tx.select().from(platformSettings)
        .where(eq(platformSettings.id,"default")).for("update").limit(1);
      if(previous&&previous.updatedAt.toISOString()!==expectedUpdatedAt)
        throw errors.conflict("SETTINGS_STALE",
          "Configuration changed since it was opened. Reload before saving.");
      const before={monthlyPriceAfn:previous?.monthlyPriceAfn??1000,
        annualPriceAfn:previous?.annualPriceAfn??12000,
        trialDurationHours:previous?.trialDurationHours??72,
        featureFlags:previous?.featureFlags??{},
        notificationTemplates:previous?.notificationTemplates??{}};
      const changedKeys=(Object.keys(next) as Array<keyof typeof next>)
        .filter(k=>JSON.stringify(next[k])!==JSON.stringify(before[k]));
      if(changedKeys.length===0)throw errors.conflict("SETTINGS_UNCHANGED",
        "No configuration changes were made.");
      const updatedAt=new Date(Math.max(now.getTime(),
        (previous?.updatedAt.getTime()??0)+1));
      const [row]=await tx.insert(platformSettings).values({
        id:"default",...next,updatedByUserId:actorUserId,updatedAt,
      }).onConflictDoUpdate({target:platformSettings.id,
        set:{...next,updatedByUserId:actorUserId,updatedAt}}).returning();
      if(!row)throw new Error("Platform settings could not be saved.");
      await tx.insert(auditLogs).values({
        actorUserId,action:"PLATFORM_SETTINGS_UPDATED",targetType:"PLATFORM_SETTINGS",
        targetId:"default",
        metadata:{reason,changedKeys,
          oldMonthlyPriceAfn:before.monthlyPriceAfn,newMonthlyPriceAfn:next.monthlyPriceAfn,
          oldAnnualPriceAfn:before.annualPriceAfn,newAnnualPriceAfn:next.annualPriceAfn,
          oldTrialDurationHours:before.trialDurationHours,
          newTrialDurationHours:next.trialDurationHours,
          featureFlagKeys:Object.keys(next.featureFlags),
          notificationTemplateKeys:Object.keys(next.notificationTemplates),
          previousVersion:previous?.updatedAt.toISOString()??null,
          nextVersion:updatedAt.toISOString(),
        },createdAt:updatedAt,
      });
      return {monthlyPriceAfn:row.monthlyPriceAfn,annualPriceAfn:row.annualPriceAfn,
        trialDurationHours:row.trialDurationHours,featureFlags:row.featureFlags,
        notificationTemplates:row.notificationTemplates,updatedAt:row.updatedAt};
    });
  }

  auditPage(filters:import("@leaguekick/contracts").AdminAuditFilter){
    return new DrizzleAdminGovernanceRepository(this.db).auditPage(filters);
  }
  auditCsv(filters:import("@leaguekick/contracts").AdminAuditFilter){
    return new DrizzleAdminGovernanceRepository(this.db).csv(filters);
  }
  diagnostics(now:Date){
    return new DrizzleAdminGovernanceRepository(this.db).diagnostics(now);
  }

  async listAuditLogs() {
    // Legacy endpoint must be no less privacy-preserving than the paged UI.
    return (await new DrizzleAdminGovernanceRepository(this.db)
      .auditPage({page:1,pageSize:100})).items;
  }

  async addSupportNote(
    actorUserId: string,
    targetType: "USER" | "VENUE",
    targetId: string,
    note: string,
    now: Date,
  ) {
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      const target=targetType==="USER"?await tx.select({id:users.id}).from(users).where(eq(users.id,targetId)).for("key share").limit(1):await tx.select({id:venues.id}).from(venues).where(eq(venues.id,targetId)).for("key share").limit(1);
      if(!target.length)throw errors.badRequest("TARGET_NOT_FOUND","Support target not found.");
      await tx.insert(auditLogs).values({
        actorUserId,
        action: "SUPPORT_NOTE_ADDED",
        targetType,
        targetId,
        metadata: { note },
        createdAt: now,
      });
    });
  }

  async unpublishPost(actorUserId: string, postId: string, reason: string, now: Date) {
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      const [updated] = await tx.update(venuePosts).set({
        status: "UNPUBLISHED",
        unpublishedAt: now,
        updatedAt: now,
      }).where(eq(venuePosts.id, postId)).returning({ id: venuePosts.id });
      if (!updated) throw errors.badRequest("POST_NOT_FOUND", "Post not found.");
      await tx.update(socialPosts).set({
        status: "UNPUBLISHED",
        unpublishedAt: now,
        updatedAt: now,
      }).where(eq(socialPosts.legacyVenuePostId, postId));
      await tx.insert(auditLogs).values({
        actorUserId,
        action: "POST_MODERATED_UNPUBLISHED",
        targetType: "VENUE_POST",
        targetId: postId,
        metadata: { reason },
        createdAt: now,
      });
    });
  }

  async closePromotion(actorUserId: string, promotionId: string, reason: string, now: Date) {
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorUserId);
      const [updated] = await tx.update(venuePromotions).set({
        status: "CLOSED",
        closedAt: now,
        closeReason: "ADMIN_MODERATION",
        updatedAt: now,
      }).where(eq(venuePromotions.id, promotionId)).returning({ id: venuePromotions.id });
      if (!updated) throw errors.badRequest("PROMOTION_NOT_FOUND", "Promotion not found.");
      await tx.insert(auditLogs).values({
        actorUserId,
        action: "PROMOTION_MODERATED_CLOSED",
        targetType: "VENUE_PROMOTION",
        targetId: promotionId,
        metadata: { reason },
        createdAt: now,
      });
    });
  }
}
