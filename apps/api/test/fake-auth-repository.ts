import { randomUUID } from "node:crypto";
import { type AdminRoleSubscriptionDto, type PaidRole, type RoleSubscriptionOfferDto } from "@leaguekick/contracts";
import type { AuthRepository, AuthUserRecord, CreateUserInput, EmailVerificationChallengeRecord, PasswordResetChallengeRecord, SessionRecord } from "../src/modules/auth/auth.types.js";
import { errors } from "../src/lib/errors.js";

export class FakeAuthRepository implements AuthRepository {
  users = new Map<string, AuthUserRecord>();
  sessions = new Map<string, SessionRecord>();
  passwordResets = new Map<string, PasswordResetChallengeRecord>();
  emailChallenges = new Map<string, EmailVerificationChallengeRecord>();
  profileImages = new Map<string,{publicToken:string;mimeType:string;byteSize:number;dataBase64:string}>();
  roleSubscriptions = new Map<string, {
    userId: string;
    role: PaidRole;
    status: "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
    monthlyPriceAfn: number;
    requestedAt: Date;
    activeUntil: Date | null;
    paymentReference: string | null;
  }>();

  async findUserByIdentifier(identifier: string) {
    const raw=identifier.trim().toLowerCase();
    return [...this.users.values()].find(user=>raw.includes("@")
      ?user.emailNormalized===raw&&Boolean(user.emailVerifiedAt)
      :user.usernameNormalized===raw)??null;
  }

  async getUserById(userId: string) { return this.users.get(userId) ?? null; }

  async createUser(input: CreateUserInput) {
    if (input.phoneE164 && [...this.users.values()].some((user) => user.phoneE164 === input.phoneE164)) {
      throw errors.conflict("PHONE_ALREADY_EXISTS", "That phone number is already registered.");
    }
    if ([...this.users.values()].some((user) => user.usernameNormalized === input.usernameNormalized)) {
      throw errors.conflict("USERNAME_ALREADY_EXISTS", "That username is already registered.");
    }
    const user: AuthUserRecord = {
      id: randomUUID(), displayName: input.displayName, username: input.username, usernameNormalized: input.usernameNormalized,
      phoneE164: input.phoneE164??"", profileImageUrl: null, age: null, emailNormalized: null, emailVerifiedAt:null, city: null, bio: null, defaultLatitude:null, defaultLongitude:null,
      lastCredentialResetAt: null, passwordHash: input.passwordHash, preferredLanguage: input.preferredLanguage, status: "ACTIVE", roles: [],
    };
    this.users.set(user.id, user);
    return user;
  }

