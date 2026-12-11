import {describe,expect,it} from "vitest";
import request from "supertest";
import {randomUUID} from "node:crypto";
import {SignJWT} from "jose";
import type {AuthResponse,UserRole} from "@leaguekick/contracts";
import {TokenService,type AccessSnapshot} from "../src/modules/auth/token.service.js";
import {AuthService} from "../src/modules/auth/auth.service.js";
import {createApp} from "../src/app.js";
import {FakeAuthRepository} from "./fake-auth-repository.js";
import {isPlatformAdminWorkspaceAllowed} from "../../mobile/src/lib/web-platform-access.ts";
import {mobileProtectedDestination} from "../../mobile/src/lib/mobile-platform-access.ts";
import {enforceScopedRoute} from "../src/modules/auth/platform-session.js";
const secret="phase79-disposable-admin-web-only-secret",issuer="phase79",audience="phase79";
const id=randomUUID(),sid=randomUUID();
const admin:UserRole[]=["PLATFORM_ADMIN"];
const snapshot=():AccessSnapshot=>({status:"ACTIVE",revokedAt:null,sessionActive:true,roles:[...admin],clientPlatform:null});
const oldJwt=(roles:UserRole[],clientPlatform?:"WEB"|"MOBILE")=>new SignJWT({roles,sid,authTimeMs:Date.now(),...(clientPlatform?{clientPlatform}:{})}).setProtectedHeader({alg:"HS256"}).setIssuer(issuer).setAudience(audience).setSubject(id).setIssuedAt().setExpirationTime("15m").sign(new TextEncoder().encode(secret));
describe("Phase 79 explicit web-only platform administration",()=>{
 it("rejects pre-existing unscoped admin JWTs and pre-grant ordinary JWTs at the real HTTP boundary",async()=>{
  const tokens=new TokenService(secret,issuer,audience),state=snapshot();
  tokens.setSnapshotValidator(async()=>state);
  const app=createApp({authService:new AuthService(new FakeAuthRepository(),tokens),tokenService:tokens});
  for(const roles of [admin,[]] as UserRole[][]){
   const legacy=await oldJwt(roles);
   for(const path of ["/api/v1/admin/operations-health","/api/v1/users/me"]){
    const response=await request(app).get(path).set("Authorization","Bearer "+legacy).set("X-Client-Platform","WEB");
    expect(response.status).toBe(403);expect(response.body.error.code).toBe("PLATFORM_ROLE_DENIED");expect(response.headers["cache-control"]).toBe("no-store");
   }
  }
  await expect(tokens.createAccessToken(id,admin,sid)).rejects.toMatchObject({code:"PLATFORM_ROLE_DENIED"});
  state.roles=[];
  await expect(tokens.verifyAccessToken(await oldJwt([]))).resolves.toMatchObject({roles:[]});
 });
 it("requires the signed scope to match the persisted session and does not trust headers",async()=>{
  const tokens=new TokenService(secret,issuer,audience),state=snapshot();
  tokens.setSnapshotValidator(async()=>state);
  const app=createApp({authService:new AuthService(new FakeAuthRepository(),tokens),tokenService:tokens});
  const web=(await tokens.createAccessToken(id,admin,sid,Date.now(),"WEB")).token;
  const get=(token:string)=>request(app).get("/api/v1/admin/operations-health").set("Authorization","Bearer "+token);
  expect((await get(web)).body.error.code).toBe("SESSION_PLATFORM_MISMATCH");
  state.clientPlatform="WEB";
  expect((await get(web)).status).toBe(200);
  state.clientPlatform="MOBILE";state.roles=["PLATFORM_ADMIN","VENUE_OWNER"];
  const mobile=(await tokens.createAccessToken(id,state.roles,sid,Date.now(),"MOBILE")).token;
  expect((await tokens.verifyAccessToken(mobile)).roles).toEqual(["VENUE_OWNER"]);
  expect((await get(mobile).set("X-Client-Platform","WEB")).status).toBe(403);
  expect((await get(await oldJwt(admin,"MOBILE"))).status).toBe(403);
  state.clientPlatform="WEB";state.roles=["VENUE_OWNER"];
  expect((await get(web)).body.error.code).toBe("ADMIN_ACCESS_REVOKED");
  state.roles=[...admin];state.status="SUSPENDED";
  expect((await get(web)).body.error.code).toBe("ACCOUNT_SUSPENDED");
  state.status="ACTIVE";state.sessionActive=false;
  expect((await get(web)).body.error.code).toBe("SESSION_REVOKED");
 });
 it("does not mount admin workspace outside active scoped web admin session",()=>{
  const session=(roles:UserRole[],platform?:"WEB"|"MOBILE",status="ACTIVE")=>({clientPlatform:platform,user:{roles,status}} as Pick<AuthResponse,"user"|"clientPlatform">);
  expect(isPlatformAdminWorkspaceAllowed("web",session(admin,"WEB"))).toBe(true);
  for(const runtime of ["android","ios","native"])expect(isPlatformAdminWorkspaceAllowed(runtime,session(admin,"WEB"))).toBe(false);
  expect(isPlatformAdminWorkspaceAllowed("web",session(admin))).toBe(false);
  expect(isPlatformAdminWorkspaceAllowed("web",session(admin,"MOBILE"))).toBe(false);
  expect(isPlatformAdminWorkspaceAllowed("web",session(admin,"WEB","SUSPENDED"))).toBe(false);
  expect(isPlatformAdminWorkspaceAllowed("web",session(["VENUE_OWNER"],"WEB"))).toBe(false);
  expect(mobileProtectedDestination("/admin",["PLATFORM_ADMIN","VENUE_OWNER"])).toBe("/home");
  expect(()=>enforceScopedRoute({userId:id,roles:admin},"/api/v1/admin/operations-health")).toThrow();
 });
});
