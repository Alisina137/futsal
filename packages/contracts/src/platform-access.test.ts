import { describe, expect, it } from "vitest";
import { userRoleSchema, type UserRole } from "./index";
import { PLATFORM_ROLE_ACCESS, resolvePlatformAccess, roleAllowsPlatform,
  selectPlatformWorkspace, canAccessPlatformWorkspace, type ClientPlatform } from "./platform-access";

const roles = userRoleSchema.options;
const web = ["COMPETITION_ADMIN", "VENUE_OWNER", "PLATFORM_ADMIN"] as const;
describe("Phase 73 approved platform access policy", () => {
  it("covers every contract role plus the baseline account", () => {
    expect(Object.keys(PLATFORM_ROLE_ACCESS).sort()).toEqual([...roles, "NORMAL_USER"].sort());
    for (const role of roles) {
      expect(roleAllowsPlatform(role, "WEB")).toBe(web.some(value => value === role));
      expect(roleAllowsPlatform(role, "MOBILE")).toBe(role !== "PLATFORM_ADMIN");
    }
    expect(resolvePlatformAccess("MOBILE", [])).toMatchObject({allowed:true,roles:[],defaultWorkspace:"community"});
    expect(resolvePlatformAccess("WEB", []).allowed).toBe(false);
  });
  it("exhaustively checks all 128 role subsets on both platforms", () => {
    for (let mask=0; mask<2**roles.length; mask++) {
      const grants=roles.filter((_,i)=>Boolean(mask & (1<<i)));
      for (const platform of ["MOBILE","WEB"] as const) {
        const decision=resolvePlatformAccess(platform,grants);
        const expected=grants.includes("REFEREE") ?
          (platform==="MOBILE"?["REFEREE"]:[]) :
          grants.filter(role=>platform==="MOBILE"?role!=="PLATFORM_ADMIN":web.some(value=>value===role));
        expect(decision.allowed).toBe(expected.length>0 || (platform==="MOBILE" && grants.length===0));
        expect([...decision.roles].sort()).toEqual([...expected].sort());
        expect(new Set(decision.roles).size).toBe(decision.roles.length);
        expect(resolvePlatformAccess(platform,[...grants].reverse())).toEqual(decision);
        if(decision.allowed) expect(canAccessPlatformWorkspace(decision,decision.defaultWorkspace)).toBe(true);
        else expect(selectPlatformWorkspace(decision,"community")).toBeNull();
      }
    }
  });
  it("does not grant admin-only accounts a mobile community fallback", () => {
    expect(resolvePlatformAccess("MOBILE",["PLATFORM_ADMIN"])).toMatchObject({allowed:false,roles:[],workspaces:[]});
  });
  it("isolates mixed owner/player grants and rejects unauthorized preferences", () => {
    const grants:UserRole[]=["PLAYER","VENUE_OWNER","VENUE_OWNER"];
    const browser=resolvePlatformAccess("WEB",grants);
    expect(browser.roles).toEqual(["VENUE_OWNER"]);
    expect(selectPlatformWorkspace(browser,"player")).toBe("venue-owner");
    expect(canAccessPlatformWorkspace(browser,"community")).toBe(false);
    const mobile=resolvePlatformAccess("MOBILE",grants);
    expect(selectPlatformWorkspace(mobile,"player")).toBe("player");
    expect(canAccessPlatformWorkspace(mobile,"platform-admin")).toBe(false);
    expect(grants).toEqual(["PLAYER","VENUE_OWNER","VENUE_OWNER"]);
  });
  it("never exposes admin privileges in a mixed mobile account", () => {
    const decision=resolvePlatformAccess("MOBILE",["PLATFORM_ADMIN","COMPETITION_ADMIN"]);
    expect(decision.roles).toEqual(["COMPETITION_ADMIN"]);
    expect(selectPlatformWorkspace(decision,"platform-admin")).toBe("competition-admin");
  });
  it("preserves referee exclusivity even if conflicting grants appear", () => {
    const decision=resolvePlatformAccess("MOBILE",["REFEREE","PLAYER","VENUE_OWNER"]);
    expect(decision.roles).toEqual(["REFEREE"]);
    expect(decision.workspaces).toEqual(["referee"]);
    expect(resolvePlatformAccess("WEB",["REFEREE","VENUE_OWNER"]).allowed).toBe(false);
  });
  it("fails closed for malformed runtime contexts", () => {
    expect(resolvePlatformAccess("DESKTOP" as ClientPlatform,["PLATFORM_ADMIN"]).allowed).toBe(false);
    for(const role of ["NORMAL_USER","UNKNOWN","__proto__","constructor"]) {
      expect(resolvePlatformAccess("MOBILE",[role as UserRole]).allowed).toBe(false);
    }
    expect(resolvePlatformAccess("WEB",null as unknown as UserRole[]).allowed).toBe(false);
  });
  it("denies route-like strings and preserves only allowed explicit selections", () => {
    const decision=resolvePlatformAccess("WEB",["VENUE_OWNER","COMPETITION_ADMIN"]);
    expect(selectPlatformWorkspace(decision,"competition-admin")).toBe("competition-admin");
    expect(canAccessPlatformWorkspace(decision,"/admin")).toBe(false);
    expect(selectPlatformWorkspace(decision,"https://example.test")).toBe("venue-owner");
  });
});
