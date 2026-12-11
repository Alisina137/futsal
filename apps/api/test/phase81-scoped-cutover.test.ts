import { describe, expect, it } from "vitest";
import { TokenService } from "../src/modules/auth/token.service.js";
import { AuthService } from "../src/modules/auth/auth.service.js";
import type { AuthRepository } from "../src/modules/auth/auth.types.js";
import { runtimeEnvSchema } from "../src/runtime-config.js";
const secret="phase81-test-secret-not-for-production-123456789";
const uid="00000000-0000-4000-8000-000000000001",sid="00000000-0000-4000-8000-000000000002";
const make=(strict=false)=>new TokenService(secret,"test","test",strict);
describe("Phase 81 coordinated scope cutover",()=>{
 it("defaults to compatibility and rejects invalid flag configuration",()=>{
   const base={DATABASE_URL:"test",ACCESS_TOKEN_SECRET:secret};
   expect(runtimeEnvSchema.parse(base).REQUIRE_SCOPED_SESSIONS).toBe(false);
   expect(runtimeEnvSchema.parse({...base,REQUIRE_SCOPED_SESSIONS:"true"}).REQUIRE_SCOPED_SESSIONS).toBe(true);
   expect(runtimeEnvSchema.safeParse({...base,REQUIRE_SCOPED_SESSIONS:"typo"}).success).toBe(false);
 });
 it("rejects existing unscoped access JWTs and new unscoped token issuance only in strict mode",async()=>{
   const compatible=make(),strict=make(true);
   const legacy=await compatible.createAccessToken(uid,[],sid);
   await expect(compatible.verifyAccessToken(legacy.token)).resolves.toMatchObject({userId:uid});
   await expect(strict.verifyAccessToken(legacy.token)).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
   await expect(strict.createAccessToken(uid,[],sid)).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
   // Revocation identity remains available to log out legacy sessions.
   await expect(strict.logoutIdentity(legacy.token)).resolves.toEqual({userId:uid,sessionId:sid});
 });
 it("accepts explicitly scoped sessions and preserves authoritative scope matching",async()=>{
   const strict=make(true);
   strict.setSnapshotValidator(async()=>({status:"ACTIVE",roles:["VENUE_OWNER"],sessionActive:true,revokedAt:null,clientPlatform:"WEB"}));
   const web=await strict.createAccessToken(uid,["VENUE_OWNER"],sid,Date.now(),"WEB");
   await expect(strict.verifyAccessToken(web.token)).resolves.toMatchObject({roles:["VENUE_OWNER"],clientPlatform:"WEB"});
   const mobile=await strict.createAccessToken(uid,["VENUE_OWNER"],sid,Date.now(),"MOBILE");
   await expect(strict.verifyAccessToken(mobile.token)).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
 });
 it("rejects unscoped login, signup and refresh before any repository operation",async()=>{
   const repo=new Proxy({} as AuthRepository,{get(){throw Error("unexpected repository operation");}});
   const auth=new AuthService(repo,make(true));
   await expect(auth.login({identifier:"test",password:"test"} as Parameters<AuthService["login"]>[0])).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
   await expect(auth.register({} as Parameters<AuthService["register"]>[0])).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
   await expect(auth.refresh("legacy")).rejects.toMatchObject({code:"SESSION_PLATFORM_MISMATCH"});
 });
});