  async addRoles(userId: string, roles: import("@leaguekick/contracts").UserRole[]) {
    const user = this.users.get(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    const next = { ...user, roles: [...new Set([...user.roles, ...roles])] };
    this.users.set(userId, next);
    return next;
  }

  prices:Record<PaidRole,number>={VENUE_OWNER:1000,TEAM_MANAGER:300,COMPETITION_ADMIN:500};
  async getPaidRolePrices(){return {...this.prices};}
  async updatePaidRolePrice(actorId:string,role:PaidRole,monthlyPriceAfn:number,_now:Date,expectedMonthlyPriceAfn?:number){if(!this.users.get(actorId)?.roles.includes("PLATFORM_ADMIN"))throw errors.forbidden("ROLE_REQUIRED","Platform admin required.");if(expectedMonthlyPriceAfn!==undefined&&this.prices[role]!==expectedMonthlyPriceAfn)throw errors.conflict("SUBSCRIPTION_PRICE_CHANGED","Reload price.");this.prices[role]=monthlyPriceAfn;}
  async getRoleSubscriptionOffers(userId: string, prices: Record<PaidRole, number>, now: Date): Promise<RoleSubscriptionOfferDto[]> {
    return (["VENUE_OWNER", "TEAM_MANAGER","COMPETITION_ADMIN"] as PaidRole[]).map((role) => {
      const row = this.roleSubscriptions.get(`${userId}:${role}`);
      const status = row?.status === "ACTIVE" && (!row.activeUntil || row.activeUntil.getTime() <= now.getTime())
        ? "EXPIRED"
        : row?.status ?? "NONE";
      return {
        role,
        monthlyPriceAfn: prices[role],
        status,
        requestedAt: row?.requestedAt.toISOString() ?? null,
        activeUntil: row?.activeUntil?.toISOString() ?? null,
      };
    });
  }

  async requestRoleSubscription(userId: string, role: PaidRole, monthlyPriceAfn: number, paymentReference: string | null, now: Date) {
    const existing = this.roleSubscriptions.get(`${userId}:${role}`);
    if (existing?.status === "ACTIVE" && existing.activeUntil && existing.activeUntil.getTime() > now.getTime()) {
      return {
        role,
        monthlyPriceAfn,
        status: "ACTIVE" as const,
        requestedAt: existing.requestedAt.toISOString(),
        activeUntil: existing.activeUntil.toISOString(),
      };
    }
    const row = { userId, role, status: "PENDING" as const, monthlyPriceAfn, requestedAt: now, activeUntil: null, paymentReference };
    this.roleSubscriptions.set(`${userId}:${role}`, row);
    return { role, monthlyPriceAfn, status: "PENDING" as const, requestedAt: now.toISOString(), activeUntil: null };
  }

  async listAdminRoleSubscriptions(now: Date): Promise<AdminRoleSubscriptionDto[]> {
    return [...this.roleSubscriptions.values()].map((row) => {
      const user = this.users.get(row.userId)!;
      return {
        userId: row.userId,
        username: user.username,
        displayName: user.displayName,
        role: row.role,
        monthlyPriceAfn: row.monthlyPriceAfn,
        status: row.status === "ACTIVE" && (!row.activeUntil || row.activeUntil.getTime() <= now.getTime()) ? "EXPIRED" : row.status,
        requestedAt: row.requestedAt.toISOString(),
        activeUntil: row.activeUntil?.toISOString() ?? null,
        paymentReference: row.paymentReference,
      };
    });
  }

  async activateRoleSubscription(input: {
    actorUserId: string;
    userId: string;
    role: PaidRole;
    monthlyPriceAfn: number;
    months: number;
    paymentReference: string | null;
    now: Date;
  }) {
    const user = this.users.get(input.userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    const key = `${input.userId}:${input.role}`;
    const current = this.roleSubscriptions.get(key);
    const base = current?.status === "ACTIVE" && current.activeUntil && current.activeUntil.getTime() > input.now.getTime()
      ? current.activeUntil
      : input.now;
    const activeUntil = new Date(base);
    activeUntil.setUTCMonth(activeUntil.getUTCMonth() + input.months);
    this.roleSubscriptions.set(key, {
      userId: input.userId,
      role: input.role,
      status: "ACTIVE",
      monthlyPriceAfn: input.monthlyPriceAfn,
      requestedAt: current?.requestedAt ?? input.now,
      activeUntil,
      paymentReference: input.paymentReference,
    });
    return this.addRoles(input.userId, [input.role]);
  }

  async updateAccountProfile(userId: string, input: import("../src/modules/auth/auth.types.js").UpdateAccountProfileInput) {
    const user = this.users.get(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    if (input.phoneE164 && [...this.users.values()].some(item=>item.id!==userId&&item.phoneE164===input.phoneE164))
      throw errors.conflict("PHONE_ALREADY_EXISTS","That phone number is already registered.");
    const next = { ...user, ...input, phoneE164:input.phoneE164??"" };
    this.users.set(userId, next);
    return next;
  }

  async saveProfileImage(userId:string,asset:{publicToken:string;mimeType:string;byteSize:number;dataBase64:string}){
    const user=this.users.get(userId);
    if(!user)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    this.profileImages.set(userId,asset);
    const next={...user,profileImageUrl:`/api/v1/users/avatars/${userId}/${asset.publicToken}`};
    this.users.set(userId,next);
    return next;
  }

  async publicProfileImage(userId:string,token:string){
    const image=this.profileImages.get(userId);
    if(!image||image.publicToken!==token)return null;
    return {mimeType:image.mimeType,byteSize:image.byteSize,dataBase64:image.dataBase64};
  }

  async getLastEmailVerificationRequestAt(userId:string) {
    const rows=[...this.emailChallenges.values()].filter(item=>item.userId===userId);
    return rows.length?rows.sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime())[0]!.createdAt:null;
  }
  async createEmailVerificationChallenge(input:{userId:string;emailNormalized:string;codeHash:string;expiresAt:Date}) {
    const row:EmailVerificationChallengeRecord={id:randomUUID(),...input,attempts:0,consumedAt:null,createdAt:new Date()};
    this.emailChallenges.set(row.id,row);
    return row;
  }
  async getEmailVerificationChallenge(id:string) {return this.emailChallenges.get(id)??null;}
  async incrementEmailVerificationAttempts(id:string) {
    const row=this.emailChallenges.get(id);
    if(row&&!row.consumedAt)this.emailChallenges.set(id,{...row,attempts:row.attempts+1});
  }
  async completeEmailVerification(input:{id:string;userId:string;emailNormalized:string;now:Date}) {
    const row=this.emailChallenges.get(input.id),user=this.users.get(input.userId);
    if(!row||!user||row.userId!==input.userId||row.emailNormalized!==input.emailNormalized||
      row.consumedAt||row.expiresAt<=input.now||row.attempts>=5)
      throw errors.badRequest("INVALID_EMAIL_CODE","This verification code is invalid or expired.");
    if([...this.users.values()].some(u=>u.id!==user.id&&u.emailNormalized===input.emailNormalized))
      throw errors.conflict("EMAIL_ALREADY_EXISTS","That email is already registered.");
    const updated={...user,emailNormalized:input.emailNormalized,emailVerifiedAt:input.now};
    this.users.set(user.id,updated);
    for(const [id,c] of this.emailChallenges)if(c.userId===user.id)this.emailChallenges.set(id,{...c,consumedAt:input.now});
    return updated;
  }

  async createPasswordResetChallenge(input: {
    userId: string | null;
    emailNormalized: string;
    codeHash: string;
    expiresAt: Date;
  }) {
    const row: PasswordResetChallengeRecord = {
      id: randomUUID(),
      userId: input.userId,
      emailNormalized: input.emailNormalized,
      phoneE164:"",
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
      attempts: 0,
      verifiedAt: null,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      consumedAt: null,
      createdAt: new Date(),
    };
    this.passwordResets.set(row.id, row);
    return row;
  }

  async getPasswordResetChallenge(id: string) {
    return this.passwordResets.get(id) ?? null;
  }

  async incrementPasswordResetAttempts(id: string) {
    const row = this.passwordResets.get(id);
    if (row) this.passwordResets.set(id, { ...row, attempts: row.attempts + 1 });
  }

  async verifyPasswordResetChallenge(input: {
    id: string;
    resetTokenHash: string;
    resetTokenExpiresAt: Date;
  }) {
    const row = this.passwordResets.get(input.id);
    if (!row) return;
    this.passwordResets.set(input.id, {
      ...row,
      verifiedAt: new Date(),
      resetTokenHash: input.resetTokenHash,
      resetTokenExpiresAt: input.resetTokenExpiresAt,
    });
  }

  async completePasswordReset(input: {
    challengeId: string;
    userId: string;
    username: string;
    usernameNormalized: string;
    passwordHash: string;
    credentialResetAt: Date;
    cooldownCutoff: Date;
  }) {
    if ([...this.users.values()].some((user) => user.id !== input.userId && user.usernameNormalized === input.usernameNormalized)) {
      throw errors.conflict("USERNAME_ALREADY_EXISTS", "That username is already registered.");
    }
    const user = this.users.get(input.userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");

    if (user.lastCredentialResetAt && user.lastCredentialResetAt.getTime() > input.cooldownCutoff.getTime()) {
      const cooldownMs = input.credentialResetAt.getTime() - input.cooldownCutoff.getTime();
      throw errors.conflict("PASSWORD_RESET_COOLDOWN", "Credential reset is temporarily locked.", {
        availableAt: new Date(user.lastCredentialResetAt.getTime() + cooldownMs).toISOString(),
      });
    }

    const next = {
      ...user,
      username: input.username,
      usernameNormalized: input.usernameNormalized,
      passwordHash: input.passwordHash,
      lastCredentialResetAt: input.credentialResetAt,
    };
    this.users.set(input.userId, next);
    const challenge = this.passwordResets.get(input.challengeId);
    if (challenge) this.passwordResets.set(input.challengeId, { ...challenge, consumedAt: input.credentialResetAt });
    for (const [id, session] of this.sessions) {
      if (session.userId === input.userId) this.sessions.set(id, { ...session, revokedAt: input.credentialResetAt });
    }
    return next;
  }

  async createSession(input: { userId: string; refreshTokenHash: string; expiresAt: Date; deviceLabel?: string; clientPlatform?: import("@leaguekick/contracts/platform-access").ClientPlatform }) {
    const row: SessionRecord = { id: randomUUID(), userId: input.userId, refreshTokenHash: input.refreshTokenHash, expiresAt: input.expiresAt, revokedAt: null,clientPlatform:input.clientPlatform??null };
    this.sessions.set(row.id, row); return row;
  }

  async findSessionByRefreshHash(hash: string) { return [...this.sessions.values()].find((s) => s.refreshTokenHash === hash) ?? null; }
  async rotateSession(id: string, currentHash: string, hash: string, expiresAt: Date) {
    const s=this.sessions.get(id);
    if(!s||s.revokedAt||s.expiresAt.getTime()<=Date.now()||s.refreshTokenHash!==currentHash)return false;
    this.sessions.set(id,{...s,refreshTokenHash:hash,expiresAt});return true;
  }
  async isSessionActive(userId:string,id:string){const s=this.sessions.get(id);return Boolean(s&&s.userId===userId&&!s.revokedAt&&s.expiresAt.getTime()>Date.now());}
  async revokeSessionById(userId:string,id:string){const s=this.sessions.get(id);if(s?.userId===userId)this.sessions.set(id,{...s,revokedAt:new Date()});}
  async revokeSessionByRefreshHash(hash: string) { const s=[...this.sessions.values()].find((x)=>x.refreshTokenHash===hash); if (s) this.sessions.set(s.id,{...s,revokedAt:new Date()}); }
  async revokeAllSessionsForUser(userId: string) {
    for (const [id, session] of this.sessions) if (session.userId === userId) this.sessions.set(id, { ...session, revokedAt: new Date() });
  }
}
