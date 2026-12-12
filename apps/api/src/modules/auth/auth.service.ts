import type { ClientPlatform } from "@leaguekick/contracts/platform-access";
import { scopedRoles, validateRefreshPlatform,requireExplicitAdminPlatform } from "./platform-session.js";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import type {
  AccountProfileUpdateRequest,
  AuthResponse,
  LoginRequest,
  PasswordResetCompleteRequest,
  PasswordResetRequest,
  PasswordResetRequestResponse,
  PasswordResetVerifyRequest,
  PasswordResetVerifyResponse,
  AdminRoleSubscriptionActivationRequest,
  PaidRole,
  RegisterRequest,
  EmailVerificationRequest,
  EmailVerificationConfirm,
  EmailVerificationRequestResponse,
  RoleSubscriptionOfferDto,
  RoleSubscriptionRequest,
} from "@leaguekick/contracts";
import { normalizeAfghanistanPhone, normalizeUsername } from "@leaguekick/contracts";
import { errors } from "../../lib/errors.js";
import type { AuthRepository, AuthUserRecord } from "./auth.types.js";
import { toUserDto } from "./auth.types.js";
import { TokenService } from "./token.service.js";

const DEFAULT_CREDENTIAL_RESET_COOLDOWN_MS = 72 * 60 * 60 * 1000;

type AuthServiceOptions = {
  passwordResetSecret?: string;
  passwordResetCodeTtlMs?: number;
  passwordResetTokenTtlMs?: number;
  passwordResetCooldownMs?: number;
  deliverEmailCode?: (email: string, code: string, purpose: "verify" | "reset") => Promise<void>;
  exposePasswordResetCode?: boolean;
};

export class AuthService {
  private readonly resetSecret: string | null;
  private readonly resetCodeTtlMs: number;
  private readonly resetTokenTtlMs: number;
  private readonly resetCooldownMs: number;
  private readonly deliverEmailCode: ((email: string, code: string, purpose: "verify" | "reset") => Promise<void>) | undefined;
  private readonly exposePasswordResetCode: boolean;

  constructor(
    private readonly repository: AuthRepository,
    private readonly tokens: TokenService,
    options: AuthServiceOptions = {},
  ) {
    this.resetSecret = options.passwordResetSecret ?? null;
    this.resetCodeTtlMs = options.passwordResetCodeTtlMs ?? 10 * 60 * 1000;
    this.resetTokenTtlMs = options.passwordResetTokenTtlMs ?? 10 * 60 * 1000;
    this.resetCooldownMs = options.passwordResetCooldownMs ?? DEFAULT_CREDENTIAL_RESET_COOLDOWN_MS;
    this.deliverEmailCode = options.deliverEmailCode;
    this.exposePasswordResetCode = options.exposePasswordResetCode ?? false;
  }

  private hashResetValue(value: string) {
    if (!this.resetSecret) throw errors.forbidden("PASSWORD_RESET_DISABLED", "Password reset is not configured.");
    return createHmac("sha256", this.resetSecret).update(value).digest("hex");
  }

