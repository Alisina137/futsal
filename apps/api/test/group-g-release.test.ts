import request from "supertest";
import {describe,it,expect,vi} from "vitest";
import {randomUUID} from "node:crypto";
import type {UserRole} from "@leaguekick/contracts";
import {createApp,type AppDependencies} from "../src/app.js";
import {AuthService} from "../src/modules/auth/auth.service.js";
import {TokenService,type AccessAccountStatus} from "../src/modules/auth/token.service.js";
import {FakeAuthRepository} from "./fake-auth-repository.js";

function setup(){
 const tokens=new TokenService("test-secret-that-is-longer-than-thirty-two-characters","test","test-mobile");
 const auth=new AuthService(new FakeAuthRepository(),tokens,{passwordResetSecret:"test-password-reset-secret-that-is-longer-than-thirty-two-characters"});
 const accounts=new Map<string,{roles:UserRole[];status:AccessAccountStatus;revoked:Date|null;sid:string;platform:"WEB"|"MOBILE"|null}>();
 tokens.setSnapshotValidator(async(id,sid)=>{const a=accounts.get(id);return {status:a?.status??null,roles:a?.roles??[],revokedAt:a?.revoked??null,sessionActive:Boolean(a&&a.sid===sid),clientPlatform:a?.platform??null};});
 const calls=vi.fn(async()=>({ok:true}));
 const service=new Proxy({}, {get:()=>calls});
 const deps={authService:auth,tokenService:tokens,commercialService:service,adminTrustService:service,teamSlots:service,manualTeamService:service,teamService:service,competitionService:service,bookingService:service,notificationService:service,refereeService:service} as unknown as AppDependencies;
 async function issue(roles:UserRole[]){
   const id=randomUUID(),sid=randomUUID(),platform=roles.includes("PLATFORM_ADMIN")?"WEB" as const:roles.includes("VENUE_STAFF")?"MOBILE" as const:null;accounts.set(id,{roles,status:"ACTIVE",revoked:null,sid,platform});
   return {id,header:"Bearer "+(await tokens.createAccessToken(id,roles,sid,Date.now(),platform??undefined)).token};
 }
 return {tokens,accounts,issue,deps,calls};
}
describe("Group G cross-role HTTP acceptance",()=>{
 it("protects admin reads and writes from every non-admin role, rejects stale grants and never escalates an existing token",async()=>{
   const {deps,issue,accounts,calls}=setup();
   // Only actual admin routers needed for this matrix.
   const app=createApp({authService:deps.authService,tokenService:deps.tokenService,commercialService:deps.commercialService!,adminTrustService:deps.adminTrustService!,teamSlots:deps.teamSlots!,manualTeamService:deps.manualTeamService!});
   const id=randomUUID();
   const paths=["/analytics","/users/page","/operations/venues/duplicates","/cases","/reports","/support/tickets","/subscriptions/directory?kind=VENUE","/billing/report","/billing/export","/settings","/audit/page","/diagnostics","/role-subscriptions","/team-slots","/manual-teams"];
   const roles:UserRole[][]=[[],["PLAYER"],["TEAM_MANAGER"],["REFEREE"],["VENUE_OWNER"],["VENUE_STAFF"],["COMPETITION_ADMIN"]];
   for(const role of roles){
     const session=await issue(role);
     for(const path of paths){const res=await request(app).get("/api/v1/admin"+path).set("Authorization",session.header);expect(res.status,path).toBe(403);expect(res.headers["cache-control"]).toBe("no-store");}
     for(const path of ["/billing/receipts/"+id+"/reconcile","/cases","/support-notes","/manual-teams/"+id+"/assign","/team-slots/"+id+"/activate"]){expect((await request(app).post("/api/v1/admin"+path).set("Authorization",session.header).send({})).status).toBe(403);}
   }
   expect((await request(app).get("/api/v1/admin/analytics")).status).toBe(401);
   const admin=await issue(["PLATFORM_ADMIN"]);
   const res=await request(app).get("/api/v1/admin/analytics?days=7").set("Authorization",admin.header);
   expect(res.status).toBe(200);expect(calls).toHaveBeenCalledTimes(1);expect(res.headers["cache-control"]).toBe("no-store");
   expect((await request(app).get("/api/v1/admin/analytics?days=500").set("Authorization",admin.header)).status).toBe(400);
   accounts.get(admin.id)!.roles=[];
   expect((await request(app).get("/api/v1/admin/analytics").set("Authorization",admin.header)).body.error.code).toBe("ADMIN_ACCESS_REVOKED");
   const normal=await issue([]);accounts.get(normal.id)!.roles=["PLATFORM_ADMIN"];
   expect((await request(app).get("/api/v1/admin/settings").set("Authorization",normal.header)).status).toBe(403);
   const suspended=await issue(["PLATFORM_ADMIN"]);accounts.get(suspended.id)!.status="SUSPENDED";
   expect((await request(app).get("/api/v1/admin/settings").set("Authorization",suspended.header)).body.error.code).toBe("ACCOUNT_SUSPENDED");
   const revoked=await issue(["PLATFORM_ADMIN"]);accounts.get(revoked.id)!.revoked=new Date(Date.now()+1000);
   expect((await request(app).get("/api/v1/admin/settings").set("Authorization",revoked.header)).body.error.code).toBe("SESSION_REVOKED");
   expect(calls).toHaveBeenCalledTimes(1);
 });
 it("fails closed if any required probe is absent or fails, exposes no private diagnostic details, and coalesces successful checks",async()=>{
   const {deps}=setup();const check=vi.fn(async()=>{});
   const ready={...deps,appVersion:"phase63-test",readinessCheck:check,groupGReadiness:check,platformOperationsReadiness:check,trustReadiness:check,subscriptionReadiness:check,ledgerReadiness:check,businessReadiness:check};
   const app=createApp(ready);
   const results=await Promise.all([request(app).get("/release/group-g"),request(app).get("/release/group-g")]);
   for(const res of results){expect(res.status).toBe(200);expect(res.body).toEqual({service:"futsal-api",status:"ready",version:"phase63-test",phase:63});expect(res.headers["cache-control"]).toBe("no-store");}
   expect(check).toHaveBeenCalledTimes(7);
   const failed=createApp({...ready,ledgerReadiness:async()=>{throw Error("private database diagnostic");}});
   const response=await request(failed).get("/release/group-g");expect(response.status).toBe(503);expect(response.body).toEqual({service:"futsal-api",status:"not_ready",version:"phase63-test",phase:63});
   expect((await request(createApp({authService:deps.authService,tokenService:deps.tokenService})).get("/release/group-g")).status).toBe(503);
 });
});

