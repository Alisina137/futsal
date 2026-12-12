import { clientPlatformSchema } from "@leaguekick/contracts";
import type { ClientPlatform } from "@leaguekick/contracts/platform-access";
import { scopedRoles, validateSessionPlatform,requireExplicitAdminPlatform } from "./platform-session.js";
import { createHash, randomBytes } from "node:crypto";
import type { UserRole } from "@leaguekick/contracts";
import { userRoleSchema } from "@leaguekick/contracts";
import { SignJWT, jwtVerify } from "jose";
import { errors } from "../../lib/errors.js";

export type AccessClaims = { userId: string; roles: UserRole[]; sessionId?:string; clientPlatform?: ClientPlatform };
export type AccessAccountStatus = "ACTIVE" | "SUSPENDED" | "DELETED" | null;
export type AccessSnapshot={status:AccessAccountStatus;revokedAt:Date|null;sessionActive:boolean;roles:UserRole[];clientPlatform?:ClientPlatform|null};

export class TokenService {
  private readonly key: Uint8Array;
  private snapshotValidator:((userId:string,sessionId?:string)=>Promise<AccessSnapshot>)|null=null;
  private accessValidator: ((userId: string) => Promise<AccessAccountStatus>) | null = null;
  private currentAdminRoles:((userId:string)=>Promise<UserRole[]>)|null=null;
  private sessionValidator:((userId:string,sessionId:string)=>Promise<boolean>)|null=null;
  private sessionsRevokedAt:((userId:string)=>Promise<Date|null>)|null=null;

  constructor(
    secret: string,
    private readonly issuer: string,
    private readonly audience: string,
    private readonly requireScopedSessions = false,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  assertPlatformScope(platform?: ClientPlatform) {
    if (this.requireScopedSessions && platform === undefined)
      throw errors.unauthorized("SESSION_PLATFORM_MISMATCH", "Update the app and sign in again on this platform.");
  }

  async createAccessToken(userId: string, roles: UserRole[],sessionId?:string,authenticatedAt=Date.now(),clientPlatform?:ClientPlatform) {
    this.assertPlatformScope(clientPlatform);
    requireExplicitAdminPlatform(roles,clientPlatform);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const token = await new SignJWT({ roles:scopedRoles(roles,clientPlatform), authTimeMs: authenticatedAt,...(clientPlatform?{clientPlatform}:{}),...(sessionId?{sid:sessionId}:{}) })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.key);
    return { token, expiresAt };
  }

