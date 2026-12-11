import {describe,expect,it} from "vitest";
import {mobileProtectedDestination} from "../../mobile/src/lib/mobile-platform-access.ts";
import {webProtectedDestination} from "../../mobile/src/lib/web-platform-access.ts";
import {kabulScheduleIso} from "../../mobile/src/lib/competition-admin-form.ts";
import {enforceScopedRoute} from "../src/modules/auth/platform-session.js";
import type {UserRole} from "@leaguekick/contracts";
describe("Phase 78 assigned competition navigation and scope",()=>{
 it("never inherits owner access",()=>{
  const path="/competition-admin/123";
  expect(webProtectedDestination(path,["COMPETITION_ADMIN"])).toBeNull();
  expect(mobileProtectedDestination(path,["COMPETITION_ADMIN"])).toBeNull();
  expect(webProtectedDestination(path,["VENUE_OWNER"])).toBe("/dashboard");
  expect(mobileProtectedDestination(path,["REFEREE","COMPETITION_ADMIN"])).toBe("/dashboard");
  expect(webProtectedDestination("/owner/competitions",["COMPETITION_ADMIN"])).toBe("/dashboard");
 });
 it("requires a scoped competition admin token",()=>{
  const claims={userId:"x",roles:["COMPETITION_ADMIN"] as UserRole[]};
  const path="/api/v1/competition-admin/competitions";
  expect(()=>enforceScopedRoute({...claims,clientPlatform:"MOBILE"},path)).not.toThrow();
  expect(()=>enforceScopedRoute({...claims,clientPlatform:"WEB"},path)).not.toThrow();
  expect(()=>enforceScopedRoute(claims,path)).toThrow();
  expect(()=>enforceScopedRoute({...claims,clientPlatform:"WEB",roles:["VENUE_OWNER"]},path)).toThrow();
  expect(()=>enforceScopedRoute({...claims,clientPlatform:"MOBILE"},"/api/v1/owner/competitions")).toThrow();
 });
 it("parses Kabul schedule input independent of browser timezone",()=>{
  expect(kabulScheduleIso("2027-02-01 10:15")).toBe("2027-02-01T05:45:00.000Z");
  expect(kabulScheduleIso("2027-02-30 10:15")).toBeNull();
  expect(kabulScheduleIso("2027-02-01 24:15")).toBeNull();
  expect(kabulScheduleIso("2027-02-01T10:15Z")).toBeNull();
 });
});