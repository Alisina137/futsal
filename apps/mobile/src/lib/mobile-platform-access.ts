import type { AuthResponse, UserRole } from "@leaguekick/contracts";
import { resolvePlatformAccess } from "@leaguekick/contracts/platform-access";

/** All current clients request the scope for their runtime. Caller input cannot override it. */
export function platformAuthPayload<T extends {clientPlatform?:unknown}>(input:T,native:boolean){
  const {clientPlatform:_ignored,...body}=input;
  return {...body,clientPlatform:native?"MOBILE" as const:"WEB" as const};
}
export function isNativeSessionAllowed(session:Pick<AuthResponse,"user"|"clientPlatform">):boolean{
  if(session.clientPlatform!=="MOBILE")return false;
  const roles=session.user.roles;
  const policy=resolvePlatformAccess("MOBILE",roles);
  return policy.allowed&&roles.length===policy.roles.length&&new Set(roles).size===roles.length&&roles.every(role=>policy.roles.includes(role));
}

/** Client navigation is defense in depth, not resource authorization.
 * Preserve public/community journeys and existing service-level ownership.
 * Dedicated staff/competition management must not inherit venue ownership. */
export function mobileProtectedDestination(pathname:string,roles:readonly UserRole[]):"/home"|"/dashboard"|"/dashboard/referee"|"/login"|null{
  const decision=resolvePlatformAccess("MOBILE",roles);
  if(!decision.allowed)return "/login";
  const allowed=decision.roles;
  let path:string;
  try{path=decodeURIComponent(pathname.split(/[?#]/)[0]??"").toLowerCase().replace(/\/+$/,"");}catch{return "/home";}
  const within=(prefix:string)=>path===prefix||path.startsWith(prefix+"/");
  if(!path.startsWith("/")||path.startsWith("//")||path.includes("\\")||path.split("/").some(p=>p==="."||p===".."))return "/home";
  if(allowed.includes("VENUE_STAFF"))return path==="/dashboard"?null:"/dashboard";
  if(within("/admin"))return "/home";
  if(path==="/booking/program-receipt")return allowed.includes("TEAM_MANAGER")?null:"/dashboard";
  if(/^\/competitions\/[^/]+\/team-manager$/.test(path))return allowed.includes("TEAM_MANAGER")?null:"/dashboard";
  if(within("/competition-admin"))return allowed.includes("COMPETITION_ADMIN")?null:"/dashboard";
  if(within("/owner")||within("/schedule"))return allowed.includes("VENUE_OWNER")?null:"/home";
  if(within("/dashboard/player")||within("/profile/player"))return allowed.includes("PLAYER")?null:allowed.includes("REFEREE")?"/dashboard/referee":"/dashboard";
  if(within("/dashboard/referee"))return allowed.includes("REFEREE")?null:"/dashboard";
  return null;
}