  async verifyAccessToken(token: string): Promise<AccessClaims> {
    let userId: string;
    let roles: UserRole[];
    let payloadAuthTimeMs: number | null = null;
    let sessionId:string|undefined;
    let clientPlatform:ClientPlatform|undefined;

    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: this.issuer, audience: this.audience, algorithms:["HS256"], requiredClaims:["sub","iat","exp"] });
      if (!payload.sub) throw new Error("missing sub");
      const parsedRoles = userRoleSchema.array().safeParse(payload.roles);
      if (!parsedRoles.success) throw new Error("invalid roles");
      userId = payload.sub;
      if(payload.sid!==undefined){if(typeof payload.sid!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sid))throw Error("invalid session");sessionId=payload.sid;}
      clientPlatform = payload.clientPlatform===undefined?undefined:clientPlatformSchema.parse(payload.clientPlatform);
      roles = parsedRoles.data;
      payloadAuthTimeMs = typeof payload.authTimeMs === "number" ? payload.authTimeMs : typeof payload.iat === "number" ? payload.iat * 1000 : null;
    } catch {
      throw errors.unauthorized("INVALID_ACCESS_TOKEN", "The access token is invalid or expired.");
    }

    this.assertPlatformScope(clientPlatform);
    // One fresh snapshot per authenticated request. No cross-request authorization cache.
    const snapshot=this.snapshotValidator?await this.snapshotValidator(userId,sessionId):null;
    validateSessionPlatform(clientPlatform,snapshot);
    if (snapshot||this.accessValidator) {
      const status = snapshot?snapshot.status:await this.accessValidator!(userId);
      if (status === "SUSPENDED") {
        throw errors.forbidden("ACCOUNT_SUSPENDED", "This account is suspended. Contact the platform administrator.");
      }
      if (status !== "ACTIVE") {
        throw errors.unauthorized("ACCOUNT_UNAVAILABLE", "This account is unavailable.");
      }
    }

    if (snapshot||this.sessionsRevokedAt) {
      const watermark = snapshot?snapshot.revokedAt:await this.sessionsRevokedAt!(userId);
      const issuedAt = typeof payloadAuthTimeMs === "number" ? payloadAuthTimeMs : 0;
      if (watermark && issuedAt <= watermark.getTime())
        throw errors.unauthorized("SESSION_REVOKED", "Your sessions have been revoked. Sign in again.");
    }

    if(snapshot||this.sessionValidator){
      // Legacy access JWTs refresh transparently into session-bound tokens.
      if(!sessionId)throw errors.unauthorized("INVALID_ACCESS_TOKEN","Refresh your session.");
      if(!(snapshot?snapshot.sessionActive:await this.sessionValidator!(userId,sessionId)))throw errors.unauthorized("SESSION_REVOKED","Your session has been revoked. Sign in again.");
    }
    if(roles.length>0&&(snapshot||this.currentAdminRoles)){
      const liveRoles=snapshot?snapshot.roles:await this.currentAdminRoles!(userId);
      if(roles.includes("PLATFORM_ADMIN")&&!liveRoles.includes("PLATFORM_ADMIN"))
        throw errors.forbidden("ADMIN_ACCESS_REVOKED",
          "Administrator privileges have been revoked. Sign in again.");
      // Live checks may remove a role but must never elevate an older token.
      roles=roles.filter(role=>liveRoles.includes(role));
    }

    // A legacy token issued before a role grant must also fail closed for a now-admin account.
    requireExplicitAdminPlatform(snapshot?.roles??roles,clientPlatform);
    requireExplicitAdminPlatform(roles,clientPlatform);
    if(clientPlatform){
      const eligible=scopedRoles(snapshot!.roles,clientPlatform);
      roles=roles.filter(role=>eligible.includes(role));
      if(clientPlatform==="WEB"&&!roles.length) throw errors.forbidden("PLATFORM_ROLE_DENIED","This session no longer has web management access.");
    }
    // A staff identity cannot fall back to an ordinary session if its role was removed from the signed token.
    if(snapshot?.roles.includes("VENUE_STAFF")&&!roles.includes("VENUE_STAFF"))throw errors.forbidden("PLATFORM_ROLE_DENIED","Sign in again using the staff account.");
    return { userId, roles,...(sessionId?{sessionId}:{}),...(clientPlatform?{clientPlatform}:{}) };
  }

  setSnapshotValidator(validator:(userId:string,sessionId?:string)=>Promise<AccessSnapshot>){this.snapshotValidator=validator;}

  setSessionValidator(validator:(userId:string,sessionId:string)=>Promise<boolean>){this.sessionValidator=validator;}

  // Only for revocation: verify signature/issuer/audience, never grant access.
  async logoutIdentity(token:string):Promise<{userId:string;sessionId:string}|null>{
    try{const {payload}=await jwtVerify(token,this.key,{issuer:this.issuer,audience:this.audience,algorithms:["HS256"],requiredClaims:["sub","iat","exp"]});
      if(!payload.sub||typeof payload.sid!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sid))return null;
      return {userId:payload.sub,sessionId:payload.sid};
    }catch{return null;}
  }

  setAccessValidator(validator: (userId: string) => Promise<AccessAccountStatus>) {
    this.accessValidator = validator;
  }

  setAdminRoleValidator(validator:(userId:string)=>Promise<UserRole[]>){
    this.currentAdminRoles=validator;
  }

  setSessionRevocationValidator(validator:(userId:string)=>Promise<Date|null>){
    this.sessionsRevokedAt=validator;
  }

  createRefreshToken() {
    const token = randomBytes(48).toString("base64url");
    return { token, hash: this.hashRefreshToken(token), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) };
  }

  hashRefreshToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }
}
