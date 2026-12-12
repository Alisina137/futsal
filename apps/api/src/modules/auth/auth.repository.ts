import type { ClientPlatform } from "@leaguekick/contracts/platform-access";
import type { AdminRoleSubscriptionDto, PaidRole, RoleSubscriptionOfferDto, UserRole } from "@leaguekick/contracts";
import { normalizeAfghanistanPhone, paidRoleSchema } from "@leaguekick/contracts";
import type { Database } from "@leaguekick/database";
import { accountProfileImages, auditLogs, paidEntitlementPayments, paidRolePrices, subscriptionPayments, passwordResetChallenges, emailVerificationChallenges, roleSubscriptions, sessions, userRoles, users, venueReferees, venueSubscriptions, venues, teams } from "@leaguekick/database";
import { and, desc, eq, gt, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { errors } from "../../lib/errors.js";
import type { AuthRepository, AuthUserRecord, CreateUserInput, EmailVerificationChallengeRecord, PasswordResetChallengeRecord, SessionRecord, UpdateAccountProfileInput } from "./auth.types.js";
import {addSubscriptionMonths,lockBillingAccounts} from "../billing/subscription-lifecycle.js";
import {rolesWithActiveTeamPlayer} from "./player-role-from-teams.js";

function uniqueConstraint(error: unknown, depth = 0): string | null {
  if (depth > 4 || typeof error !== "object" || error === null) return null;
  const candidate = error as { code?: unknown; constraint?: unknown; cause?: unknown };
  if (candidate.code === "23505") {
    return typeof candidate.constraint === "string" ? candidate.constraint : "";
  }
  return uniqueConstraint(candidate.cause, depth + 1);
}

export class DrizzleAuthRepository implements AuthRepository {
  constructor(private readonly db: Database) {}

  /** One live snapshot of only authorization facts, never a password/profile payload. */
  async accessSnapshot(userId:string,sessionId?:string,at=new Date()){
    const [row]=await this.db.select({
      status:users.status,revokedAt:users.sessionsRevokedAt,
      sessionActive:sql<boolean>`exists(select 1 from sessions s where s.user_id=${userId}::uuid and s.id=${sessionId??null}::uuid and s.revoked_at is null and s.expires_at>${at})`,
      clientPlatform:sql<ClientPlatform|null>`(select s.client_platform from sessions s where s.user_id=${userId}::uuid and s.id=${sessionId??null}::uuid)`,
      grants:sql<UserRole[]>`array(select ur.role::text from user_roles ur where ur.user_id=${userId}::uuid and (ur.role not in ('VENUE_OWNER','TEAM_MANAGER','COMPETITION_ADMIN') or exists(select 1 from role_subscriptions rs where rs.user_id=ur.user_id and rs.role::text=ur.role::text and rs.status='ACTIVE' and rs.active_until>${at})) order by ur.role::text)`,
      managedStaff:sql<boolean>`exists(select 1 from venue_staff_memberships m where m.user_id=${userId}::uuid)`,
      staffLocked:sql<boolean>`exists(select 1 from venue_staff_memberships m where m.user_id=${userId}::uuid and (m.status<>'ACTIVE' or m.must_change_credentials or not exists(select 1 from venues v join users o on o.id=v.owner_user_id join user_roles ur on ur.user_id=o.id and ur.role='VENUE_OWNER' join role_subscriptions rs on rs.user_id=o.id and rs.role='VENUE_OWNER' join venue_subscriptions vs on vs.venue_id=v.id where v.id=m.venue_id and v.status='ACTIVE' and o.status='ACTIVE' and rs.status='ACTIVE' and rs.active_until>${at} and ((vs.status='ACTIVE' and (vs.active_until is null or vs.active_until>${at})) or (vs.status='TRIAL' and vs.trial_ends_at>${at}))) or not exists(select 1 from user_roles sr where sr.user_id=m.user_id and sr.role='VENUE_STAFF')))`,
      referee:sql<boolean>`exists(select 1 from venue_referees vr where vr.user_id=${userId}::uuid)`,
      player:sql<boolean>`exists(select 1 from team_memberships tm join teams t on t.id=tm.team_id where tm.user_id=${userId}::uuid and tm.status='ACTIVE' and tm.role in ('PLAYER','CAPTAIN') and t.status='ACTIVE' and (t.offline_venue_id is null or t.claimed_at is not null))`,
    }).from(users).where(eq(users.id,userId)).limit(1);
    if(!row)return {status:null,revokedAt:null,sessionActive:false,clientPlatform:null,roles:[] as UserRole[]};
    if(row.staffLocked)return {status:row.status==="DELETED"?"DELETED" as const:"SUSPENDED" as const,revokedAt:row.revokedAt,sessionActive:false,clientPlatform:row.clientPlatform,roles:[] as UserRole[]};
    if(row.managedStaff)return {status:row.status,revokedAt:row.revokedAt,sessionActive:row.sessionActive,clientPlatform:row.clientPlatform,roles:["VENUE_STAFF"] as UserRole[]};
    const granted=[...row.grants];
    if(row.referee&&!granted.includes("REFEREE"))granted.push("REFEREE");
    return {status:row.status,revokedAt:row.revokedAt,sessionActive:row.sessionActive,clientPlatform:row.clientPlatform,roles:rolesWithActiveTeamPlayer(granted,row.player)};
  }

  private async rolesFor(userId:string):Promise<UserRole[]>{
    return (await this.accessSnapshot(userId)).roles;
  }

  private async hydrate(row: typeof users.$inferSelect): Promise<AuthUserRecord> {
    const snapshot=await this.accessSnapshot(row.id);
    return {
      id: row.id,
      displayName: row.displayName,
      username: row.username,
      usernameNormalized: row.usernameNormalized,
      phoneE164: row.phoneE164 ?? "",
      profileImageUrl: row.profileImageUrl,
      age: row.age,
      emailNormalized: row.emailNormalized,
      emailVerifiedAt: row.emailVerifiedAt,
      city: row.city,
      bio: row.bio,
      defaultLatitude:row.defaultLatitude,
      defaultLongitude:row.defaultLongitude,
      lastCredentialResetAt: row.lastCredentialResetAt,
      passwordHash: row.passwordHash,
      preferredLanguage: row.preferredLanguage,
      status: snapshot.status??row.status,
      roles: snapshot.roles,
    };
  }

  async findUserByIdentifier(identifier: string): Promise<AuthUserRecord | null> {
    const raw = identifier.trim().toLowerCase();
    const [row] = await this.db.select().from(users).where(
      raw.includes("@")
        ? and(eq(users.emailNormalized, raw), isNotNull(users.emailVerifiedAt))
        : eq(users.usernameNormalized, raw),
    ).limit(1);

    return row ? this.hydrate(row) : null;
  }

  async getSessionsRevokedAt(userId: string): Promise<Date | null> {
    const [row] = await this.db.select({ revokedAt: users.sessionsRevokedAt })
      .from(users).where(eq(users.id, userId)).limit(1);
    return row?.revokedAt ?? null;
  }

  async getUserById(userId: string): Promise<AuthUserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ? this.hydrate(row) : null;
  }

  async createUser(input: CreateUserInput): Promise<AuthUserRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx.insert(users).values({
          displayName: input.displayName,
          username: input.username,
          usernameNormalized: input.usernameNormalized,
          phoneE164: input.phoneE164,
          passwordHash: input.passwordHash,
          preferredLanguage: input.preferredLanguage,
        }).returning();
        if (!row) throw new Error("Failed to create user.");
        return {
          id: row.id,
          displayName: row.displayName,
          username: row.username,
          usernameNormalized: row.usernameNormalized,
          phoneE164: row.phoneE164 ?? "",
          profileImageUrl: row.profileImageUrl,
          age: row.age,
          emailNormalized: row.emailNormalized,
          emailVerifiedAt: row.emailVerifiedAt,
          city: row.city,
          bio: row.bio,
          defaultLatitude:row.defaultLatitude,
          defaultLongitude:row.defaultLongitude,
          lastCredentialResetAt: row.lastCredentialResetAt,
          passwordHash: row.passwordHash,
          preferredLanguage: row.preferredLanguage,
          status: row.status,
          roles: [],
        };
      });
    } catch (error) {
      const constraint = uniqueConstraint(error);
      if (constraint === "users_username_normalized_uq") {
        throw errors.conflict("USERNAME_ALREADY_EXISTS", "That username is already registered.");
      }
      if (constraint === "users_phone_e164_uq") {
        throw errors.conflict("PHONE_ALREADY_EXISTS", "That phone number is already registered.");
      }
      if (constraint !== null) {
        throw errors.conflict("IDENTITY_ALREADY_EXISTS", "That phone number or username is already registered.");
      }
      throw error;
    }
  }

  async addRoles(userId: string, roles: UserRole[]): Promise<AuthUserRecord> {
    if (roles.length > 0) {
      await this.db.insert(userRoles).values(roles.map((role) => ({ userId, role }))).onConflictDoNothing();
    }
    const user = await this.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    return user;
  }

  async getPaidRolePrices():Promise<Record<PaidRole,number>>{
    const rows=await this.db.select({role:paidRolePrices.role,price:paidRolePrices.monthlyPriceAfn}).from(paidRolePrices);
    const prices={} as Record<PaidRole,number>;
    for(const row of rows){const role=paidRoleSchema.parse(row.role);prices[role]=row.price;}
    if(paidRoleSchema.options.some(role=>!Number.isSafeInteger(prices[role])||prices[role]<1))throw errors.conflict("SUBSCRIPTION_PRICE_UNAVAILABLE","Subscription pricing is temporarily unavailable.");
    return prices;
  }

  async updatePaidRolePrice(actorId:string,role:PaidRole,monthlyPriceAfn:number,now:Date,expectedMonthlyPriceAfn?:number){
    if(!Number.isSafeInteger(monthlyPriceAfn)||monthlyPriceAfn<1||monthlyPriceAfn>1000000)throw errors.badRequest("INVALID_SUBSCRIPTION_PRICE","Enter a valid monthly price.");
    await this.db.transaction(async tx=>{
      await lockBillingAccounts(tx,actorId);
      const [previous]=await tx.select().from(paidRolePrices).where(eq(paidRolePrices.role,role)).for("update").limit(1);
      if(!previous)throw errors.conflict("SUBSCRIPTION_PRICE_UNAVAILABLE","Subscription pricing is temporarily unavailable.");
      if(expectedMonthlyPriceAfn!==undefined&&previous.monthlyPriceAfn!==expectedMonthlyPriceAfn)throw errors.conflict("SUBSCRIPTION_PRICE_CHANGED","The subscription price changed. Reload before editing.");
      if(previous.monthlyPriceAfn===monthlyPriceAfn)return;
      await tx.update(paidRolePrices).set({monthlyPriceAfn,updatedAt:now,updatedByUserId:actorId}).where(eq(paidRolePrices.role,role));
      await tx.insert(auditLogs).values({actorUserId:actorId,action:"PAID_ROLE_PRICE_UPDATED",targetType:"PLATFORM_SETTINGS",targetId:actorId,metadata:{role,previousMonthlyPriceAfn:previous.monthlyPriceAfn,monthlyPriceAfn},createdAt:now});
    });
  }

  private async requireCurrentPrice(tx:Pick<Database,"select">,role:PaidRole,price:number){
    const [row]=await tx.select({price:paidRolePrices.monthlyPriceAfn}).from(paidRolePrices).where(eq(paidRolePrices.role,role)).for("share").limit(1);
    if(!row||row.price!==price)throw errors.conflict("SUBSCRIPTION_PRICE_CHANGED","The subscription price changed. Refresh before submitting.");
  }

  private async requireCompetitionEligibility(tx:Pick<Database,"select">,userId:string,role:PaidRole){
    if(role!=="COMPETITION_ADMIN")return;
    const [blocked]=await tx.select({role:userRoles.role}).from(userRoles).where(and(eq(userRoles.userId,userId),or(eq(userRoles.role,"REFEREE"),eq(userRoles.role,"PLATFORM_ADMIN"),eq(userRoles.role,"VENUE_STAFF")))).limit(1);
    if(blocked)throw errors.forbidden("COMPETITION_ADMIN_INELIGIBLE","This account cannot activate the Competition Admin role.");
  }

  private offerStatus(row: typeof roleSubscriptions.$inferSelect | undefined, now: Date) {
    if (!row) return "NONE" as const;
    if (row.status === "ACTIVE" && (!row.activeUntil || row.activeUntil.getTime() <= now.getTime())) return "EXPIRED" as const;
    return row.status;
  }

  async getRoleSubscriptionOffers(
    userId: string,
    prices: Record<PaidRole, number>,
    now: Date,
  ): Promise<RoleSubscriptionOfferDto[]> {
    const rows = await this.db.select().from(roleSubscriptions).where(eq(roleSubscriptions.userId, userId));
    return paidRoleSchema.options.map((role) => {
      const row = rows.find((item) => item.role === role);
      return {
        role,
        monthlyPriceAfn: prices[role],
        status: this.offerStatus(row, now),
        requestedAt: row?.requestedAt.toISOString() ?? null,
        activeUntil: row?.activeUntil?.toISOString() ?? null,
      };
    });
  }

  async requestRoleSubscription(
    userId: string,
    role: PaidRole,
    monthlyPriceAfn: number,
    paymentReference: string | null,
    now: Date,
  ): Promise<RoleSubscriptionOfferDto> {
    return this.db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const [account]=await tx.select({status:users.status,emailVerifiedAt:users.emailVerifiedAt}).from(users).where(eq(users.id,userId)).for("update").limit(1);
    if(account?.status!=="ACTIVE"||!account.emailVerifiedAt)throw errors.forbidden("ACCOUNT_UNAVAILABLE","An active verified account is required.");
    const [referee]=await tx.select({id:venueReferees.venueId})
      .from(venueReferees).where(eq(venueReferees.userId,userId)).limit(1);
    if(referee)throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
      "Referees cannot request a different role. Remove their referee assignment first.");
    await this.requireCompetitionEligibility(tx,userId,role);
    await this.requireCurrentPrice(tx,role,monthlyPriceAfn);
    const [current] = await tx.select().from(roleSubscriptions).where(and(
      eq(roleSubscriptions.userId, userId),
      eq(roleSubscriptions.role, role),
    )).limit(1);

    if (current && this.offerStatus(current, now) === "ACTIVE") {
      return {
        role,
        monthlyPriceAfn,
        status: "ACTIVE",
        requestedAt: current.requestedAt.toISOString(),
        activeUntil: current.activeUntil?.toISOString() ?? null,
      };
    }

    const [row] = await tx.insert(roleSubscriptions).values({
      userId,
      role,
      status: "PENDING",
      monthlyPriceAfn,
      requestedAt: now,
      activeUntil: null,
      activatedAt: null,
      activatedByUserId: null,
      paymentReference,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: [roleSubscriptions.userId, roleSubscriptions.role],
      set: {
        status: "PENDING",
        monthlyPriceAfn,
        requestedAt: now,
        activeUntil: null,
        activatedAt: null,
        activatedByUserId: null,
        paymentReference,
        updatedAt: now,
      },
    }).returning();

    if (!row) throw new Error("Role subscription request could not be saved.");
    return {
      role,
      monthlyPriceAfn,
      status: "PENDING",
      requestedAt: row.requestedAt.toISOString(),
      activeUntil: null,
    };
    });
  }

  async listAdminRoleSubscriptions(now: Date): Promise<AdminRoleSubscriptionDto[]> {
    const rows = await this.db.select({
      userId: roleSubscriptions.userId,
      role: roleSubscriptions.role,
      status: roleSubscriptions.status,
      monthlyPriceAfn: roleSubscriptions.monthlyPriceAfn,
      currentMonthlyPriceAfn:paidRolePrices.monthlyPriceAfn,
      requestedAt: roleSubscriptions.requestedAt,
      activeUntil: roleSubscriptions.activeUntil,
      paymentReference: roleSubscriptions.paymentReference,
      username: users.username,
      displayName: users.displayName,
    }).from(roleSubscriptions)
      .innerJoin(users, eq(roleSubscriptions.userId, users.id))
      .leftJoin(paidRolePrices,eq(paidRolePrices.role,roleSubscriptions.role))
      .orderBy(desc(roleSubscriptions.requestedAt));

    return rows.map((row) => ({
      userId: row.userId,
      username: row.username,
      displayName: row.displayName,
      role: row.role as PaidRole,
      monthlyPriceAfn: row.monthlyPriceAfn,
      ...(row.currentMonthlyPriceAfn!==null?{currentMonthlyPriceAfn:row.currentMonthlyPriceAfn}:{}),
      status: row.status === "ACTIVE" && (!row.activeUntil || row.activeUntil.getTime() <= now.getTime())
        ? "EXPIRED"
        : row.status,
      requestedAt: row.requestedAt.toISOString(),
      activeUntil: row.activeUntil?.toISOString() ?? null,
      paymentReference: row.paymentReference,
    }));
  }

  async activateRoleSubscription(input: {
    actorUserId: string;
    userId: string;
    role: PaidRole;
    monthlyPriceAfn: number;
    months: number;
    paymentReference: string | null;
    now: Date;
  }): Promise<AuthUserRecord> {
    const paymentReference=input.paymentReference?.trim();
    if(!paymentReference)throw errors.badRequest("PAYMENT_REFERENCE_REQUIRED",
      "Enter a payment reference before activating a paid role.");
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.userId}))`);
      await lockBillingAccounts(tx,input.actorUserId,input.userId,true);
      await this.requireCompetitionEligibility(tx,input.userId,input.role);
      await this.requireCurrentPrice(tx,input.role,input.monthlyPriceAfn);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"billing:"+paymentReference}))`);
      const [oldVenue]=await tx.select({id:subscriptionPayments.id}).from(subscriptionPayments)
        .where(eq(subscriptionPayments.providerReference,paymentReference)).limit(1);
      const [oldPaid]=await tx.select({id:paidEntitlementPayments.id}).from(paidEntitlementPayments)
        .where(eq(paidEntitlementPayments.providerReference,paymentReference)).limit(1);
      if(oldVenue||oldPaid)throw errors.conflict("PAYMENT_REFERENCE_EXISTS",
        "This payment reference was already recorded.");
      const [referee]=await tx.select({id:venueReferees.venueId})
        .from(venueReferees).where(eq(venueReferees.userId,input.userId)).limit(1);
      if(referee)throw errors.conflict("REFEREE_ROLE_EXCLUSIVE",
        "Referees cannot activate another role. Remove their referee assignment first.");
      const [current] = await tx.select().from(roleSubscriptions).where(and(
        eq(roleSubscriptions.userId, input.userId),
        eq(roleSubscriptions.role, input.role),
      )).limit(1);

      const base = current?.status === "ACTIVE" && current.activeUntil && current.activeUntil.getTime() > input.now.getTime()
        ? current.activeUntil
        : input.now;
      const activeUntil = addSubscriptionMonths(base,input.months);

      await tx.insert(roleSubscriptions).values({
        userId: input.userId,
        role: input.role,
        status: "ACTIVE",
        monthlyPriceAfn: input.monthlyPriceAfn,
        requestedAt: current?.requestedAt ?? input.now,
        activeUntil,
        activatedAt: input.now,
        activatedByUserId: input.actorUserId,
        paymentReference: paymentReference,
        updatedAt: input.now,
      }).onConflictDoUpdate({
        target: [roleSubscriptions.userId, roleSubscriptions.role],
        set: {
          status: "ACTIVE",
          monthlyPriceAfn: input.monthlyPriceAfn,
          activeUntil,
          activatedAt: input.now,
          activatedByUserId: input.actorUserId,
          paymentReference: paymentReference,
          updatedAt: input.now,
        },
      });

      await tx.insert(paidEntitlementPayments).values({
        kind:"PAID_ROLE",targetId:input.userId,userId:input.userId,role:input.role,
        amountAfn:input.monthlyPriceAfn*input.months,months:input.months,
        periodStartsAt:base,periodEndsAt:activeUntil,provider:"MANUAL",
        providerReference:paymentReference,recordedByUserId:input.actorUserId,createdAt:input.now,
      });
      await tx.insert(userRoles).values({ userId: input.userId, role: input.role }).onConflictDoNothing();

      if (input.role === "VENUE_OWNER") {
        const [venue] = await tx.select({ id: venues.id }).from(venues).where(eq(venues.ownerUserId, input.userId)).for("update").limit(1);
        if (venue) {
          const [existing]=await tx.select().from(venueSubscriptions).where(eq(venueSubscriptions.venueId,venue.id)).for("update").limit(1);
          const unlimited=existing?.status==="ACTIVE"&&!existing.activeUntil;
          const venueUntil=unlimited?null:existing?.status==="ACTIVE"&&existing.activeUntil&&existing.activeUntil>activeUntil?existing.activeUntil:activeUntil;
          await tx.insert(venueSubscriptions).values({
            venueId: venue.id,
            status: "ACTIVE",
            trialStartedAt: existing?.trialStartedAt??null,
            trialEndsAt: existing?.trialEndsAt??null,
            activeUntil:venueUntil,
            cancelledAt: null,
            updatedAt: input.now,
          }).onConflictDoUpdate({
            target: venueSubscriptions.venueId,
            set: {
              status: "ACTIVE",
              trialStartedAt: existing?.trialStartedAt??null,
              trialEndsAt: existing?.trialEndsAt??null,
              activeUntil:venueUntil,
              cancelledAt: null,
              updatedAt: input.now,
            },
          });
        }
      }

      await tx.insert(auditLogs).values({
        actorUserId: input.actorUserId,
        action: "PAID_ROLE_SUBSCRIPTION_ACTIVATED",
        targetType: "USER",
        targetId: input.userId,
        metadata: {
          role: input.role,
          months: input.months,
          monthlyPriceAfn: input.monthlyPriceAfn,
          paymentReference: input.paymentReference,
          activeUntil: activeUntil.toISOString(),
        },
        createdAt: input.now,
      });
    });

    const user = await this.getUserById(input.userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    return user;
  }

  async updateAccountProfile(userId: string, input: UpdateAccountProfileInput): Promise<AuthUserRecord> {
    try {
      const [row] = await this.db.update(users)
        .set({
          displayName: input.displayName,
          profileImageUrl: input.profileImageUrl,
          age: input.age,
          phoneE164: input.phoneE164,
          city: input.city,
          bio: input.bio,
          defaultLatitude:input.defaultLatitude,
          defaultLongitude:input.defaultLongitude,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId))
        .returning();
      if (!row) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
      return this.hydrate(row);
    } catch (error) {
      const constraint = uniqueConstraint(error);
      if (constraint === "users_phone_e164_uq") {
        throw errors.conflict("PHONE_ALREADY_EXISTS", "That phone number is already registered.");
      }
      throw error;
    }
  }

  async saveProfileImage(userId:string,asset:{publicToken:string;mimeType:string;byteSize:number;dataBase64:string}):Promise<AuthUserRecord>{
    await this.db.transaction(async tx=>{
      const imageUrl=`/api/v1/users/avatars/${userId}/${asset.publicToken}`;
      await tx.insert(accountProfileImages).values({userId,...asset,updatedAt:new Date()})
        .onConflictDoUpdate({target:accountProfileImages.userId,set:{...asset,updatedAt:new Date()}});
      const [updated]=await tx.update(users).set({profileImageUrl:imageUrl,updatedAt:new Date()})
        .where(eq(users.id,userId)).returning({id:users.id});
      if(!updated)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    });
    const updated=await this.getUserById(userId);
    if(!updated)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    return updated;
  }

  async publicProfileImage(userId:string,publicToken:string){
    const [row]=await this.db.select({
      mimeType:accountProfileImages.mimeType,
      byteSize:accountProfileImages.byteSize,
      dataBase64:accountProfileImages.dataBase64,
    }).from(accountProfileImages).where(and(
      eq(accountProfileImages.userId,userId),
      eq(accountProfileImages.publicToken,publicToken),
    )).limit(1);
    return row??null;
  }

  async getLastEmailVerificationRequestAt(userId:string):Promise<Date|null> {
    const [row]=await this.db.select({createdAt:emailVerificationChallenges.createdAt})
      .from(emailVerificationChallenges).where(eq(emailVerificationChallenges.userId,userId))
      .orderBy(desc(emailVerificationChallenges.createdAt)).limit(1);
    return row?.createdAt??null;
  }

  async createEmailVerificationChallenge(input:{
    userId:string;emailNormalized:string;codeHash:string;expiresAt:Date;
  }):Promise<EmailVerificationChallengeRecord> {
    const [row]=await this.db.insert(emailVerificationChallenges).values(input).returning();
    if(!row)throw new Error("Email challenge creation failed.");
    return row;
  }

  async getEmailVerificationChallenge(id:string):Promise<EmailVerificationChallengeRecord|null> {
    const [row]=await this.db.select().from(emailVerificationChallenges)
      .where(eq(emailVerificationChallenges.id,id)).limit(1);
    return row??null;
  }

  async incrementEmailVerificationAttempts(id:string):Promise<void> {
    await this.db.update(emailVerificationChallenges)
      .set({attempts:sql`${emailVerificationChallenges.attempts} + 1`})
      .where(and(eq(emailVerificationChallenges.id,id),isNull(emailVerificationChallenges.consumedAt)));
  }

  async completeEmailVerification(input:{
    id:string;userId:string;emailNormalized:string;now:Date;
  }):Promise<AuthUserRecord> {
    try {
      await this.db.transaction(async tx=>{
        const [claimed]=await tx.update(emailVerificationChallenges)
          .set({consumedAt:input.now})
          .where(and(
            eq(emailVerificationChallenges.id,input.id),
            eq(emailVerificationChallenges.userId,input.userId),
            eq(emailVerificationChallenges.emailNormalized,input.emailNormalized),
            isNull(emailVerificationChallenges.consumedAt),
            lt(emailVerificationChallenges.attempts,5),
            sql`${emailVerificationChallenges.expiresAt} > ${input.now}`,
          )).returning({id:emailVerificationChallenges.id});
        if(!claimed)throw errors.badRequest("INVALID_EMAIL_CODE","This verification code is invalid or expired.");
        const [updated]=await tx.update(users).set({
          emailNormalized:input.emailNormalized,emailVerifiedAt:input.now,updatedAt:input.now,
        }).where(and(eq(users.id,input.userId),eq(users.status,"ACTIVE")))
          .returning({id:users.id});
        if(!updated)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
        await tx.update(emailVerificationChallenges).set({consumedAt:input.now})
          .where(and(eq(emailVerificationChallenges.userId,input.userId),isNull(emailVerificationChallenges.consumedAt)));
      });
    } catch(error) {
      const constraint=uniqueConstraint(error);
      if(constraint==="users_email_normalized_uq")
        throw errors.conflict("EMAIL_ALREADY_EXISTS","That email address is already in use.");
      throw error;
    }
    const user=await this.getUserById(input.userId);
    if(!user)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    return user;
  }

  async createPasswordResetChallenge(input: {
    userId: string | null;
    emailNormalized: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<PasswordResetChallengeRecord> {
    const [row] = await this.db.insert(passwordResetChallenges).values(input).returning();
    if (!row) throw new Error("Failed to create password reset challenge.");
    return row;
  }

  async getPasswordResetChallenge(id: string): Promise<PasswordResetChallengeRecord | null> {
    const [row] = await this.db.select().from(passwordResetChallenges).where(eq(passwordResetChallenges.id, id)).limit(1);
    return row ?? null;
  }

  async incrementPasswordResetAttempts(id: string): Promise<void> {
    const challenge = await this.getPasswordResetChallenge(id);
    if (!challenge) return;
    await this.db.update(passwordResetChallenges)
      .set({ attempts: challenge.attempts + 1 })
      .where(eq(passwordResetChallenges.id, id));
  }

  async verifyPasswordResetChallenge(input: {
    id: string;
    resetTokenHash: string;
    resetTokenExpiresAt: Date;
  }): Promise<void> {
    await this.db.update(passwordResetChallenges)
      .set({
        verifiedAt: new Date(),
        resetTokenHash: input.resetTokenHash,
        resetTokenExpiresAt: input.resetTokenExpiresAt,
      })
      .where(eq(passwordResetChallenges.id, input.id));
  }

  async completePasswordReset(input: {
    challengeId: string;
    userId: string;
    username: string;
    usernameNormalized: string;
    passwordHash: string;
    credentialResetAt: Date;
    cooldownCutoff: Date;
  }): Promise<AuthUserRecord> {
    try {
      await this.db.transaction(async (tx) => {
        const [updated] = await tx.update(users)
          .set({
            username: input.username,
            usernameNormalized: input.usernameNormalized,
            passwordHash: input.passwordHash,
            lastCredentialResetAt: input.credentialResetAt,
            updatedAt: input.credentialResetAt,
          })
          .where(and(
            eq(users.id, input.userId),
            or(
              isNull(users.lastCredentialResetAt),
              lte(users.lastCredentialResetAt, input.cooldownCutoff),
            ),
          ))
          .returning({ id: users.id });

        if (!updated) {
          const [current] = await tx.select({ lastCredentialResetAt: users.lastCredentialResetAt })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1);
          if (!current) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");

          const cooldownMs = input.credentialResetAt.getTime() - input.cooldownCutoff.getTime();
          const availableAt = current.lastCredentialResetAt
            ? new Date(current.lastCredentialResetAt.getTime() + cooldownMs).toISOString()
            : input.credentialResetAt.toISOString();
          throw errors.conflict(
            "PASSWORD_RESET_COOLDOWN",
            "Credential reset is temporarily locked.",
            { availableAt },
          );
        }

        await tx.update(passwordResetChallenges)
          .set({ consumedAt: input.credentialResetAt })
          .where(eq(passwordResetChallenges.id, input.challengeId));
        await tx.update(sessions)
          .set({ revokedAt: input.credentialResetAt, lastSeenAt: input.credentialResetAt })
          .where(eq(sessions.userId, input.userId));
      });
    } catch (error) {
      const constraint = uniqueConstraint(error);
      if (constraint === "users_username_normalized_uq") {
        throw errors.conflict("USERNAME_ALREADY_EXISTS", "That username is already registered.");
      }
      throw error;
    }

    const user = await this.getUserById(input.userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    return user;
  }

  async createSession(input: { userId: string; refreshTokenHash: string; expiresAt: Date; deviceLabel?: string; expectedPasswordHash?: string; authenticatedAt?: Date; clientPlatform?: ClientPlatform }): Promise<SessionRecord> {
    return this.db.transaction(async tx=>{
      const [actor]=await tx.select({status:users.status,passwordHash:users.passwordHash,revoked:users.sessionsRevokedAt})
        .from(users).where(eq(users.id,input.userId)).for("update").limit(1);
      if(!actor||actor.status!=="ACTIVE")throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
      if((input.expectedPasswordHash!==undefined&&actor.passwordHash!==input.expectedPasswordHash)||
        (input.authenticatedAt&&actor.revoked&&input.authenticatedAt<=actor.revoked))
        throw errors.unauthorized("SESSION_REVOKED","Account credentials or sessions changed. Sign in again.");
      const [row] = await tx.insert(sessions).values({
        userId: input.userId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: input.expiresAt,
        clientPlatform: input.clientPlatform ?? null,
        ...(input.deviceLabel ? { deviceLabel: input.deviceLabel } : {}),
      }).returning();
      if (!row) throw new Error("Failed to create session.");
      return { id: row.id, userId: row.userId, refreshTokenHash: row.refreshTokenHash, clientPlatform:row.clientPlatform, expiresAt: row.expiresAt, revokedAt: row.revokedAt };
    });
  }

  async findSessionByRefreshHash(refreshTokenHash: string): Promise<SessionRecord | null> {
    const [row] = await this.db.select().from(sessions).where(eq(sessions.refreshTokenHash, refreshTokenHash)).limit(1);
    return row ? { id: row.id, userId: row.userId, refreshTokenHash: row.refreshTokenHash, clientPlatform:row.clientPlatform, expiresAt: row.expiresAt, revokedAt: row.revokedAt } : null;
  }

  async rotateSession(sessionId: string, currentHash: string, refreshTokenHash: string, expiresAt: Date): Promise<boolean> {
    const now=new Date();
    const [row]=await this.db.update(sessions).set({ refreshTokenHash, expiresAt, lastSeenAt: now })
      .where(and(eq(sessions.id,sessionId),eq(sessions.refreshTokenHash,currentHash),isNull(sessions.revokedAt),gt(sessions.expiresAt,now)))
      .returning({id:sessions.id});
    return Boolean(row);
  }

  async isSessionActive(userId:string,sessionId:string){
    const [row]=await this.db.select({id:sessions.id}).from(sessions).where(and(eq(sessions.id,sessionId),eq(sessions.userId,userId),isNull(sessions.revokedAt),gt(sessions.expiresAt,new Date()))).limit(1);
    return Boolean(row);
  }
  async revokeSessionById(userId:string,sessionId:string){
    const now=new Date();await this.db.update(sessions).set({revokedAt:now,lastSeenAt:now}).where(and(eq(sessions.id,sessionId),eq(sessions.userId,userId),isNull(sessions.revokedAt)));
  }
  async revokeSessionByRefreshHash(refreshTokenHash: string): Promise<void> {
    await this.db.update(sessions).set({ revokedAt: new Date(), lastSeenAt: new Date() }).where(eq(sessions.refreshTokenHash, refreshTokenHash));
  }

  async revokeAllSessionsForUser(userId: string): Promise<void> {
    await this.db.update(sessions)
      .set({ revokedAt: new Date(), lastSeenAt: new Date() })
      .where(eq(sessions.userId, userId));
  }
}