  private resetValueMatches(value: string, expectedHash: string) {
    const actual = Buffer.from(this.hashResetValue(value), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  private ensureActive(user: AuthUserRecord) {
    if (user.status === "SUSPENDED") throw errors.forbidden("ACCOUNT_SUSPENDED", "This account is suspended.");
    if (user.status === "DELETED") throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
  }

  private requireVerifiedEmail(user:AuthUserRecord) {
    if(!user.emailNormalized||!user.emailVerifiedAt)
      throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify an email address in Profile before activating an app role.");
  }

  private ensurePasswordResetCooldown(user: AuthUserRecord) {
    if (!user.lastCredentialResetAt) return;
    const availableAt = new Date(user.lastCredentialResetAt.getTime() + this.resetCooldownMs);
    if (availableAt.getTime() > Date.now()) {
      throw errors.conflict(
        "PASSWORD_RESET_COOLDOWN",
        "Credential reset is temporarily locked.",
        { availableAt: availableAt.toISOString() },
      );
    }
  }

  private async createAuthResponse(user: AuthUserRecord, deviceLabel?: string, authenticatedAt=new Date(),clientPlatform?:ClientPlatform): Promise<AuthResponse> {
    this.tokens.assertPlatformScope(clientPlatform);
    requireExplicitAdminPlatform(user.roles,clientPlatform);
    scopedRoles(user.roles,clientPlatform);
    const refresh = this.tokens.createRefreshToken();
    const session = await this.repository.createSession({
      userId: user.id,
      expectedPasswordHash:user.passwordHash,authenticatedAt,
      refreshTokenHash: refresh.hash,
      expiresAt: refresh.expiresAt,
      ...(clientPlatform?{clientPlatform}:{}),
      ...(deviceLabel ? { deviceLabel } : {}),
    });
    const access=await this.tokens.createAccessToken(user.id,user.roles,session.id,authenticatedAt.getTime(),clientPlatform);
    return {
      accessToken: access.token,
      refreshToken: refresh.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      user: toUserDto(user,clientPlatform),
      ...(clientPlatform?{clientPlatform}:{}),
    };
  }

  async register(input: RegisterRequest, deviceLabel?: string): Promise<AuthResponse> {
    this.tokens.assertPlatformScope(input.clientPlatform);
    scopedRoles([],input.clientPlatform);
    let phoneE164: string | null = null;
    if(input.phone?.trim()) {
      try { phoneE164 = normalizeAfghanistanPhone(input.phone); }
      catch { throw errors.badRequest("INVALID_PHONE", "Enter a valid Afghanistan phone number."); }
    }
    const username = input.username.trim();
    const usernameNormalized = normalizeUsername(username);
    if (!usernameNormalized) {
      throw errors.badRequest("INVALID_USERNAME", "Enter a valid username.");
    }
    const passwordHash = await argon2.hash(input.password);
    const user = await this.repository.createUser({
      displayName: username,
      username,
      usernameNormalized,
      phoneE164,
      passwordHash,
      preferredLanguage: input.preferredLanguage,
    });
    return this.createAuthResponse(user, deviceLabel,new Date(),input.clientPlatform);
  }

  private async paidRolePrice(role:PaidRole,expected?:number){
    const price=(await this.repository.getPaidRolePrices())[role];
    if(expected!==undefined&&expected!==price)throw errors.conflict("SUBSCRIPTION_PRICE_CHANGED","The subscription price changed. Refresh before submitting.");
    return price;
  }

  private requireCompetitionRoleEligibility(user:AuthUserRecord,role:PaidRole){
    if(role==="COMPETITION_ADMIN"&&user.roles.some(r=>r==="REFEREE"||r==="PLATFORM_ADMIN"||r==="VENUE_STAFF"))
      throw errors.forbidden("COMPETITION_ADMIN_INELIGIBLE","This account cannot activate the Competition Admin role.");
  }

  async adminPaidRolePrices(){return this.repository.getPaidRolePrices();}
  async updatePaidRolePrice(actorId:string,role:PaidRole,monthlyPriceAfn:number,expectedMonthlyPriceAfn?:number){
    await this.repository.updatePaidRolePrice(actorId,role,monthlyPriceAfn,new Date(),expectedMonthlyPriceAfn);
    return this.repository.getPaidRolePrices();
  }

  async roleSubscriptions(userId: string): Promise<RoleSubscriptionOfferDto[]> {
    const user = await this.repository.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);
    return this.repository.getRoleSubscriptionOffers(userId, await this.repository.getPaidRolePrices(), new Date());
  }

  async requestRoleSubscription(userId: string, role: PaidRole, input: RoleSubscriptionRequest): Promise<RoleSubscriptionOfferDto> {
    const user = await this.repository.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);
    this.requireVerifiedEmail(user);
    this.requireCompetitionRoleEligibility(user,role);
    return this.repository.requestRoleSubscription(
      userId,
      role,
      await this.paidRolePrice(role,input.expectedMonthlyPriceAfn),
      input.paymentReference?.trim() || null,
      new Date(),
    );
  }