it("Phase 66 verifies once per admin request, never reuses authorization across requests",async()=>{
 const {deps,tokens,calls}=setup(),id=randomUUID(),sid=randomUUID();
 let active=true;
 const validate=vi.fn(async()=>({status:"ACTIVE" as const,revokedAt:null,sessionActive:active,roles:["PLATFORM_ADMIN"] as UserRole[],clientPlatform:"WEB" as const}));
 tokens.setSnapshotValidator(validate);
 const header="Bearer "+(await tokens.createAccessToken(id,["PLATFORM_ADMIN"],sid,Date.now(),"WEB")).token;
 const app=createApp({authService:deps.authService,tokenService:tokens,commercialService:deps.commercialService!});
 expect((await request(app).get("/api/v1/admin/analytics?days=7").set("Authorization",header)).status).toBe(200);
 expect(validate).toHaveBeenCalledTimes(1);expect(calls).toHaveBeenCalledTimes(1);
 active=false;
 expect((await request(app).get("/api/v1/admin/analytics?days=7").set("Authorization",header)).body.error.code).toBe("SESSION_REVOKED");
 expect(validate).toHaveBeenCalledTimes(2);expect(calls).toHaveBeenCalledTimes(1);
});


describe("Phase 66 live readiness",()=>{
 it("fails closed on unavailable optimized projection and retains the Phase 65 gate",async()=>{
  const {deps}=setup();const pass=async()=>{};
  const ready={...deps,appVersion:"phase66-test",readinessCheck:pass,groupGReadiness:pass,platformOperationsReadiness:pass,trustReadiness:pass,subscriptionReadiness:pass,ledgerReadiness:pass,businessReadiness:pass,phase65Readiness:pass,phase66Readiness:pass};
  const res=await request(createApp(ready)).get("/release/phase-66");expect(res.status).toBe(200);expect(res.body).toEqual({service:"futsal-api",status:"ready",version:"phase66-test",phase:66});
  const failed=await request(createApp({...ready,phase66Readiness:async()=>{throw Error("private details");}})).get("/release/phase-66");expect(failed.status).toBe(503);expect(JSON.stringify(failed.body)).not.toContain("private details");
  expect((await request(createApp({...ready,phase65Readiness:async()=>{throw Error("migration pending");}})).get("/release/phase-66")).status).toBe(503);
 });
});
