import {describe,it,expect} from "vitest";
import {randomUUID} from "node:crypto";
import {TokenService,type AccessAccountStatus} from "../src/modules/auth/token.service.js";
import type {UserRole} from "@leaguekick/contracts";

describe("Phase 1 administrator authorization",()=>{
  const make=()=>{
    const tokens=new TokenService("a".repeat(64),"admin-test","admin-test"),id="user-admin",sid=randomUUID();
    const state={status:"ACTIVE" as AccessAccountStatus,roles:["PLATFORM_ADMIN"] as UserRole[],revokedAt:null,sessionActive:true,clientPlatform:"WEB" as const};
    tokens.setSnapshotValidator(async()=>state);
    const issue=()=>tokens.createAccessToken(id,["PLATFORM_ADMIN"],sid,Date.now(),"WEB");
    return {tokens,state,issue};
  };
  it("accepts a current platform administrator",async()=>{
    const {tokens,issue}=make();expect((await tokens.verifyAccessToken((await issue()).token)).roles).toContain("PLATFORM_ADMIN");
  });
  it("rejects revoked administrator privileges immediately before token expiry",async()=>{
    const {tokens,state,issue}=make();const signed=await issue();state.roles=[];
    await expect(tokens.verifyAccessToken(signed.token)).rejects.toMatchObject({code:"ADMIN_ACCESS_REVOKED",statusCode:403});
  });
  it("does not impose admin-role checks on regular users",async()=>{
    const tokens=new TokenService("a".repeat(64),"admin-test","admin-test");
    tokens.setAdminRoleValidator(async()=>[]);
    const signed=await tokens.createAccessToken("normal-user",[]);
    expect((await tokens.verifyAccessToken(signed.token)).roles).toEqual([]);
  });
  it("suspension overrides an otherwise eligible administrator",async()=>{
    const {tokens,state,issue}=make();const signed=await issue();state.status="SUSPENDED";
    await expect(tokens.verifyAccessToken(signed.token)).rejects.toMatchObject({code:"ACCOUNT_SUSPENDED",statusCode:403});
  });
});

describe("Phase 3 access revocation watermark",()=>{
  it("rejects already-issued access tokens but permits nonrevoked accounts",async()=>{
    const tokens=new TokenService("test-secret-that-is-longer-than-thirty-two-characters","test","test-mobile");
    const issued=await tokens.createAccessToken("user-one",[]);
    tokens.setSessionRevocationValidator(async()=>new Date(Date.now()+1000));
    await expect(tokens.verifyAccessToken(issued.token)).rejects.toMatchObject({
      code:"SESSION_REVOKED",
    });
    tokens.setSessionRevocationValidator(async()=>null);
    await expect(tokens.verifyAccessToken(issued.token)).resolves.toMatchObject({
      userId:"user-one",
    });
  });
});
