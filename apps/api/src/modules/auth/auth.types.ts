import type { ClientPlatform } from "@leaguekick/contracts/platform-access";
import { scopedRoles } from "./platform-session.js";
import type { AdminRoleSubscriptionDto, LanguageCode, PaidRole, RoleSubscriptionOfferDto, UserDto, UserRole } from "@leaguekick/contracts";

export type AuthUserRecord = {
  id: string;
  displayName: string;
  username: string | null;
  usernameNormalized: string | null;
  phoneE164: string;
  profileImageUrl: string | null;
  age: number | null;
  emailNormalized: string | null;
  emailVerifiedAt: Date | null;
  city: string | null;
  bio: string | null;
  defaultLatitude:number|null;
  defaultLongitude:number|null;
  lastCredentialResetAt: Date | null;
  passwordHash: string;
  preferredLanguage: LanguageCode;
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  roles: UserRole[];
};

export type SessionRecord = {
  id: string;
  userId: string;
  refreshTokenHash: string;
  clientPlatform?: ClientPlatform | null;
  expiresAt: Date;
  revokedAt: Date | null;
};

export type PaidRoleSubscriptionRecord = {
  userId: string;
  role: PaidRole;
  status: "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
  monthlyPriceAfn: number;
  requestedAt: Date;
  activeUntil: Date | null;
  activatedAt: Date | null;
  paymentReference: string | null;
};

export type PasswordResetChallengeRecord = {
  id: string;
  userId: string | null;
  phoneE164: string | null;
  emailNormalized: string | null;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  verifiedAt: Date | null;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
  consumedAt: Date | null;
  createdAt: Date;
};

export type CreateUserInput = {
  displayName: string;
  username: string;
  usernameNormalized: string;
  phoneE164: string | null;
  passwordHash: string;
  preferredLanguage: LanguageCode;
};

export type UpdateAccountProfileInput = {
  displayName: string;
  profileImageUrl: string | null;
  age: number | null;
  phoneE164: string | null;
  city: string | null;
  bio: string | null;
  defaultLatitude:number|null;
  defaultLongitude:number|null;
};

export type EmailVerificationChallengeRecord = {
  id:string; userId:string; emailNormalized:string; codeHash:string;
  expiresAt:Date; attempts:number; consumedAt:Date|null; createdAt:Date;
};

export interface AuthRepository {
  findUserByIdentifier(identifier: string): Promise<AuthUserRecord | null>;
  getLastEmailVerificationRequestAt(userId:string):Promise<Date|null>;
  createEmailVerificationChallenge(input:{userId:string;emailNormalized:string;codeHash:string;expiresAt:Date}):Promise<EmailVerificationChallengeRecord>;
  getEmailVerificationChallenge(id:string):Promise<EmailVerificationChallengeRecord|null>;
  incrementEmailVerificationAttempts(id:string):Promise<void>;
  completeEmailVerification(input:{id:string;userId:string;emailNormalized:string;now:Date}):Promise<AuthUserRecord>;
  getUserById(userId: string): Promise<AuthUserRecord | null>;
  createUser(input: CreateUserInput): Promise<AuthUserRecord>;
  addRoles(userId: string, roles: UserRole[]): Promise<AuthUserRecord>;
  getPaidRolePrices():Promise<Record<PaidRole,number>>;
  updatePaidRolePrice(actorUserId:string,role:PaidRole,monthlyPriceAfn:number,now:Date,expectedMonthlyPriceAfn?:number):Promise<void>;
  getRoleSubscriptionOffers(userId: string, prices: Record<PaidRole, number>, now: Date): Promise<RoleSubscriptionOfferDto[]>;
  requestRoleSubscription(userId: string, role: PaidRole, monthlyPriceAfn: number, paymentReference: string | null, now: Date): Promise<RoleSubscriptionOfferDto>;
  listAdminRoleSubscriptions(now: Date): Promise<AdminRoleSubscriptionDto[]>;
  activateRoleSubscription(input: {
    actorUserId: string;
    userId: string;
    role: PaidRole;
    monthlyPriceAfn: number;
    months: number;
    paymentReference: string | null;
    now: Date;
  }): Promise<AuthUserRecord>;
  updateAccountProfile(userId: string, input: UpdateAccountProfileInput): Promise<AuthUserRecord>;
  saveProfileImage(userId:string,asset:{publicToken:string;mimeType:string;byteSize:number;dataBase64:string}):Promise<AuthUserRecord>;
  publicProfileImage(userId:string,publicToken:string):Promise<{mimeType:string;byteSize:number;dataBase64:string}|null>;
  createPasswordResetChallenge(input: {
    userId: string | null;
    emailNormalized: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<PasswordResetChallengeRecord>;
  getPasswordResetChallenge(id: string): Promise<PasswordResetChallengeRecord | null>;
  incrementPasswordResetAttempts(id: string): Promise<void>;
  verifyPasswordResetChallenge(input: {
    id: string;
    resetTokenHash: string;
    resetTokenExpiresAt: Date;
  }): Promise<void>;
  completePasswordReset(input: {
    challengeId: string;
    userId: string;
    username: string;
    usernameNormalized: string;
    passwordHash: string;
    credentialResetAt: Date;
    cooldownCutoff: Date;
  }): Promise<AuthUserRecord>;
  createSession(input: { userId: string; refreshTokenHash: string; expiresAt: Date; deviceLabel?: string; expectedPasswordHash?: string; authenticatedAt?: Date; clientPlatform?: ClientPlatform }): Promise<SessionRecord>;
  findSessionByRefreshHash(refreshTokenHash: string): Promise<SessionRecord | null>;
  rotateSession(sessionId: string, currentHash: string, refreshTokenHash: string, expiresAt: Date): Promise<boolean>;
  isSessionActive(userId:string,sessionId:string):Promise<boolean>;
  revokeSessionById(userId:string,sessionId:string):Promise<void>;
  revokeSessionByRefreshHash(refreshTokenHash: string): Promise<void>;
  revokeAllSessionsForUser(userId: string): Promise<void>;
}

export function toUserDto(user: AuthUserRecord, clientPlatform?: ClientPlatform): UserDto {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    phone: user.phoneE164 ?? "",
    profileImageUrl: user.profileImageUrl,
    age: user.age,
    email: user.emailNormalized,
    emailVerified: Boolean(user.emailNormalized && user.emailVerifiedAt),
    city: user.city,
    bio: user.bio,
    defaultLatitude:user.defaultLatitude,
    defaultLongitude:user.defaultLongitude,
    preferredLanguage: user.preferredLanguage,
    roles: scopedRoles(user.roles, clientPlatform),
    status: user.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
  };
}