  async adminRoleSubscriptions() {
    return this.repository.listAdminRoleSubscriptions(new Date());
  }

  async activatePaidRoleSubscription(
    actorUserId: string,
    userId: string,
    role: PaidRole,
    input: AdminRoleSubscriptionActivationRequest,
  ) {
    const actor = await this.repository.getUserById(actorUserId);
    if (!actor || !actor.roles.includes("PLATFORM_ADMIN")) {
      throw errors.forbidden("ROLE_REQUIRED", "Platform admin access is required.");
    }
    const target = await this.repository.getUserById(userId);
    if (!target) throw errors.badRequest("USER_NOT_FOUND", "User not found.");
    this.ensureActive(target);
    this.requireVerifiedEmail(target);
    this.requireCompetitionRoleEligibility(target,role);

    return toUserDto(await this.repository.activateRoleSubscription({
      actorUserId,
      userId,
      role,
      monthlyPriceAfn: await this.paidRolePrice(role,input.expectedMonthlyPriceAfn),
      months: input.months,
      paymentReference: input.paymentReference?.trim() || null,
      now: new Date(),
    }));
  }

  async updateProfile(userId: string, input: AccountProfileUpdateRequest,clientPlatform?:ClientPlatform) {
    const user = await this.repository.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);

    let phoneE164 = user.phoneE164 || null;
    if(input.phone !== undefined) {
      phoneE164 = null;
      if(input.phone.trim()) {
        try { phoneE164 = normalizeAfghanistanPhone(input.phone); }
        catch { throw errors.badRequest("INVALID_PHONE","Enter a valid Afghanistan phone number."); }
      }
    }
    return toUserDto(await this.repository.updateAccountProfile(userId, {
      displayName: input.displayName?.trim() || user.username || user.displayName,
      profileImageUrl: input.profileImageUrl===undefined?user.profileImageUrl:(input.profileImageUrl.trim() || null),
      age: input.age ?? null,
      phoneE164,
      city: input.city?.trim() || null,
      bio: input.bio?.trim() || null,
      defaultLatitude:input.defaultLatitude===undefined?user.defaultLatitude:input.defaultLatitude,
      defaultLongitude:input.defaultLongitude===undefined?user.defaultLongitude:input.defaultLongitude,
    }),clientPlatform);
  }

  async uploadProfileImage(userId:string,mimeType:string,bytes:Buffer,clientPlatform?:ClientPlatform){
    const user=await this.repository.getUserById(userId);
    if(!user)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    this.ensureActive(user);
    const kind=mimeType.toLowerCase();
    const allowed=["image/jpeg","image/png","image/webp","image/heic","image/heif"];
    if(!allowed.includes(kind))throw errors.badRequest("MEDIA_TYPE_NOT_ALLOWED","Select a JPG, PNG, WEBP, HEIC or HEIF image.");
    if(!bytes.length)throw errors.badRequest("MEDIA_EMPTY","Select a non-empty image.");
    if(bytes.length>6*1024*1024)throw errors.badRequest("MEDIA_TOO_LARGE","Images must be 6 MB or smaller.");
    const valid=kind==="image/jpeg"
      ?bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
      :kind==="image/png"
      ?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      :kind==="image/webp"
      ?bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"
      :bytes.length>=12&&bytes.toString("ascii",4,8)==="ftyp"&&
        ["heic","heix","hevc","hevx","mif1","msf1"].includes(bytes.toString("ascii",8,12));
    if(!valid)throw errors.badRequest("MEDIA_INVALID_IMAGE","The selected file is not a valid image.");
    const publicToken=randomBytes(24).toString("base64url");
    const updated=await this.repository.saveProfileImage(userId,{
      publicToken,mimeType:kind,byteSize:bytes.length,dataBase64:bytes.toString("base64"),
    });
    return {user:toUserDto(updated,clientPlatform)};
  }

  async publicProfileImage(userId:string,token:string){
    const image=await this.repository.publicProfileImage(userId,token);
    if(!image)throw errors.badRequest("MEDIA_ASSET_NOT_FOUND","This profile image is unavailable.");
    return image;
  }

  async requestEmailVerification(userId:string,input:EmailVerificationRequest):Promise<EmailVerificationRequestResponse> {
    if(!this.resetSecret)throw errors.forbidden("EMAIL_VERIFICATION_DISABLED","Email verification is not configured.");
    const user=await this.repository.getUserById(userId);
    if(!user)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    this.ensureActive(user);
    if(!(await argon2.verify(user.passwordHash,input.password)))
      throw errors.unauthorized("INVALID_CREDENTIALS","The current password is incorrect.");
    const emailNormalized=input.email.trim().toLowerCase();
    if(user.emailVerifiedAt&&user.emailNormalized===emailNormalized)
      throw errors.conflict("EMAIL_ALREADY_VERIFIED","This email is already verified for your account.");
    const last=await this.repository.getLastEmailVerificationRequestAt(userId);
    if(last&&Date.now()-last.getTime()<60_000)
      throw errors.conflict("EMAIL_CODE_RATE_LIMIT","Wait at least 60 seconds before requesting a new code.");
    if(!this.deliverEmailCode&&!this.exposePasswordResetCode)
      throw errors.forbidden("EMAIL_DELIVERY_UNAVAILABLE","Email delivery is not configured.");
    const code=String(randomInt(0,1_000_000)).padStart(6,"0");
    const expiresAt=new Date(Date.now()+this.resetCodeTtlMs);
    const challenge=await this.repository.createEmailVerificationChallenge({
      userId,emailNormalized,codeHash:this.hashResetValue(code),expiresAt,
    });
    if(this.deliverEmailCode){
      try { await this.deliverEmailCode(emailNormalized,code,"verify"); }
      catch { throw errors.badRequest("EMAIL_DELIVERY_FAILED","Email verification could not be sent."); }
    }
    return {requestId:challenge.id,expiresAt:expiresAt.toISOString(),
      ...(this.exposePasswordResetCode?{debugCode:code}:{})};
  }

  async confirmEmailVerification(userId:string,input:EmailVerificationConfirm,clientPlatform?:ClientPlatform) {
    const challenge=await this.repository.getEmailVerificationChallenge(input.requestId);
    const invalid=()=>errors.badRequest("INVALID_EMAIL_CODE","This verification code is invalid or expired.");
    if(!challenge||challenge.userId!==userId||challenge.consumedAt||
      challenge.expiresAt.getTime()<=Date.now()||challenge.attempts>=5)throw invalid();
    if(!this.resetValueMatches(input.code,challenge.codeHash)){
      await this.repository.incrementEmailVerificationAttempts(challenge.id);
      throw invalid();
    }
    const user=await this.repository.getUserById(userId);
    if(!user)throw errors.unauthorized("ACCOUNT_UNAVAILABLE","This account is unavailable.");
    this.ensureActive(user);
    const changed=Boolean(user.emailVerifiedAt&&user.emailNormalized!==challenge.emailNormalized);
    const updated=await this.repository.completeEmailVerification({
      id:challenge.id,userId,emailNormalized:challenge.emailNormalized,now:new Date(),
    });
    if(changed)await this.repository.revokeAllSessionsForUser(userId);
    return {user:toUserDto(updated,clientPlatform),reauthRequired:changed};
  }

  async requestPasswordReset(input: PasswordResetRequest): Promise<PasswordResetRequestResponse> {
    if (!this.resetSecret) throw errors.forbidden("PASSWORD_RESET_DISABLED", "Password reset is not configured.");

    const identifier=input.identifier.trim().toLowerCase();
    const user=await this.repository.findUserByIdentifier(identifier);
    const eligibleUser=user&&user.status!=="DELETED"&&user.emailNormalized&&user.emailVerifiedAt
      ?user:null;
    const code=String(randomInt(0,1_000_000)).padStart(6,"0");
    const expiresAt=new Date(Date.now()+this.resetCodeTtlMs);
    const challenge=await this.repository.createPasswordResetChallenge({
      userId:eligibleUser?.id??null,
      emailNormalized:eligibleUser?.emailNormalized??(identifier.includes("@")?identifier:""),
      codeHash:this.hashResetValue(code),expiresAt,
    });
    if(eligibleUser){
      if(!this.deliverEmailCode&&!this.exposePasswordResetCode)
        throw errors.forbidden("PASSWORD_RESET_DELIVERY_UNAVAILABLE","Email delivery is not configured.");
      if(this.deliverEmailCode){
        try {await this.deliverEmailCode(eligibleUser.emailNormalized!,code,"reset");}
        catch {throw errors.badRequest("PASSWORD_RESET_DELIVERY_FAILED","Recovery email could not be sent.");}
      }
    }

    return {
      requestId: challenge.id,
      expiresAt: expiresAt.toISOString(),
      ...(this.exposePasswordResetCode ? { debugCode: code } : {}),
    };
  }

  async verifyPasswordReset(input: PasswordResetVerifyRequest): Promise<PasswordResetVerifyResponse> {
    const challenge = await this.repository.getPasswordResetChallenge(input.requestId);
    const invalid = () => errors.badRequest("INVALID_RESET_CODE", "The verification code is invalid or expired.");

    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt.getTime() <= Date.now() ||
      challenge.attempts >= 5
    ) {
      throw invalid();
    }

    if (!this.resetValueMatches(input.code, challenge.codeHash) || !challenge.userId) {
      await this.repository.incrementPasswordResetAttempts(input.requestId);
      throw invalid();
    }

    const user = await this.repository.getUserById(challenge.userId);
    if (!user || !user.emailVerifiedAt || !user.emailNormalized || user.emailNormalized!==challenge.emailNormalized) throw invalid();
    this.ensureActive(user);
    this.ensurePasswordResetCooldown(user);

    const resetToken = randomBytes(32).toString("hex");
    const resetTokenExpiresAt = new Date(Date.now() + this.resetTokenTtlMs);
    await this.repository.verifyPasswordResetChallenge({
      id: challenge.id,
      resetTokenHash: this.hashResetValue(resetToken),
      resetTokenExpiresAt,
    });

    return {
      requestId: challenge.id,
      resetToken,
      resetTokenExpiresAt: resetTokenExpiresAt.toISOString(),
      username: user.username ?? "",
      email: user.emailNormalized,
    };
  }

  async completePasswordReset(input: PasswordResetCompleteRequest): Promise<void> {
    const challenge = await this.repository.getPasswordResetChallenge(input.requestId);
    if (
      !challenge ||
      !challenge.userId ||
      !challenge.verifiedAt ||
      !challenge.resetTokenHash ||
      !challenge.resetTokenExpiresAt ||
      challenge.resetTokenExpiresAt.getTime() <= Date.now() ||
      challenge.consumedAt ||
      !this.resetValueMatches(input.resetToken, challenge.resetTokenHash)
    ) {
      throw errors.badRequest("INVALID_RESET_TOKEN", "The password reset session is invalid or expired.");
    }

    const user = await this.repository.getUserById(challenge.userId);
    if (!user) throw errors.badRequest("INVALID_RESET_TOKEN", "The password reset session is invalid or expired.");
    this.ensureActive(user);
    this.ensurePasswordResetCooldown(user);

    // The existing verified-email / single-use reset token is mandatory for
    // either change. Reuse unchanged fields without asking for the current
    // password or silently replacing it. The same cooldown, transaction and
    // all-session revocation apply to all three modes.
    const username = (input.username??user.username??"").trim();
    const usernameNormalized = normalizeUsername(username);
    if (!usernameNormalized) throw errors.badRequest("INVALID_USERNAME", "Enter a valid username.");
    if(!input.password && usernameNormalized===user.usernameNormalized)
      throw errors.badRequest("NO_CREDENTIAL_CHANGE", "Choose a different username or a new password.");

    const passwordHash = input.password?await argon2.hash(input.password):user.passwordHash;
    const credentialResetAt = new Date();
    await this.repository.completePasswordReset({
      challengeId: challenge.id,
      userId: challenge.userId,
      username,
      usernameNormalized,
      passwordHash,
      credentialResetAt,
      cooldownCutoff: new Date(credentialResetAt.getTime() - this.resetCooldownMs),
    });
  }

  async login(input: LoginRequest, deviceLabel?: string): Promise<AuthResponse> {
    this.tokens.assertPlatformScope(input.clientPlatform);
    const authenticatedAt=new Date();
    const user = await this.repository.findUserByIdentifier(input.identifier);
    if (!user || !(await argon2.verify(user.passwordHash, input.password))) {
      throw errors.unauthorized("INVALID_CREDENTIALS", "The identifier or password is incorrect.");
    }
    this.ensureActive(user);
    return this.createAuthResponse(user, deviceLabel,authenticatedAt,input.clientPlatform);
  }

  async refresh(refreshToken: string,requestedPlatform?:ClientPlatform): Promise<AuthResponse> {
    this.tokens.assertPlatformScope(requestedPlatform);
    const currentHash = this.tokens.hashRefreshToken(refreshToken);
    const session = await this.repository.findSessionByRefreshHash(currentHash);
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw errors.unauthorized("INVALID_REFRESH_TOKEN", "The session is invalid or expired.");
    }
    const user = await this.repository.getUserById(session.userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);

    const clientPlatform=validateRefreshPlatform(session.clientPlatform,requestedPlatform);
    requireExplicitAdminPlatform(user.roles,clientPlatform);
    const access = await this.tokens.createAccessToken(user.id, user.roles,session.id,Date.now(),clientPlatform);
    const nextRefresh = this.tokens.createRefreshToken();
    if(!await this.repository.rotateSession(session.id, currentHash, nextRefresh.hash, nextRefresh.expiresAt))
      throw errors.unauthorized("INVALID_REFRESH_TOKEN","The session is invalid or expired.");
    return {
      accessToken: access.token,
      refreshToken: nextRefresh.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshTokenExpiresAt: nextRefresh.expiresAt.toISOString(),
      user: toUserDto(user,clientPlatform),
      ...(clientPlatform?{clientPlatform}:{}),
    };
  }

  async logout(refreshToken: string,accessToken?:string): Promise<void> {
    const identity=accessToken?await this.tokens.logoutIdentity(accessToken):null;
    if(identity){await this.repository.revokeSessionById(identity.userId,identity.sessionId);return;}
    await this.repository.revokeSessionByRefreshHash(this.tokens.hashRefreshToken(refreshToken));
  }

  /** Verify credentials for one deletion request without creating a session. */
  async verifyPublicDeletionCredentials(identifier:string,password:string){
    const user=await this.repository.findUserByIdentifier(identifier);
    if(!user||!(await argon2.verify(user.passwordHash,password)))throw errors.unauthorized("INVALID_CREDENTIALS","The identifier or password is incorrect.");
    this.ensureActive(user);
    if(!user.emailNormalized||!user.emailVerifiedAt)throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED","Verify your email before requesting deletion.");
    return user.id;
  }

  async verifyPrivacyIdentity(userId: string, password: string, requireEmail = false) {
    const user = await this.repository.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);
    if (!(await argon2.verify(user.passwordHash, password)))
      throw errors.forbidden("PRIVACY_PASSWORD_INVALID", "The current password is incorrect.");
    if (requireEmail && (!user.emailNormalized || !user.emailVerifiedAt))
      throw errors.forbidden("EMAIL_VERIFICATION_REQUIRED", "Verify your email before requesting deletion.");
    return toUserDto(user);
  }

  async me(userId: string,clientPlatform?:ClientPlatform) {
    const user = await this.repository.getUserById(userId);
    if (!user) throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
    this.ensureActive(user);
    return toUserDto(user,clientPlatform);
  }
}
