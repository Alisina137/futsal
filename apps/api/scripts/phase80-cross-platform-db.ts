/** Phase 80 cross-client journeys: only synthetic localhost CI accounts. */
import assert from "node:assert/strict";
import type {createDatabase} from "@leaguekick/database";
import type {AuthResponse} from "@leaguekick/contracts";
import {createHash} from "node:crypto";
type Pool=ReturnType<typeof createDatabase>["pool"];
type Actor={id:string;username:string};
type Fixture={actors:Record<string,Actor>;password:string;venue:string;area:string;team:string;bookingId:string;competitionId:string};
type Scope="MOBILE"|"WEB";
const api="http://127.0.0.1:4170";
export async function verifyCrossPlatformJourneys(pool:Pool,f:Fixture){
 const target=new URL(process.env.DATABASE_URL??"");
 if(process.env.CI!=="true"||process.env.NODE_ENV!=="test"||target.hostname!=="127.0.0.1"||target.pathname!=="/futsal_ci")throw Error("Phase 80 requires disposable loopback CI DB");
 const q=(s:string,p:unknown[]=[])=>pool.query(s,p);
 const actor=(role:string)=>{const a=f.actors[role];assert.ok(a);return a;};
 const send=(path:string,method:string,scope:Scope,token?:string,body?:unknown,extra:Record<string,string>={})=>fetch(api+path,{
  method,headers:{"content-type":"application/json","x-forwarded-for":"203.0.113."+String(scope==="WEB"?80:81),...(scope==="WEB"?{origin:"https://phase70.invalid"}:{}),...(token?{authorization:"Bearer "+token}:{}),...extra},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error"
 });
 async function expectStatus(r:Response,status:number,context:string){
  const raw=await r.text();assert.equal(r.status,status,context+" "+(r.status===status?"":raw.slice(0,350)));
  return raw?JSON.parse(raw):null;
 }
 const sessions=new Map<string,AuthResponse>();
 async function login(role:string,scope:Scope){
  const data=await expectStatus(await send("/api/v1/auth/login","POST",scope,undefined,{identifier:actor(role).username,password:f.password,clientPlatform:scope}),200,role+" "+scope+" login") as AuthResponse;
  assert.equal(data.clientPlatform,scope);assert.equal(data.user.id,actor(role).id);
  const hash=createHash("sha256").update(data.refreshToken).digest("hex");
  const rows=(await q("select id,user_id,client_platform,revoked_at from sessions where refresh_token_hash=$1",[hash])).rows;
  assert.equal(rows.length,1);assert.equal(rows[0].user_id,actor(role).id);assert.equal(rows[0].client_platform,scope);assert.equal(rows[0].revoked_at,null);
  sessions.set(data.refreshToken,data);return data;
 }
 const read=(s:AuthResponse,path:string)=>send(path,"GET",s.clientPlatform!,s.accessToken);
 const write=(s:AuthResponse,path:string,method:string,body:unknown)=>send(path,method,s.clientPlatform!,s.accessToken,body);
 const me=async(s:AuthResponse)=>(await expectStatus(await read(s,"/api/v1/users/me"),200,"current account")).user;
 const logout=async(s:AuthResponse)=>{
  await expectStatus(await write(s,"/api/v1/auth/logout","POST",{refreshToken:s.refreshToken}),204,"logout");
  sessions.delete(s.refreshToken);
 };
 try{
  const normal=await login("normal","MOBILE"),player=await login("player","MOBILE"),manager=await login("manager","MOBILE"),referee=await login("referee","MOBILE"),staff=await login("staff","MOBILE");
  for(const [role,s] of [["normal",normal],["player",player],["manager",manager],["referee",referee],["staff",staff]] as const){
   assert.equal((await me(s)).id,actor(role).id);
   await expectStatus(await read(s,"/api/v1/admin/operations-health"),403,role+" cannot administer");
   await expectStatus(await read(s,"/api/v1/owner/settings"),403,role+" cannot own");
   await expectStatus(await read(s,"/api/v1/competition-admin/competitions"),403,role+" cannot delegate");
  }
  await expectStatus(await read(player,"/api/v1/player-dashboard"),200,"player dashboard");
  await expectStatus(await read(manager,"/api/v1/teams/"+f.team+"/manager/overview"),200,"manager dashboard");
  await expectStatus(await read(referee,"/api/v1/referee/overview"),200,"referee dashboard");
  await expectStatus(await read(normal,"/api/v1/bookings/me"),200,"normal bookings");
  await expectStatus(await read(staff,"/api/v1/users/me"),200,"staff account; no invented assignment permissions");
  const wm=await login("owner","MOBILE"),ww=await login("owner","WEB"),foreign=await login("owner2","MOBILE");
  assert.deepEqual(wm.user.roles,["VENUE_OWNER"]);assert.deepEqual(ww.user.roles,["VENUE_OWNER"]);
  const before=await me(ww);const newBio="Disposable phase 80 mobile-to-web synchronization";
  await expectStatus(await write(wm,"/api/v1/users/me","PATCH",{bio:newBio}),200,"mobile profile write");
  assert.equal((await me(ww)).bio,newBio,"web reads mobile write");
  await expectStatus(await write(ww,"/api/v1/users/me","PATCH",{bio:before.bio??""}),200,"web profile write");
  assert.equal((await me(wm)).bio,before.bio,"mobile reads web write");
  const ownList=async(s:AuthResponse)=>(await expectStatus(await read(s,"/api/v1/owner/bookings?scope=ALL"),200,"owner bookings")).bookings as Array<{id:string;status:string}>;
  for(const s of [wm,ww])assert.ok((await ownList(s)).some(b=>b.id===f.bookingId));
  assert.ok(!(await ownList(foreign)).some(b=>b.id===f.bookingId));
  await expectStatus(await write(foreign,"/api/v1/owner/bookings/"+f.bookingId+"/cancel","POST",{}),403,"foreign mobile owner cannot cancel");
  const day=new Date(Date.now()+5*86400000).toISOString().slice(0,10);
  const {slots}=await expectStatus(await send("/api/v1/venues/"+f.venue+"/availability?date="+day,"GET","MOBILE"),200,"availability") as {slots:Array<{areaId:string;startsAt:string;endsAt:string;priceAfn:number;status:string}>};
  const slot=slots.find(s=>s.areaId===f.area&&s.status==="AVAILABLE")??slots.find(s=>s.areaId===f.area);assert.ok(slot);
  const created=await expectStatus(await write(normal,"/api/v1/bookings","POST",{areaId:f.area,startsAt:slot.startsAt,expectedEndsAt:slot.endsAt,expectedPriceAfn:slot.priceAfn,idempotencyKey:"phase80-cross-client-booking"}),201,"mobile booking");
  const bookingId=created.booking.id;
  assert.ok((await ownList(ww)).some(b=>b.id===bookingId&&b.status==="CONFIRMED"));
  await expectStatus(await write(ww,"/api/v1/owner/bookings/"+bookingId+"/cancel","POST",{reason:"Disposable CI cross-platform test"}),200,"web owner cancellation");
  assert.ok((await ownList(wm)).some(b=>b.id===bookingId&&b.status==="CANCELLED"));
  const userBookings=await expectStatus(await read(normal,"/api/v1/bookings/me"),200,"mobile sees cancellation");
  assert.ok(userBookings.bookings.some((b:{id:string;status:string})=>b.id===bookingId&&b.status==="CANCELLED"));
  const row=(await q("select status,cancelled_by_user_id from bookings where id=$1",[bookingId])).rows[0];
  assert.equal(row.status,"CANCELLED");assert.equal(row.cancelled_by_user_id,actor("owner").id);
  // No platform elevation through browser transport or arbitrary headers.
  await expectStatus(await send("/api/v1/users/me","GET","WEB",wm.accessToken),403,"browser using MOBILE token");
  await expectStatus(await send("/api/v1/admin/operations-health","GET","MOBILE",wm.accessToken,undefined,{"x-client-platform":"WEB","user-agent":"Mozilla/5.0"}),403,"spoofed browser headers");
  await expectStatus(await read(ww,"/api/v1/bookings/me"),403,"web session cannot use mobile-only API");
  await expectStatus(await send("/api/v1/auth/refresh","POST","MOBILE",undefined,{refreshToken:ww.refreshToken,clientPlatform:"MOBILE"}),401,"web refresh cannot become mobile");
  await expectStatus(await send("/api/v1/auth/refresh","POST","WEB",undefined,{refreshToken:wm.refreshToken,clientPlatform:"WEB"}),401,"mobile refresh cannot become web");
  const refresh=()=>send("/api/v1/auth/refresh","POST","MOBILE",undefined,{refreshToken:wm.refreshToken,clientPlatform:"MOBILE"});
  const race=await Promise.all([refresh(),refresh()]);assert.deepEqual(race.map(r=>r.status).sort(),[200,401]);
  const next=await race.find(r=>r.status===200)!.json() as AuthResponse;
  assert.equal(next.clientPlatform,"MOBILE");assert.notEqual(next.refreshToken,wm.refreshToken);
  sessions.delete(wm.refreshToken);sessions.set(next.refreshToken,next);
  await expectStatus(await refresh(),401,"old refresh replay");
  await logout(next);
  await expectStatus(await read(next,"/api/v1/users/me"),401,"mobile session revoked");
  assert.equal((await me(ww)).id,actor("owner").id,"web session independently active");
  const foreignWeb=await login("owner2","WEB");
  const original=(await q("select active_until from role_subscriptions where user_id=$1 and role='VENUE_OWNER'",[actor("owner2").id])).rows[0].active_until;
  try{
   await q("update role_subscriptions set active_until=now()-interval '1 day' where user_id=$1 and role='VENUE_OWNER'",[actor("owner2").id]);
   await expectStatus(await read(foreign,"/api/v1/owner/settings"),403,"expired mobile owner entitlement");
   await expectStatus(await read(foreignWeb,"/api/v1/owner/settings"),403,"expired web owner entitlement");
  }finally{await q("update role_subscriptions set active_until=$2 where user_id=$1 and role='VENUE_OWNER'",[actor("owner2").id,original]);}
  const admin=await login("admin","WEB");
  const adminOk=await read(admin,"/api/v1/admin/operations-health");assert.equal(adminOk.headers.get("cache-control"),"no-store");await expectStatus(adminOk,200,"scoped admin");
  try{
   await q("update users set status='SUSPENDED' where id=$1",[actor("admin").id]);
   const denied=await expectStatus(await read(admin,"/api/v1/admin/operations-health"),403,"suspended admin");
   assert.equal(denied.error.code,"ACCOUNT_SUSPENDED");
   await expectStatus(await send("/api/v1/auth/refresh","POST","WEB",undefined,{refreshToken:admin.refreshToken,clientPlatform:"WEB"}),403,"suspended refresh");
  }finally{await q("update users set status='ACTIVE' where id=$1",[actor("admin").id]);}
  await expectStatus(await read(ww,"/api/v1/competition-admin/competitions/"+f.competitionId),403,"owner does not inherit delegated role");
  console.log("Phase 80: persisted role journeys, owner cross-client profile and booking writes, two-tenant isolation, transport spoofing, refresh race, independent logout, entitlement expiry and suspension passed.");
 }finally{
  for(const s of sessions.values())await logout(s);
 }
}
