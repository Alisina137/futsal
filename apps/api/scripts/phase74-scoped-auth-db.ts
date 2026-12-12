import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {createDatabase} from "@leaguekick/database";
import type {UserRole} from "@leaguekick/contracts";
import type {ClientPlatform} from "@leaguekick/contracts/platform-access";
import {DrizzleAuthRepository} from "../src/modules/auth/auth.repository.js";
import {AuthService} from "../src/modules/auth/auth.service.js";
import {TokenService} from "../src/modules/auth/token.service.js";

export async function verifyScopedAuthOnDisposableDatabase(db:ReturnType<typeof createDatabase>["db"],pool:ReturnType<typeof createDatabase>["pool"],url:string){
 const parsed=new URL(url);
 if(process.env.CI!=="true"||parsed.pathname!=="/futsal_ci"||!["localhost","127.0.0.1"].includes(parsed.hostname))throw Error("Phase 74 tests require a disposable CI database.");
 const repository=new DrizzleAuthRepository(db),tokens=new TokenService("ci-only-scoped-session-test-secret","ci","ci");
 tokens.setSnapshotValidator((userId,sessionId)=>repository.accessSnapshot(userId,sessionId));
 const auth=new AuthService(repository,tokens);
 const password="CiScope74!9";
 const suffix=randomUUID().replace(/-/g,"").slice(0,5);
 const roles: (UserRole|undefined)[]=[undefined,"PLAYER","TEAM_MANAGER","REFEREE","VENUE_STAFF","COMPETITION_ADMIN","VENUE_OWNER","PLATFORM_ADMIN"];
 const fixtures=new Map<UserRole|undefined,{identifier:string,id:string}>();
 for(const [i,role] of roles.entries()){
  const username="p74"+suffix+i;
  const account=await auth.register({username,password,confirmPassword:password,preferredLanguage:"en",clientPlatform:"MOBILE"});
  const userId=account.user.id;
  fixtures.set(role,{identifier:username,id:userId});
  if(role){
   await pool.query("insert into user_roles(user_id,role) values($1,$2)",[userId,role]);
   if(role==="TEAM_MANAGER"||role==="VENUE_OWNER"||role==="COMPETITION_ADMIN")
    await pool.query("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,$2,'ACTIVE',$3,now()+interval '1 day')",[userId,role,role==="COMPETITION_ADMIN"?500:role==="VENUE_OWNER"?1000:300]);
  }
 }
 const allowedWeb=new Set<UserRole|undefined>(["VENUE_OWNER","COMPETITION_ADMIN","PLATFORM_ADMIN"]);
 for(const role of roles){
  const fixture=fixtures.get(role)!;
  for(const clientPlatform of ["MOBILE","WEB"] as const){
   const allowed=clientPlatform==="WEB"?allowedWeb.has(role):role!=="PLATFORM_ADMIN";
   const input={identifier:fixture.identifier,password,clientPlatform};
   if(!allowed){await assert.rejects(auth.login(input),{code:"PLATFORM_ROLE_DENIED"});continue;}
   const session=await auth.login(input,"spoofed-user-agent");
   assert.equal(session.clientPlatform,clientPlatform);
   assert.deepEqual(session.user.roles,role?[role]:[]);
   const claims=await tokens.verifyAccessToken(session.accessToken);
   assert.equal(claims.clientPlatform,clientPlatform);
   assert.deepEqual(claims.roles,session.user.roles);
   const row=(await pool.query("select client_platform from sessions where id=$1",[claims.sessionId])).rows[0];
   assert.equal(row.client_platform,clientPlatform);
   const other:ClientPlatform=clientPlatform==="MOBILE"?"WEB":"MOBILE";
   await assert.rejects(auth.refresh(session.refreshToken,other),{code:"SESSION_PLATFORM_MISMATCH"});
   await assert.rejects(auth.refresh(session.refreshToken),{code:"SESSION_PLATFORM_MISMATCH"});
   const refreshed=await auth.refresh(session.refreshToken,clientPlatform);
   assert.equal(refreshed.clientPlatform,clientPlatform);
   await assert.rejects(auth.refresh(session.refreshToken,clientPlatform),{code:"INVALID_REFRESH_TOKEN"});
   await auth.logout(refreshed.refreshToken,refreshed.accessToken);
   await assert.rejects(tokens.verifyAccessToken(refreshed.accessToken),{code:"SESSION_REVOKED"});
  }
 }
 const platformAdmin=fixtures.get("PLATFORM_ADMIN")!;
 await assert.rejects(auth.login({identifier:platformAdmin.identifier,password}),{code:"PLATFORM_ROLE_DENIED"});
 const owner=fixtures.get("VENUE_OWNER")!;
 const preGrantLegacy=await auth.login({identifier:owner.identifier,password});
 await pool.query("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[owner.id]);
 await assert.rejects(auth.refresh(preGrantLegacy.refreshToken),{code:"PLATFORM_ROLE_DENIED"});
 await assert.rejects(tokens.verifyAccessToken(preGrantLegacy.accessToken),{code:"PLATFORM_ROLE_DENIED"});
 await assert.rejects(auth.login({identifier:owner.identifier,password}),{code:"PLATFORM_ROLE_DENIED"});
 const mobile=await auth.login({identifier:owner.identifier,password,clientPlatform:"MOBILE"});
 const web=await auth.login({identifier:owner.identifier,password,clientPlatform:"WEB"});
 assert.deepEqual(mobile.user.roles,["VENUE_OWNER"]);
 assert.deepEqual(web.user.roles,["PLATFORM_ADMIN","VENUE_OWNER"]);
 assert.deepEqual((await auth.me(owner.id,"MOBILE")).roles,["VENUE_OWNER"]);
 assert.deepEqual((await auth.updateProfile(owner.id,{displayName:"CI scoped owner"},"MOBILE")).roles,["VENUE_OWNER"]);
 // A signed JWT with the wrong stored scope and a legacy-scope token for a scoped row must fail.
 const claims=await tokens.verifyAccessToken(web.accessToken);
 const wrong=await tokens.createAccessToken(owner.id,["VENUE_OWNER"],claims.sessionId,Date.now(),"MOBILE");
 await assert.rejects(tokens.verifyAccessToken(wrong.token),{code:"SESSION_PLATFORM_MISMATCH"});
 const missing=await tokens.createAccessToken(owner.id,["VENUE_OWNER"],claims.sessionId);
 await assert.rejects(tokens.verifyAccessToken(missing.token),{code:"SESSION_PLATFORM_MISMATCH"});
 // Revoke only admin; no stale web admin token may retain access. Mobile owner remains eligible.
 await pool.query("delete from user_roles where user_id=$1 and role='PLATFORM_ADMIN'",[owner.id]);
 await assert.rejects(tokens.verifyAccessToken(web.accessToken),{code:"ADMIN_ACCESS_REVOKED"});
 assert.deepEqual((await tokens.verifyAccessToken(mobile.accessToken)).roles,["VENUE_OWNER"]);

 // Mixed owner/competition roles: revocation must not discard legitimate owner privileges.
 await pool.query("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,'COMPETITION_ADMIN','ACTIVE',500,now()+interval '1 day')",[owner.id]);
 await pool.query("insert into user_roles(user_id,role) values($1,'COMPETITION_ADMIN')",[owner.id]);
 const mixedMobile=await auth.login({identifier:owner.identifier,password,clientPlatform:"MOBILE"});
 const mixedWeb=await auth.login({identifier:owner.identifier,password,clientPlatform:"WEB"});
 assert.deepEqual(mixedMobile.user.roles,["VENUE_OWNER","COMPETITION_ADMIN"]);
 assert.deepEqual(mixedWeb.user.roles,["VENUE_OWNER","COMPETITION_ADMIN"]);
 await pool.query("delete from user_roles where user_id=$1 and role='COMPETITION_ADMIN'",[owner.id]);
 for(const s of [mixedMobile,mixedWeb]){
  assert.deepEqual((await tokens.verifyAccessToken(s.accessToken)).roles,["VENUE_OWNER"]);
  const next=await auth.refresh(s.refreshToken,s.clientPlatform);
  assert.deepEqual(next.user.roles,["VENUE_OWNER"]);await auth.logout(next.refreshToken,next.accessToken);
 }
 const referee=fixtures.get("REFEREE")!;
 await pool.query("insert into user_roles(user_id,role) values($1,'COMPETITION_ADMIN')",[referee.id]);
 await assert.rejects(auth.login({identifier:referee.identifier,password,clientPlatform:"WEB"}),{code:"PLATFORM_ROLE_DENIED"});
 const refMobile=await auth.login({identifier:referee.identifier,password,clientPlatform:"MOBILE"});
 assert.deepEqual(refMobile.user.roles,["REFEREE"]);await auth.logout(refMobile.refreshToken,refMobile.accessToken);
 await pool.query("delete from user_roles where user_id=$1 and role='COMPETITION_ADMIN'",[referee.id]);
 console.log("Phase 80: persisted mixed-role downgrade and referee exclusivity passed.");
 // Legacy sessions remain legacy; no unauthenticated refresh can change their platform.
 const legacy=await auth.login({identifier:owner.identifier,password});
 assert.equal(legacy.clientPlatform,undefined);
 await assert.rejects(auth.refresh(legacy.refreshToken,"WEB"),{code:"SESSION_PLATFORM_MISMATCH"});
 assert.equal((await auth.refresh(legacy.refreshToken)).clientPlatform,undefined);
 const deniedUsername="w74"+suffix;
 await assert.rejects(auth.register({username:deniedUsername,password,confirmPassword:password,preferredLanguage:"en",clientPlatform:"WEB"}),{code:"PLATFORM_ROLE_DENIED"});
 assert.equal((await pool.query("select count(*)::int as count from users where username=$1",[deniedUsername])).rows[0].count,0);
 console.log("Phase 74 disposable PostgreSQL: eight role types, scoped persistence, refresh rotation, scope tamper rejection, live revocation, profile roles, and legacy compatibility.");
}
