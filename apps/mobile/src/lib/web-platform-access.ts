import type { AuthResponse, UserRole } from "@leaguekick/contracts";
import { resolvePlatformAccess } from "@leaguekick/contracts/platform-access";

/** Browser session metadata is validated before adoption or restoration. Backend
 * still verifies signed claims and the persisted session on every request. */
export function isWebSessionAllowed(session:Pick<AuthResponse,"user"|"clientPlatform">){
 if(session.clientPlatform!=="WEB")return false;
 const roles=session.user.roles, decision=resolvePlatformAccess("WEB",roles);
 return decision.allowed&&roles.length===decision.roles.length&&new Set(roles).size===roles.length&&roles.every(r=>decision.roles.includes(r));
}
/** Runtime and validated session both must agree; a locally cached role alone is insufficient. */
export function isPlatformAdminWorkspaceAllowed(runtime:string,session:Pick<AuthResponse,"user"|"clientPlatform">|null|undefined){
 return runtime==="web"&&Boolean(session&&session.user.status==="ACTIVE"&&session.user.roles.includes("PLATFORM_ADMIN")&&isWebSessionAllowed(session));
}
export type WebDestination="/dashboard"|"/admin"|"/owner/overview"|"/account-deletion"|"/login";
export function webLoginDestination(next:unknown,roles:readonly UserRole[]):WebDestination{
 const d=resolvePlatformAccess("WEB",roles);
 if(!d.allowed)return "/login";
 if(next==="/account-deletion")return "/account-deletion";
 if(next==="/admin"&&d.roles.includes("PLATFORM_ADMIN"))return "/admin";
 if(d.roles.length===1&&d.roles.includes("PLATFORM_ADMIN"))return "/admin";
 if(d.roles.length===1&&d.roles.includes("VENUE_OWNER"))return "/owner/overview";
 return "/dashboard";
}
export function webProtectedDestination(pathname:string,roles:readonly UserRole[]):WebDestination|null{
 const d=resolvePlatformAccess("WEB",roles);
 if(!d.allowed)return "/login";
 let path:string;
 try{path=decodeURIComponent(pathname.split(/[?#]/)[0]??"").toLowerCase().replace(/\/+$/,"");}catch{return "/dashboard";}
 if(path.includes("\\")||path.startsWith("//")||path.split("/").some(s=>s==="."||s===".."))return "/dashboard";
 if(path==="/role-subscriptions/competition-admin")return d.roles.includes("COMPETITION_ADMIN")||d.roles.includes("VENUE_OWNER")?null:"/dashboard";
 if(path==="/dashboard"||path==="/profile/account"||path==="/profile/email"||path==="/profile/credentials")return null;
 if(path==="/admin"||path.startsWith("/admin/"))return d.roles.includes("PLATFORM_ADMIN")?null:"/dashboard";
 if(path==="/competition-admin"||path.startsWith("/competition-admin/"))return d.roles.includes("COMPETITION_ADMIN")?null:"/dashboard";
 if(path==="/owner"||path.startsWith("/owner/"))return d.roles.includes("VENUE_OWNER")?null:"/dashboard";
 return "/dashboard";
}
