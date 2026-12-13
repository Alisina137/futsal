import type {UserRole} from "@leaguekick/contracts";
import {mobileProtectedDestination} from "./mobile-platform-access";
import {managerOverviewInboxOrigin} from "./team-manager-overview-destinations";
export type BackState={index?:number;type?:string;routes:readonly BackRoute[]};
export type BackRoute={key:string;name:string;state?:BackState;params?:unknown};
export type BackDestination="/home"|"/dashboard"|"/dashboard/referee"|"/owner/overview"|"/competition-admin"|"/login";
export type BackAction={kind:"exit"}|{kind:"pop"}|{kind:"route";path:string};
export type BackVisit={key:string;path:string;origin?:string;completed?:boolean};
const publicRoots=new Set(["/home","/venues","/teams","/competitions","/notifications","/settings","/bookings","/feed","/dashboard","/dashboard/player","/dashboard/referee"]);
const ownerRoots=new Set(["/owner","/owner/overview","/owner/bookings","/owner/schedule","/owner/competitions","/owner/posts","/owner/analytics","/owner/settings","/schedule"]);
const authPaths=new Set(["/login","/register","/forgot-password","/reset-password"]);
const fixedParents:Record<string,string>={
 "/search":"/home","/support":"/settings","/roles":"/settings","/notifications/preferences":"/notifications",
 "/booking/team":"/dashboard","/booking/program-receipt":"/dashboard","/booking/confirm":"/venues","/booking/recurring":"/venues","/booking/series":"/bookings",
 "/posts/create":"/home","/venues/following":"/venues","/venues/nearby":"/venues","/venues/offline-maps":"/venues","/venues/popular":"/venues",
 "/teams/create":"/teams","/teams/following":"/teams","/teams/invitations":"/teams","/teams/my":"/teams","/teams/popular":"/teams",
 "/competitions/following":"/competitions","/competitions/live":"/competitions","/competitions/my":"/competitions","/competitions/ongoing":"/competitions","/competitions/popular":"/competitions","/competitions/registration":"/competitions",
 "/owner/block-time":"/owner/schedule","/owner/manual-booking":"/owner/schedule","/owner/blocks":"/owner/schedule","/owner/booking-series":"/owner/bookings","/owner/customers":"/owner/bookings",
 "/owner/competitions/create":"/owner/competitions","/owner/manual-teams":"/owner/competitions","/owner/posts/create":"/owner/posts","/owner/promotions":"/owner/posts","/owner/promotions/create":"/owner/promotions","/owner/media-profile":"/owner/posts","/owner/media-reviews":"/owner/posts",
 "/owner/onboarding":"/owner/overview","/owner/subscription":"/owner/settings","/owner/referees":"/owner/settings","/owner/staff":"/owner/settings",
 "/owner/timetable/weekly":"/owner/schedule","/owner/timetable/edit":"/owner/timetable/weekly","/owner/timetable/exceptions":"/owner/schedule","/owner/timetable/exception":"/owner/timetable/exceptions",
 "/account-deletion":"/settings"
};
export function normalizeBackPath(value:string):string|null{
 const path=value.split(/[?#]/)[0]?.replace(/\/+$/,"")||"/";
 if(!path.startsWith("/")||path.startsWith("//")||path.includes("\\")||path.includes("%")||path.split("/").some(p=>p==="."||p===".."))return null;
 return path;
}
export function defaultBackDestination(roles:readonly UserRole[],authenticated:boolean):BackDestination{
 if(!authenticated)return "/login";
 if(roles.includes("VENUE_STAFF"))return "/dashboard";
 if(roles.includes("REFEREE"))return "/dashboard/referee";
 if(roles.includes("VENUE_OWNER"))return "/owner/overview";
 if(roles.includes("COMPETITION_ADMIN"))return "/competition-admin";
 return "/home";
}
export function isBackRoot(path:string){return publicRoots.has(path)||ownerRoots.has(path)||path==="/competition-admin"||path==="/login";}
export function semanticParent(path:string,roles:readonly UserRole[],authenticated:boolean,venueId?:string):string{
 const fallback=defaultBackDestination(roles,authenticated);
 if(!authenticated)return "/login";
 if((path==="/booking/confirm"||path==="/booking/recurring")&&venueId&&/^[A-Za-z0-9_-]{1,100}$/.test(venueId))return "/venues/"+venueId;
 if(fixedParents[path])return fixedParents[path]!;
 if(/^\/profile\//.test(path)||/^\/role-subscriptions\//.test(path))return "/settings";
 if(/^\/owner\/competitions\/[^/]+\/manage$/.test(path))return "/owner/competitions";
 if(/^\/competition-admin\/[^/]+$/.test(path))return "/competition-admin";
 if(/^\/(teams|competitions)\/[^/]+\/.+/.test(path))return path.split("/").slice(0,3).join("/");
 if(/^\/posts\/[^/]+\/comments$/.test(path))return path.split("/").slice(0,3).join("/");
 if(/^\/(venues|teams|competitions)\/[^/]+$/.test(path))return "/"+path.split("/")[1];
 if(/^\/(people|players|posts)\//.test(path))return "/home";
 if(path.startsWith("/owner/"))return "/owner/overview";
 return fallback;
}
function allowed(path:string,roles:readonly UserRole[],authenticated:boolean){
 if(!normalizeBackPath(path)||path==="/")return false;
 if(authPaths.has(path))return !authenticated;
 if(!authenticated)return path==="/account-deletion";
 return mobileProtectedDestination(path,roles)===null;
}
export function decideBack(input:{path:string;roles:readonly UserRole[];authenticated:boolean;current?:BackVisit;previous?:BackVisit;venueId?:string;completedTarget?:string}):BackAction{
 const {roles,authenticated,current,previous}=input;
 const fallback=defaultBackDestination(roles,authenticated),path=normalizeBackPath(input.path);
 if(!path)return {kind:"route",path:fallback};
 if(input.completedTarget&&normalizeBackPath(input.completedTarget)!==path&&allowed(input.completedTarget,roles,authenticated))return {kind:"route",path:input.completedTarget};
 if(authenticated&&authPaths.has(path))return {kind:"route",path:fallback};
 if(path===fallback||(authenticated&&path==="/dashboard"&&roles.includes("REFEREE")))return {kind:"exit"};
 // A dashboard-opened inbox is a secondary destination, not a public tab switch.
 if(previous&&managerOverviewInboxOrigin(path,roles,current,previous)&&allowed(previous.path,roles,authenticated))return {kind:"pop"};
 if(isBackRoot(path))return {kind:"route",path:fallback};
 if(!allowed(path,roles,authenticated))return {kind:"route",path:fallback};
 if(previous&&current?.path===path&&current.origin===previous.key&&previous.path!==path&&!previous.completed&&allowed(previous.path,roles,authenticated))return {kind:"pop"};
 const parent=semanticParent(path,roles,authenticated,input.venueId);
 return {kind:"route",path:parent!==path&&allowed(parent,roles,authenticated)?parent:fallback};
}
function focusedRoute(state:BackState|undefined):BackRoute|undefined{return state?.routes[state.index??state.routes.length-1];}
function leaf(route:BackRoute|undefined):BackRoute|undefined{return route?.state?leaf(focusedRoute(route.state))??route:route;}
/** Only a real stack predecessor can be popped. A tab history entry is never an origin. */
export function focusedStackEntries(state:BackState|undefined):{current?:BackRoute;previous?:BackRoute}{
 let level=state;let previous:BackRoute|undefined;let current:BackRoute|undefined;
 while(level){const index=level.index??level.routes.length-1;current=level.routes[index];if(!current)break;
  if(level.type==="stack"&&index>0)previous=leaf(level.routes[index-1]);
  level=current.state;
 }
 return {...(current?{current}:{}),...(previous?{previous}:{})};
}
export function rememberVisit(visits:Map<string,BackVisit>,last:BackVisit|undefined,key:string,path:string,previousKey?:string,suppressOrigin=false):BackVisit{
 const existing=visits.get(key);
 // Re-entering an existing native route can establish a fresh origin if the real
 // predecessor matches. Synthetic fallback transitions never establish one.
 const origin=!suppressOrigin&&last&&!last.completed&&last.key!==key&&last.key===previousKey&&last.path!==path?last.key:undefined;
 if(existing?.path===path&&!suppressOrigin&&!origin){
  // A changed native predecessor invalidates the old origin, even if the
  // route key is reused. Preserve completion until an actual new visit.
  if(existing.origin&&existing.origin!==previousKey){const {origin:_stale,...rest}=existing;visits.set(key,rest);return rest;}
  return existing;
 }
 const next:BackVisit={key,path,...(origin?{origin}:{})};
 visits.set(key,next);
 if(visits.size>160){const oldest=visits.keys().next().value;if(oldest!==undefined)visits.delete(oldest);}
 return next;
}
