import {describe,expect,it} from "vitest";
import type {AuthResponse,UserRole} from "@leaguekick/contracts";
import {resolvePlatformAccess} from "@leaguekick/contracts/platform-access";
import {isWebSessionAllowed,webLoginDestination,webProtectedDestination} from "../../mobile/src/lib/web-platform-access.ts";
import {requireBrowserScope} from "../src/modules/auth/platform-session.js";
const roles:UserRole[]=["PLAYER","TEAM_MANAGER","REFEREE","VENUE_STAFF","COMPETITION_ADMIN","VENUE_OWNER","PLATFORM_ADMIN"];
describe("Phase 76 scoped web access",()=>{
 it("rejects role-less, wrong scope and unfiltered grants",()=>{
  for(let mask=0;mask<128;mask++){
   const r=roles.filter((_,i)=>Boolean(mask&(1<<i))),d=resolvePlatformAccess("WEB",r);
   const session=(roles:readonly UserRole[],scope:unknown)=>({user:{roles},clientPlatform:scope}) as Pick<AuthResponse,"user"|"clientPlatform">;
   if(d.allowed)expect(isWebSessionAllowed(session(d.roles,"WEB"))).toBe(true);
   else expect(isWebSessionAllowed(session(r,"WEB"))).toBe(false);
   expect(isWebSessionAllowed(session(r,"MOBILE"))).toBe(false);
   expect(isWebSessionAllowed(session(r,undefined))).toBe(false);
  }
 });
 it("maps only management routes without role escalation",()=>{
  expect(webLoginDestination("/admin",["VENUE_OWNER"])).toBe("/owner/overview");
  expect(webLoginDestination("/account-deletion",["COMPETITION_ADMIN"])).toBe("/account-deletion");
  expect(webLoginDestination("/admin",["PLAYER"])).toBe("/login");
  expect(webProtectedDestination("/admin",["VENUE_OWNER"])).toBe("/dashboard");
  expect(webProtectedDestination("/owner/overview",["COMPETITION_ADMIN"])).toBe("/dashboard");
  expect(webProtectedDestination("/owner/bookings",["VENUE_OWNER"])).toBeNull();
  expect(webProtectedDestination("/bookings",["PLATFORM_ADMIN"])).toBe("/dashboard");
  expect(webProtectedDestination("/%61dmin",["VENUE_OWNER"])).toBe("/dashboard");
  expect(webProtectedDestination("/profile/account",["COMPETITION_ADMIN"])).toBeNull();
 });
 it("blocks legacy and mobile credentials on browser-origin transport, without breaking old native clients",()=>{
  expect(()=>requireBrowserScope("WEB","https://example.invalid")).not.toThrow();
  expect(()=>requireBrowserScope(undefined,"https://example.invalid")).toThrow();
  expect(()=>requireBrowserScope("MOBILE","https://example.invalid")).toThrow();
  expect(()=>requireBrowserScope(undefined,undefined)).not.toThrow();
 });
});