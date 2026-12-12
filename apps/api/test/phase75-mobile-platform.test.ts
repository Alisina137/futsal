import {describe,expect,it} from "vitest";
import type {AuthResponse,UserRole} from "@leaguekick/contracts";
import {resolvePlatformAccess} from "@leaguekick/contracts/platform-access";
import {platformAuthPayload,isNativeSessionAllowed,mobileProtectedDestination} from "../../mobile/src/lib/mobile-platform-access.ts";
import {loginDestination} from "../../mobile/src/lib/login-destination.ts";
import {availableDashboardRoles} from "../../mobile/src/lib/dashboard-role-options.ts";
import {classifySessionFailure} from "../../mobile/src/lib/session-recovery.ts";

const roles:UserRole[]=["PLAYER","TEAM_MANAGER","REFEREE","VENUE_STAFF","COMPETITION_ADMIN","VENUE_OWNER","PLATFORM_ADMIN"];
const session=(assigned:UserRole[],clientPlatform?:"MOBILE"|"WEB")=>({user:{roles:assigned},...(clientPlatform?{clientPlatform}:{})}) as Pick<AuthResponse,"user"|"clientPlatform">;
describe("Phase 75 mobile platform adoption",()=>{
 it("uses runtime scope on login/register/refresh",()=>{
   const payload={identifier:"demo",password:"password",clientPlatform:"WEB"};
   expect(platformAuthPayload(payload,true)).toEqual({identifier:"demo",password:"password",clientPlatform:"MOBILE"});
   expect(platformAuthPayload(payload,false)).toEqual({identifier:"demo",password:"password",clientPlatform:"WEB"});
   expect(platformAuthPayload({refreshToken:"token",clientPlatform:undefined},true)).toEqual({refreshToken:"token",clientPlatform:"MOBILE"});
   expect(platformAuthPayload({username:"demo",clientPlatform:undefined},false)).toEqual({username:"demo",clientPlatform:"WEB"});
 });
 it("rejects legacy, web, admin-only and inconsistent native session DTOs",()=>{
   expect(isNativeSessionAllowed(session([]))).toBe(false);
   expect(isNativeSessionAllowed(session([],"WEB"))).toBe(false);
   expect(isNativeSessionAllowed(session(["PLATFORM_ADMIN"],"MOBILE"))).toBe(false);
   expect(isNativeSessionAllowed(session(["REFEREE","PLAYER"],"MOBILE"))).toBe(false);
   for(let mask=0;mask<128;mask++){
     const assigned=roles.filter((_,index)=>Boolean(mask&(1<<index)));
     const decision=resolvePlatformAccess("MOBILE",assigned);
     if(decision.allowed)expect(isNativeSessionAllowed(session([...decision.roles],"MOBILE"))).toBe(true);
     else expect(isNativeSessionAllowed(session(assigned,"MOBILE"))).toBe(false);
   }
 });
 it("blocks admin deep links and restricts dashboard/owner routes",()=>{
   for(const role of roles)expect(mobileProtectedDestination("/admin/",[role])).not.toBeNull();
   expect(mobileProtectedDestination("/admin?next=home",[])).toBe("/home");
   expect(mobileProtectedDestination("/%61dmin",["VENUE_OWNER"])).toBe("/home");
   expect(mobileProtectedDestination("/owner/overview",["VENUE_OWNER"])).toBeNull();
   expect(mobileProtectedDestination("/owner/competitions",["COMPETITION_ADMIN"])).toBe("/home");
   expect(mobileProtectedDestination("/owner/schedule",["VENUE_STAFF"])).toBe("/dashboard");
   expect(mobileProtectedDestination("/home",["VENUE_STAFF"])).toBe("/dashboard");
   expect(mobileProtectedDestination("/dashboard",["VENUE_STAFF"])).toBeNull();
   expect(mobileProtectedDestination("/dashboard/player",["REFEREE","PLAYER"])).toBe("/dashboard/referee");
   expect(mobileProtectedDestination("/dashboard/referee",["PLAYER"])).toBe("/dashboard");
   expect(mobileProtectedDestination("/profile/player",[])).toBe("/dashboard");
   expect(mobileProtectedDestination("/home",[])).toBeNull();
   expect(mobileProtectedDestination("/notifications",["REFEREE"])).toBeNull();
   expect(mobileProtectedDestination("/home",["PLATFORM_ADMIN"])).toBe("/login");
 });
 it("preserves account deletion and rejects native admin destination overrides",()=>{
   expect(loginDestination("/admin",true,true)).toBe("/home");
   expect(loginDestination("/account-deletion",true,true)).toBe("/account-deletion");
   expect(loginDestination("/admin",false,false)).toBe("/admin");
   expect(loginDestination("https://evil.invalid",false,true)).toBe("/home");
 });
 it("shows only allowed native dashboard choices",()=>{
   expect(availableDashboardRoles(["COMPETITION_ADMIN","VENUE_STAFF"],true)).toEqual(["COMPETITION_ADMIN","VENUE_STAFF"]);
   expect(availableDashboardRoles(["COMPETITION_ADMIN","VENUE_STAFF"])).toEqual([]);
   expect(availableDashboardRoles(["REFEREE","PLAYER","VENUE_OWNER"],true)).toEqual(["REFEREE"]);
   expect(availableDashboardRoles([],true)).toEqual([]);
   expect(classifySessionFailure({status:403,code:"PLATFORM_ROLE_DENIED"})).toBe("signed_out");
   expect(classifySessionFailure({status:401,code:"SESSION_PLATFORM_MISMATCH"})).toBe("signed_out");
 });
});