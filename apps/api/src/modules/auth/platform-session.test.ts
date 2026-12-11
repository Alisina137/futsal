import { describe, expect, it } from "vitest";
import { scopedRoles, validateRefreshPlatform, validateSessionPlatform, enforceScopedRoute } from "./platform-session.js";
import { TokenService } from "./token.service.js";
import type { UserRole } from "@leaguekick/contracts";
const id="00000000-0000-4000-8000-000000000001",sid="00000000-0000-4000-8000-000000000002";
describe("Phase 74 scoped sessions",()=>{
  it("preserves legacy and filters all roles by platform",()=>{
    const mixed:UserRole[]=["PLATFORM_ADMIN","VENUE_OWNER","TEAM_MANAGER"];
    expect(scopedRoles(mixed)).toEqual(mixed);
    expect(scopedRoles(mixed,"MOBILE")).toEqual(["VENUE_OWNER","TEAM_MANAGER"]);
    expect(scopedRoles(mixed,"WEB")).toEqual(["PLATFORM_ADMIN","VENUE_OWNER"]);
    expect(()=>scopedRoles(["PLATFORM_ADMIN"],"MOBILE")).toThrow();
    expect(()=>scopedRoles([],"WEB")).toThrow();
    expect(()=>scopedRoles(["REFEREE","VENUE_OWNER"],"WEB")).toThrow();
  });
  it("cannot switch or downgrade scope on refresh",()=>{
    expect(validateRefreshPlatform(null)).toBeUndefined();
    expect(validateRefreshPlatform("WEB","WEB")).toBe("WEB");
    expect(()=>validateRefreshPlatform("WEB","MOBILE")).toThrow();
    expect(()=>validateRefreshPlatform("WEB")).toThrow();
    expect(()=>validateRefreshPlatform(null,"WEB")).toThrow();
  });
  it("requires a matching authoritative session platform",()=>{
    const snapshot={status:"ACTIVE" as const,revokedAt:null,sessionActive:true,roles:["VENUE_OWNER"] as UserRole[],clientPlatform:"WEB" as const};
    expect(()=>validateSessionPlatform("WEB",snapshot)).not.toThrow();
    expect(()=>validateSessionPlatform("MOBILE",snapshot)).toThrow();
    expect(()=>validateSessionPlatform(undefined,snapshot)).toThrow();
    expect(()=>validateSessionPlatform("WEB",null)).toThrow();
  });
  it("rejects cross-platform JWT scope and live role revocation",async()=>{
    const tokens=new TokenService("test-secret-for-platform-session-74-long", "test", "test");
    let platform:"WEB"|"MOBILE"="WEB";
    let roles:UserRole[]=["VENUE_OWNER","TEAM_MANAGER"];
    tokens.setSnapshotValidator(async()=>({status:"ACTIVE",revokedAt:null,sessionActive:true,roles,clientPlatform:platform}));
    const {token}=await tokens.createAccessToken(id,roles,sid,Date.now(),"WEB");
    expect((await tokens.verifyAccessToken(token)).roles).toEqual(["VENUE_OWNER"]);
    platform="MOBILE";
    await expect(tokens.verifyAccessToken(token)).rejects.toThrow();
    platform="WEB";roles=["TEAM_MANAGER"];
    await expect(tokens.verifyAccessToken(token)).rejects.toThrow();
  });
  it("restricts authenticated browser routes and never elevates roles",()=>{
    const claims={userId:id,roles:["VENUE_OWNER"] as UserRole[],clientPlatform:"WEB" as const};
    expect(()=>enforceScopedRoute(claims,"/api/v1/owner/competitions?x=1")).not.toThrow();
    expect(()=>enforceScopedRoute(claims,"/api/v1/admin")).toThrow();
    expect(()=>enforceScopedRoute(claims,"/api/v1/bookings")).toThrow();
    expect(()=>enforceScopedRoute({...claims,roles:["COMPETITION_ADMIN"]},"/api/v1/owner/finance")).toThrow();
    expect(()=>enforceScopedRoute({...claims,roles:["COMPETITION_ADMIN"]},"/api/v1/owner/competitions")).toThrow();
    expect(()=>enforceScopedRoute({...claims,roles:["COMPETITION_ADMIN"]},"/api/v1/competition-admin/competitions")).not.toThrow();
    expect(()=>enforceScopedRoute(claims,"/api/v1/competition-admin/competitions")).toThrow();
    expect(()=>enforceScopedRoute({...claims,clientPlatform:"MOBILE"},"/api/v1/admin")).toThrow();
    expect(()=>enforceScopedRoute({...claims,clientPlatform:"MOBILE",roles:["REFEREE"]},"/api/v1/owner/competitions")).toThrow();
    expect(()=>enforceScopedRoute({...claims,clientPlatform:"MOBILE"},"/api/v1/owner/competitions")).not.toThrow();
    expect(()=>enforceScopedRoute({userId:id,roles:[]},"/api/v1/bookings")).not.toThrow();
  });
});
