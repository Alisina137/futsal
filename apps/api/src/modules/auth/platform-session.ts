import type { UserRole } from "@leaguekick/contracts";
import { resolvePlatformAccess, type ClientPlatform } from "@leaguekick/contracts/platform-access";
import { errors } from "../../lib/errors.js";
import type { AccessClaims, AccessSnapshot } from "./token.service.js";

/** Transitional scoped sessions. Absence means legacy, never a guessed platform. */
export function scopedRoles(roles: UserRole[], platform?: ClientPlatform):UserRole[]{
  if(platform===undefined)return roles;
  const result=resolvePlatformAccess(platform,roles);
  if(!result.allowed)throw errors.forbidden(result.reason,"This account cannot access this platform.");
  return [...result.roles];
}

/** Phase 79: unscoped administrator sessions are no longer accepted.
 * Mixed-role accounts may still sign in on MOBILE with their non-admin roles. */
export function requireExplicitAdminPlatform(roles:readonly UserRole[],platform?:ClientPlatform){
  if(platform===undefined&&roles.includes("VENUE_STAFF"))throw errors.forbidden("PLATFORM_ROLE_DENIED","Staff must sign in using the mobile app.");
  if(platform===undefined&&roles.includes("PLATFORM_ADMIN"))
    throw errors.forbidden("PLATFORM_ROLE_DENIED","Platform administrators must sign in using the updated website or an eligible scoped non-admin mobile role.");
}

/** Signed JWT scope must agree with the authoritative session row, even on legacy tokens. */
export function validateSessionPlatform(platform:ClientPlatform|undefined,snapshot:AccessSnapshot|null){
  if(platform!==undefined&&(!snapshot||snapshot.clientPlatform!==platform))
    throw errors.unauthorized("SESSION_PLATFORM_MISMATCH","Sign in again on this platform.");
  if(platform===undefined&&snapshot?.clientPlatform!=null)
    throw errors.unauthorized("SESSION_PLATFORM_MISMATCH","Sign in again on this platform.");
}

/** Scope is immutable. A legacy refresh cannot create a scoped session. */
export function validateRefreshPlatform(stored:ClientPlatform|null|undefined,requested?:ClientPlatform):ClientPlatform|undefined{
  const platform=stored??undefined;
  if(platform!==requested)throw errors.unauthorized("SESSION_PLATFORM_MISMATCH","Sign in again on this platform.");
  return platform;
}

/** Explicit browser management allowlist. Public endpoints remain public.
 * Resource/assignment authorization in existing services remains mandatory.
 * Legacy clients remain unchanged until the coordinated cutover.
 */
export function enforceScopedRoute(claims:AccessClaims,originalUrl:string){
  const path=originalUrl.split("?")[0]!.replace(/\/+$/,"").toLowerCase();
  const deny=()=>{throw errors.forbidden("PLATFORM_ROUTE_DENIED","This operation is unavailable on this platform.");};
  if(claims.roles.includes("VENUE_STAFF")){
    if(claims.clientPlatform!=="MOBILE")deny();
    if(path==="/api/v1/users/me"||path==="/api/v1/staff"||path.startsWith("/api/v1/staff/"))return;
    deny();
  }
  if(path==="/api/v1/competition-admin"||path.startsWith("/api/v1/competition-admin/")){
    if(!claims.clientPlatform||!claims.roles.includes("COMPETITION_ADMIN"))deny();
    return;
  }
  if(claims.roles.includes("PLATFORM_ADMIN")&&claims.clientPlatform!=="WEB")deny();
  if(claims.clientPlatform===undefined)return;
  if(claims.clientPlatform==="MOBILE"){
    if(path==="/api/v1/admin"||path.startsWith("/api/v1/admin/"))deny();
    if(path==="/api/v1/owner"||path.startsWith("/api/v1/owner/")){
      if(claims.roles.includes("VENUE_OWNER"))return;
      deny();
    }
    return;
  }
  if(path==="/api/v1/auth/role-subscriptions"||path==="/api/v1/auth/role-subscriptions/competition_admin/request"){
    if(claims.roles.includes("COMPETITION_ADMIN")||claims.roles.includes("VENUE_OWNER"))return;
    deny();
  }
  if(path==="/api/v1/users/me"||path==="/api/v1/users/me/avatar"||path==="/api/v1/auth/email-verification/request"||path==="/api/v1/auth/email-verification/confirm")return;
  if(path==="/api/v1/admin"||path.startsWith("/api/v1/admin/")){
    if(!claims.roles.includes("PLATFORM_ADMIN"))deny();
    return;
  }
  if(path==="/api/v1/owner"||path.startsWith("/api/v1/owner/")){
    if(claims.roles.includes("VENUE_OWNER"))return;
  }
  deny();
}

/** Origin is a browser transport signal, NOT device attestation. Reject older
 * browser bundles that omit scope and prevent a real browser sending MOBILE
 * requests. Non-browser legacy clients remain compatible during OTA rollout. */
export function requireBrowserScope(platform:ClientPlatform|undefined,origin:string|undefined){
 if(origin!==undefined&&platform!=="WEB")throw errors.forbidden("WEB_SCOPE_REQUIRED","Sign in using the updated management website.");
}
