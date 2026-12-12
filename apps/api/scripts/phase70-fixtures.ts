/** Phase 70 fixtures: live disposable API, localhost PostgreSQL only. */
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {registerRequestSchema} from "@leaguekick/contracts";
import {createDatabase} from "@leaguekick/database";
import {verifyCrossPlatformJourneys} from "./phase80-cross-platform-db.js";
const url=new URL(process.env.DATABASE_URL??"");
if(process.env.CI!=="true"||url.hostname!=="127.0.0.1"||url.pathname!=="/futsal_ci"||process.env.NODE_ENV!=="test")throw Error("Phase 70 requires disposable CI DB");
const {pool}=createDatabase(url.href);
const api="http://127.0.0.1:4170";
const password="Disposable-QA70-password!";
const roles=["normal","owner","manager","player","referee","admin","staff","competition","deletion","owner2","delegate"] as const;
const actors={} as Record<typeof roles[number],{id:string;username:string;role:string|null}>;
const q=async(sql:string,params:unknown[]=[])=>pool.query(sql,params);
const fixtureIp=(role:typeof roles[number])=>({"x-forwarded-for":"192.0.2."+String(10+roles.indexOf(role))});
const one=async(sql:string,params:unknown[]=[]) => (await q(sql,params)).rows[0];
const grants={normal:null,owner:"VENUE_OWNER",manager:"TEAM_MANAGER",player:"PLAYER",referee:"REFEREE",admin:"PLATFORM_ADMIN",staff:"VENUE_STAFF",competition:"COMPETITION_ADMIN",deletion:null,owner2:"VENUE_OWNER",delegate:null} as const;
try{
 for(const role of roles){
   const username="qa70_"+role.slice(0,7);
   const registration=registerRequestSchema.parse({username,password,confirmPassword:password,preferredLanguage:"en"});
   const res=await fetch(api+"/api/v1/auth/register",{method:"POST",headers:{"content-type":"application/json",...fixtureIp(role)},body:JSON.stringify(registration)});
   if(res.status!==201){const error=await res.json().catch(()=>null);throw Error("Synthetic registration failed: "+role+" HTTP "+res.status+" "+(error?.error?.code??"unknown"));}
   const body=await res.json() as {user:{id:string}};
   actors[role]={id:body.user.id,username,role:grants[role]};
   await q("update users set display_name=$2,email_normalized=$3,email_verified_at=now() where id=$1",[body.user.id,"QA70 "+role,username+"@futsal.test"]);
 }
 for(const role of ["owner","manager","admin","staff","competition","owner2"] as const)await q("insert into user_roles(user_id,role) values($1,$2)",[actors[role].id,grants[role]]);
 for(const role of ["owner","manager","owner2","competition"] as const)await q("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,$2,'ACTIVE',$3,now()+interval '365 days')",[actors[role].id,grants[role],role==="manager"?300:role==="competition"?500:1000]);
 const venue=(await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,'QA70 Arena','0000000000','Kabul','Kabul','Synthetic CI only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now()) returning id",[actors.owner.id])).id;
 const area=(await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn,active) values($1,'QA70 Court',60,1000,true) returning id",[venue])).id;
 await q("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '365 days')",[venue]);
 await q("insert into venue_opening_hours(venue_id,day_of_week,is_closed,opens_at,closes_at) select $1,d,false,'08:00','22:00' from generate_series(0,6) d",[venue]);
 const secondVenue=(await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,'QA77 Other Arena','0000000000','Kabul','Kabul','Synthetic CI only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now()) returning id",[actors.owner2.id])).id;
 await q("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '365 days')",[secondVenue]);
 await q("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn,active) values($1,'QA77 Other Court',60,1000,true)",[secondVenue]);
 await q("insert into venue_opening_hours(venue_id,day_of_week,is_closed,opens_at,closes_at) select $1,d,false,'08:00','22:00' from generate_series(0,6) d",[secondVenue]);
 const team=(await one("insert into teams(name,city,manager_user_id,status,privacy) values('QA70 Team','Kabul',$1,'ACTIVE','PUBLIC') returning id",[actors.manager.id])).id;
 await q("insert into team_manager_profiles(team_id,province,allow_join_requests) values($1,'Kabul',true)",[team]);
 await q("insert into team_memberships(team_id,user_id,role) values($1,$2,'MANAGER'),($1,$3,'PLAYER')",[team,actors.manager.id,actors.player.id]);
 await q("insert into player_profiles(user_id,public_display_name,visibility) values($1,'QA70 Player','PUBLIC')",[actors.player.id]);
 await q("insert into venue_referees(venue_id,user_id,assigned_by_user_id) values($1,$2,$3)",[venue,actors.referee.id,actors.owner.id]);
 for(const role of roles){
   const res=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp(role)},body:JSON.stringify({identifier:actors[role].username,password,clientPlatform:role==="admin"?"WEB":"MOBILE"})});
   const scoped=role==="admin"?"WEB":"MOBILE";
   assert.equal(res.status,200,"login "+role);
   const data=await res.json() as {user:{roles:string[];id:string};accessToken:string;refreshToken:string;clientPlatform:string};
   assert.equal(data.clientPlatform,scoped);
   assert.equal(data.user.id,actors[role].id);
   assert.deepEqual(data.user.roles,grants[role]?[grants[role]]:[]);
   const headers={authorization:"Bearer "+data.accessToken};
   const admin=await fetch(api+"/api/v1/admin/operations-health",{headers});
   assert.equal(admin.status,role==="admin"?200:403,"admin boundary "+role);
   const owner=await fetch(api+"/api/v1/owner/settings",{headers});
   assert.equal(owner.status,["owner","owner2"].includes(role)?200:403,"owner boundary "+role+" "+await owner.text());
   await fetch(api+"/api/v1/auth/logout",{method:"POST",headers:{...headers,"content-type":"application/json",...fixtureIp(role)},body:JSON.stringify({refreshToken:data.refreshToken})});
   assert.equal((await fetch(api+"/api/v1/users/me",{headers})).status,401,"revoked session "+role);
   const web=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",origin:"https://phase70.invalid",...fixtureIp(role)},body:JSON.stringify({identifier:actors[role].username,password,clientPlatform:"WEB"})});
   const allowed=["owner","owner2","competition","admin"].includes(role);
   assert.equal(web.status,allowed?200:403,"WEB policy "+role);
   if(allowed){const w=await web.json() as {accessToken:string;refreshToken:string;clientPlatform:string};assert.equal(w.clientPlatform,"WEB");
     assert.equal((await fetch(api+"/api/v1/bookings/me",{headers:{authorization:"Bearer "+w.accessToken}})).status,403);
     await fetch(api+"/api/v1/auth/logout",{method:"POST",headers:{"content-type":"application/json",...fixtureIp(role)},body:JSON.stringify({refreshToken:w.refreshToken})});
   }
 }
 // Phase 79: a valid password without platform scope cannot create an admin session.
 for(const scope of [undefined,"MOBILE"] as const){
  const denied=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp("admin")},body:JSON.stringify({identifier:actors.admin.username,password,clientPlatform:scope})});
  assert.equal(denied.status,403,"admin unscoped/mobile login must fail");
 }
 console.log("Phase 79: unscoped and mobile admin sign-ins rejected.");
 const login=async(role:"normal"|"player")=>{
   const r=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp(role)},body:JSON.stringify({identifier:actors[role].username,password,clientPlatform:"MOBILE"})});
   assert.equal(r.status,200);return (await r.json() as {accessToken:string}).accessToken;
 };
 const [normalToken,playerToken]=await Promise.all([login("normal"),login("player")]);
 const day=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
 const availability=await fetch(api+"/api/v1/venues/"+venue+"/availability?date="+day);
 assert.equal(availability.status,200);
 const {slots}=await availability.json() as {slots:Array<{areaId:string;startsAt:string;endsAt:string;priceAfn:number;status:string}>};
 const slot=slots.find(x=>x.areaId===area);assert.ok(slot);
 const book=(token:string,key:string)=>fetch(api+"/api/v1/bookings",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({areaId:area,startsAt:slot.startsAt,expectedEndsAt:slot.endsAt,expectedPriceAfn:slot.priceAfn,idempotencyKey:key})});
 const race=await Promise.all([book(normalToken,"qa70-normal-reservation"),book(normalToken,"qa70-normal-reservation")]);
 assert.ok(race.every(r=>r.status===201),"same-key replay");const results=await Promise.all(race.map(r=>r.json())) as Array<{booking:{id:string}}>;
 assert.equal(results[0]!.booking.id,results[1]!.booking.id);
 const conflict=await book(playerToken,"qa70-player-conflict");assert.equal(conflict.status,409);
 const mine=async(token:string)=>fetch(api+"/api/v1/bookings/me",{headers:{authorization:"Bearer "+token}}).then(r=>r.json()) as Promise<{bookings:Array<{id:string;playerUserId:string}>}>;
 assert.ok((await mine(normalToken)).bookings.some(b=>b.id===results[0]!.booking.id));
 assert.ok(!(await mine(playerToken)).bookings.some(b=>b.id===results[0]!.booking.id));
 const rejected=await fetch(api+"/api/v1/bookings/"+results[0]!.booking.id+"/cancel",{method:"POST",headers:{authorization:"Bearer "+playerToken,"content-type":"application/json"},body:"{}"});
 assert.ok([403,404].includes(rejected.status),"cross-account cancel rejected");
 console.log("Phase 70: real API duplicate booking replay, conflict and cross-account isolation passed.");
 const webOwner=async(role:"owner"|"owner2")=>{
  const r=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",origin:"https://phase70.invalid",...fixtureIp(role)},body:JSON.stringify({identifier:actors[role].username,password,clientPlatform:"WEB"})});
  assert.equal(r.status,200);return (await r.json() as {accessToken:string;refreshToken:string});
 };
 const own=await webOwner("owner"),other=await webOwner("owner2");
 const ownerHeaders=(token:string)=>({authorization:"Bearer "+token,origin:"https://phase70.invalid"});
 const bookingId=results[0]!.booking.id;
 for(const [actor,expected] of [[own,true],[other,false]] as const){
   const response=await fetch(api+"/api/v1/owner/bookings?scope=ALL",{headers:ownerHeaders(actor.accessToken)});
   assert.equal(response.status,200);const data=await response.json() as {bookings:Array<{id:string}>};
   assert.equal(data.bookings.some(b=>b.id===bookingId),expected,"owner tenant isolation");
   const attendance=await fetch(api+"/api/v1/owner/bookings/"+bookingId+"/attendance",{headers:ownerHeaders(actor.accessToken)});
   assert.equal(attendance.status,expected?200:403);
 }
 const wrong=await fetch(api+"/api/v1/owner/bookings/"+bookingId+"/cancel",{method:"POST",headers:{...ownerHeaders(other.accessToken),"content-type":"application/json"},body:"{}"});
 assert.equal(wrong.status,403,"cross-venue write denied");
 // Phase 78: same-venue and cross-venue resource boundaries.
 const comp=(await one("insert into competitions(venue_id,created_by_user_id,name,format,status,published,max_teams,registration_closes_at) values($1,$2,'QA78 Assigned Cup','LEAGUE','REGISTRATION_OPEN',true,8,now()+interval '10 days') returning id",[venue,actors.owner.id])).id;
 const sameVenueComp=(await one("insert into competitions(venue_id,created_by_user_id,name,format,max_teams) values($1,$2,'QA78 Unassigned Cup','LEAGUE',8) returning id",[venue,actors.owner.id])).id;
 const foreignComp=(await one("insert into competitions(venue_id,created_by_user_id,name,format,max_teams) values($1,$2,'QA78 Foreign Cup','LEAGUE',8) returning id",[secondVenue,actors.owner2.id])).id;
 const team2=(await one("insert into teams(name,city,manager_user_id,status,privacy) values('QA78 Other Team','Kabul',$1,'ACTIVE','PUBLIC') returning id",[actors.staff.id])).id;
 await q("insert into competition_teams(competition_id,team_id,status) values($1,$2,'APPLIED'),($1,$3,'APPLIED')",[comp,team,team2]);
 const call=(token:string,path:string,method="GET",body?:unknown,origin=true)=>fetch(api+path,{method,headers:{authorization:"Bearer "+token,"content-type":"application/json",...(origin?{origin:"https://phase70.invalid"}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const ownerPath=(id:string)=>"/api/v1/owner/competitions/"+id+"/admins";
 const assignedPath=(id:string)=>"/api/v1/competition-admin/competitions/"+id;
 const assertStatus=async(r:Response,status:number,context:string)=>{const raw=await r.text();assert.equal(r.status,status,context+" "+raw.slice(0,500));return JSON.parse(raw);};
 // Phase 85: isolated staff creation and lifecycle. Never print temporary credentials in assertion messages.
 const staffPath="/api/v1/owner/staff";
 const staffResult=async(r:Response,status:number,label:string)=>{assert.equal(r.status,status,label);return r.json();};
 await staffResult(await call(normalToken,staffPath,"GET",undefined,false),403,"normal user cannot list staff");
 await staffResult(await call(own.accessToken,staffPath,"POST",{displayName:"Synthetic staff",permissions:["PLATFORM_ADMIN"]}),400,"unknown permission rejected");
 const issued=await staffResult(await call(own.accessToken,staffPath,"POST",{displayName:"QA85 Staff",permissions:["VIEW_RESERVATIONS"],preferredLanguage:"en"}),201,"create staff");
 const sid=issued.staff.userId as string;
 assert.equal(issued.staff.status,"PENDING");assert.equal(issued.staff.mustChangeCredentials,true);
 assert.ok(issued.credentials.password.length>=24);
 const stored=await one("select password_hash,status from users where id=$1",[sid]);
 assert.equal(stored.status,"SUSPENDED");assert.ok(stored.password_hash.startsWith("$argon2"));assert.ok(stored.password_hash!==issued.credentials.password);
 const list=await staffResult(await call(own.accessToken,staffPath),200,"staff list");
 assert.equal(list.venueId,venue);assert.equal(list.staff.length,1);assert.equal(JSON.stringify(list).includes(issued.credentials.password),false);
 const foreignList=await staffResult(await call(other.accessToken,staffPath),200,"other venue staff list");
 assert.equal(foreignList.staff.length,0);
 const edit={displayName:"QA85 Staff Edited",permissions:["VIEW_RESERVATIONS","CHECK_IN_CUSTOMERS"],expectedUpdatedAt:issued.staff.updatedAt};
 await staffResult(await call(other.accessToken,staffPath+"/"+sid,"PATCH",edit),403,"cross-venue edit denied");
 await staffResult(await call(other.accessToken,staffPath+"/"+sid+"/reset","POST",{expectedUpdatedAt:issued.staff.updatedAt}),403,"cross-venue reset denied");
 const edited=await staffResult(await call(own.accessToken,staffPath+"/"+sid,"PATCH",edit),200,"edit staff");
 assert.deepEqual(edited.staff.permissions,edit.permissions);
 await staffResult(await call(own.accessToken,staffPath+"/"+sid,"PATCH",edit),409,"stale revision denied");
 const loginStaff=async(creds:{username:string,password:string},platform:"MOBILE"|"WEB")=>fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json","x-forwarded-for":"192.0.2.83",...(platform==="WEB"?{origin:"https://phase70.invalid"}:{})},body:JSON.stringify({identifier:creds.username,password:creds.password,clientPlatform:platform})});
 for(const platform of ["MOBILE","WEB"] as const)await staffResult(await loginStaff(issued.credentials,platform),403,"pending staff blocked");
 await q("update users set status='ACTIVE' where id=$1",[sid]);
 await staffResult(await loginStaff(issued.credentials,"MOBILE"),403,"pending membership guard survives account restore");
 const suspended=await staffResult(await call(own.accessToken,staffPath+"/"+sid+"/suspend","POST",{expectedUpdatedAt:edited.staff.updatedAt}),200,"suspend staff");
 assert.equal(suspended.staff.status,"SUSPENDED");assert.equal(suspended.staff.credentialExpiresAt,null);
 const reset=await staffResult(await call(own.accessToken,staffPath+"/"+sid+"/reset","POST",{expectedUpdatedAt:suspended.staff.updatedAt}),200,"reset staff");
 assert.equal(reset.staff.status,"PENDING");assert.ok(reset.credentials.username!==issued.credentials.username);assert.ok(reset.credentials.password!==issued.credentials.password);
 await staffResult(await loginStaff(issued.credentials,"MOBILE"),401,"old credentials invalidated");
 await staffResult(await loginStaff(reset.credentials,"MOBILE"),403,"new pending credentials require setup");
 const logs=await q("select action,metadata from audit_logs where target_type='VENUE_STAFF' and target_id=$1",[sid]);
 assert.equal(logs.rows.length,4);assert.equal(JSON.stringify(logs.rows).includes(reset.credentials.password),false);
 console.log("Phase 85: owner-scoped create, credential hashing, no secret in directory/audit, permission allowlist, stale revisions, cross-venue isolation, suspension, reset and pending sign-in gate passed.");
 // Phase 86: mandatory exchange, no tokens before completion, replay and live permission checks.
 const firstPath="/api/v1/auth/staff-first-login",workspace="/api/v1/staff";
 const temp=reset.credentials;
 const staffPending=await staffResult(await loginStaff(temp,"MOBILE"),403,"staff exchange required");
 assert.equal(staffPending.error.code,"STAFF_FIRST_LOGIN_REQUIRED");
 assert.equal((await one("select count(*)::int n from sessions where user_id=$1",[sid])).n,0);
 const permanent={username:"qa86staff",password:"CiStaff86!New9"};
 const exchange={clientPlatform:"MOBILE",temporaryUsername:temp.username,temporaryPassword:temp.password,username:permanent.username,password:permanent.password,confirmPassword:permanent.password};
 const exchangeCall=(body:unknown,web=false)=>fetch(api+firstPath,{method:"POST",headers:{"content-type":"application/json","x-forwarded-for":"192.0.2.86",...(web?{origin:"https://phase70.invalid"}:{})},body:JSON.stringify(body)});
 assert.equal((await exchangeCall(exchange,true)).status,403,"browser exchange denied");
 assert.equal((await exchangeCall({...exchange,username:temp.username})).status,400,"temporary username must change");
 assert.equal((await exchangeCall({...exchange,password:temp.password,confirmPassword:temp.password})).status,400,"temporary password must change");
 assert.equal((await exchangeCall({...exchange,username:actors.owner.username})).status,409,"duplicate username rejected");
 await q("update venue_staff_memberships set credential_expires_at=now()-interval '1 second' where user_id=$1",[sid]);
 assert.equal((await exchangeCall(exchange)).status,403,"expired credentials denied");
 await q("update venue_staff_memberships set credential_expires_at=now()+interval '1 day' where user_id=$1",[sid]);
 assert.equal((await exchangeCall(exchange)).status,204,"atomic credential exchange");
 assert.equal((await exchangeCall(exchange)).status,401,"replayed exchange denied");
 assert.equal((await loginStaff(temp,"MOBILE")).status,401,"old credentials cannot authenticate");
 assert.equal((await loginStaff(permanent,"WEB")).status,403,"staff cannot use web");
 const active=await staffResult(await loginStaff(permanent,"MOBILE"),200,"staff mobile login");
 assert.deepEqual(active.user.roles,["VENUE_STAFF"]);
 const access=await staffResult(await call(active.accessToken,workspace+"/access","GET",undefined,false),200,"staff workspace scope");
 assert.equal(access.venueId,venue);assert.deepEqual(access.permissions,edit.permissions);
 const reservations=await staffResult(await call(active.accessToken,workspace+"/reservations","GET",undefined,false),200,"view assigned venue reservations");
 assert.ok(reservations.reservations.some((r:{id:string})=>r.id===bookingId));
 assert.ok(reservations.reservations.every((r:{areaId:string})=>r.areaId===area));
 await staffResult(await call(active.accessToken,workspace+"/analytics","GET",undefined,false),403,"unassigned permission denied");
 await staffResult(await call(active.accessToken,workspace+"/promotions","GET",undefined,false),403,"unassigned promotion permission denied");
 await staffResult(await call(active.accessToken,staffPath,"GET",undefined,false),403,"staff cannot manage staff");
 await staffResult(await call(active.accessToken,"/api/v1/auth/role-subscriptions","GET",undefined,false),403,"staff cannot purchase roles");
 await staffResult(await call(active.accessToken,"/api/v1/users/me","PATCH",{displayName:"No"},false),403,"staff cannot alter profile through generic endpoint");
 const current=(await staffResult(await call(own.accessToken,staffPath),200,"owner list active staff")).staff.find((r:{userId:string})=>r.userId===sid);
 const changed=await staffResult(await call(own.accessToken,staffPath+"/"+sid,"PATCH",{displayName:current.displayName,permissions:["VIEW_ANALYTICS"],expectedUpdatedAt:current.updatedAt}),200,"change staff permissions");
 await staffResult(await call(active.accessToken,workspace+"/reservations","GET",undefined,false),403,"permission revoked on existing token");
 await staffResult(await call(active.accessToken,workspace+"/analytics","GET",undefined,false),200,"new permission applies immediately");
 const venueEntitlement=(await one("select status,active_until,trial_ends_at from venue_subscriptions where venue_id=$1",[venue]));
 try{
  await q("update venue_subscriptions set status='EXPIRED' where venue_id=$1",[venue]);
  await staffResult(await call(active.accessToken,workspace+"/access","GET",undefined,false),403,"expired venue blocks staff");
 }finally{await q("update venue_subscriptions set status=$2,active_until=$3,trial_ends_at=$4 where venue_id=$1",[venue,venueEntitlement.status,venueEntitlement.active_until,venueEntitlement.trial_ends_at]);}
 await staffResult(await call(own.accessToken,staffPath+"/"+sid+"/suspend","POST",{expectedUpdatedAt:changed.staff.updatedAt}),200,"suspend active staff");
 await staffResult(await call(active.accessToken,workspace+"/access","GET",undefined,false),403,"suspended staff token denied");
 assert.equal((await one("select count(*)::int n from sessions where user_id=$1 and revoked_at is null",[sid])).n,0);
 console.log("Phase 86: mobile-only exchange, both credentials replaced, unique username, expiry, no pre-exchange sessions, replay denial, scope, permissions, live revocation and suspension passed.");

 await assertStatus(await call(other.accessToken,ownerPath(comp),"POST",{username:actors.competition.username}),403,"foreign owner cannot assign");
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.referee.username}),400,"referee cannot be assigned");
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.admin.username}),400,"platform admin cannot be assigned");
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.competition.username}),200,"assign existing role");
 // Phase 83: an assignment must not create a free Competition Admin role.
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.delegate.username}),403,"unsubscribed verified account cannot be assigned");
 const payer=await assertStatus(await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp("delegate")},body:JSON.stringify({identifier:actors.delegate.username,password,clientPlatform:"MOBILE"})}),200,"payer login");
 const platformAdmin=await assertStatus(await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp("admin"),origin:"https://phase70.invalid"},body:JSON.stringify({identifier:actors.admin.username,password,clientPlatform:"WEB"})}),200,"billing admin login");
 const offers=await assertStatus(await call(payer.accessToken,"/api/v1/auth/role-subscriptions","GET",undefined,false),200,"competition subscription offers");
 assert.equal(offers.offers.find((o:{role:string})=>o.role==="COMPETITION_ADMIN").monthlyPriceAfn,500);
 const pricingPath="/api/v1/admin/role-subscription-prices";
 const pricePath=pricingPath+"/COMPETITION_ADMIN";
 const reqPath="/api/v1/auth/role-subscriptions/COMPETITION_ADMIN/request";
 await assertStatus(await call(payer.accessToken,pricePath,"PUT",{monthlyPriceAfn:550},false),403,"non-admin price update denied");
 const catalog=await assertStatus(await call(platformAdmin.accessToken,pricingPath),200,"admin price catalog");
 assert.equal(catalog.prices.COMPETITION_ADMIN,500);
 await assertStatus(await call(platformAdmin.accessToken,pricePath,"PUT",{monthlyPriceAfn:0}),400,"invalid price rejected");
 const adjusted=await assertStatus(await call(platformAdmin.accessToken,pricePath,"PUT",{monthlyPriceAfn:550,expectedMonthlyPriceAfn:500}),200,"admin price adjustment");
 await assertStatus(await call(platformAdmin.accessToken,pricePath,"PUT",{monthlyPriceAfn:600,expectedMonthlyPriceAfn:500}),409,"stale admin edit rejected");
 assert.equal(adjusted.prices.COMPETITION_ADMIN,550);
 const changedOffers=await assertStatus(await call(payer.accessToken,"/api/v1/auth/role-subscriptions","GET",undefined,false),200,"updated catalog visible");
 assert.equal(changedOffers.offers.find((o:{role:string})=>o.role==="COMPETITION_ADMIN").monthlyPriceAfn,550);
 await assertStatus(await call(payer.accessToken,reqPath,"POST",{expectedMonthlyPriceAfn:500,paymentReference:"qa83-competition"},false),409,"stale catalog price rejected");
 await assertStatus(await call(platformAdmin.accessToken,pricePath,"PUT",{monthlyPriceAfn:500}),200,"restore test catalog price");
 assert.equal((await one("select count(*)::int n from audit_logs where action='PAID_ROLE_PRICE_UPDATED' and actor_user_id=$1",[actors.admin.id])).n,2);
 await assertStatus(await call(payer.accessToken,reqPath,"POST",{expectedMonthlyPriceAfn:499,paymentReference:"qa83-competition"},false),409,"stale price rejected");
 const pending=await assertStatus(await call(payer.accessToken,reqPath,"POST",{expectedMonthlyPriceAfn:500,paymentReference:"qa83-competition"},false),202,"request competition subscription");
 assert.equal(pending.offer.status,"PENDING");
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.delegate.username}),403,"pending subscription cannot be assigned");
 const activation="/api/v1/admin/role-subscriptions/"+actors.delegate.id+"/COMPETITION_ADMIN/activate";
 await assertStatus(await call(payer.accessToken,activation,"POST",{months:1,paymentReference:"qa83-competition"},false),403,"no self activation");
 const activated=await assertStatus(await call(platformAdmin.accessToken,activation,"POST",{months:1,paymentReference:"qa83-competition",expectedMonthlyPriceAfn:500}),200,"admin activates competition subscription");
 assert.ok(activated.user.roles.includes("COMPETITION_ADMIN"));
 await assertStatus(await call(platformAdmin.accessToken,activation,"POST",{months:1,paymentReference:"qa83-competition"},true),409,"duplicate receipt rejected");
 const receipt=await one("select amount_afn,role from paid_entitlement_payments where provider_reference='qa83-competition'");
 assert.deepEqual(receipt,{amount_afn:500,role:"COMPETITION_ADMIN"});
 await assertStatus(await call(own.accessToken,ownerPath(comp),"POST",{username:actors.delegate.username}),200,"assign paid competition admin");
 await fetch(api+"/api/v1/auth/logout",{method:"POST",headers:{"content-type":"application/json",...fixtureIp("admin")},body:JSON.stringify({refreshToken:platformAdmin.refreshToken})});
 await fetch(api+"/api/v1/auth/logout",{method:"POST",headers:{"content-type":"application/json",...fixtureIp("delegate")},body:JSON.stringify({refreshToken:payer.refreshToken})});
 const loginDelegate=async(role:"competition"|"delegate",platform:"WEB"|"MOBILE")=>{
  const r=await fetch(api+"/api/v1/auth/login",{method:"POST",headers:{"content-type":"application/json",...fixtureIp(role),...(platform==="WEB"?{origin:"https://phase70.invalid"}:{})},body:JSON.stringify({identifier:actors[role].username,password,clientPlatform:platform})});
  return await assertStatus(r,200,"scoped assigned login "+platform) as {accessToken:string;refreshToken:string;user:{roles:string[]}};
 };
 const delegate=await loginDelegate("delegate","WEB"),compMobile=await loginDelegate("competition","MOBILE"),delegateMobile=await loginDelegate("delegate","MOBILE");
 assert.deepEqual(delegate.user.roles,["COMPETITION_ADMIN"]);
 for(const [actor,origin] of [[delegate,true],[compMobile,false],[delegateMobile,false]] as const){
  const listing=await assertStatus(await call(actor.accessToken,"/api/v1/competition-admin/competitions","GET",undefined,origin),200,"assigned list");
  assert.deepEqual(listing.competitions.map((c:{id:string})=>c.id),[comp]);
  const detail=await assertStatus(await call(actor.accessToken,assignedPath(comp),"GET",undefined,origin),200,"assigned detail");
  assert.equal(detail.competition.id,comp);assert.deepEqual(detail.areas.map((a:{id:string})=>a.id),[area]);
  assert.deepEqual(detail.referees.map((r:{id:string})=>r.id),[actors.referee.id]);
  for(const id of [sameVenueComp,foreignComp]){
   await assertStatus(await call(actor.accessToken,assignedPath(id),"GET",undefined,origin),403,"unassigned competition");
   await assertStatus(await call(actor.accessToken,assignedPath(id)+"/state","POST",{action:"OPEN_REGISTRATION"},origin),403,"unassigned write");
  }
  await assertStatus(await call(actor.accessToken,"/api/v1/owner/competitions/"+comp,"GET",undefined,origin),403,"owner route denied");
  await assertStatus(await call(actor.accessToken,assignedPath(comp)+"/state","POST",{action:"CANCEL"},origin),403,"destructive lifecycle denied");
 }
 const paidEnd=(await one("select active_until from role_subscriptions where user_id=$1 and role='COMPETITION_ADMIN'",[actors.delegate.id])).active_until;
 try{
  await q("update role_subscriptions set active_until=now()-interval '1 second' where user_id=$1 and role='COMPETITION_ADMIN'",[actors.delegate.id]);
  await assertStatus(await call(delegate.accessToken,assignedPath(comp)),403,"expired web subscription denied");
  await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp),"GET",undefined,false),403,"expired mobile subscription denied");
 }finally{await q("update role_subscriptions set active_until=$2 where user_id=$1 and role='COMPETITION_ADMIN'",[actors.delegate.id,paidEnd]);}
 await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp)+"/registrations/"+team,"PATCH",{status:"ACCEPTED"},false),200,"mobile approves registration");
 const afterMobile=await assertStatus(await call(delegate.accessToken,assignedPath(comp)),200,"web sees mobile registration");
 assert.equal(afterMobile.competition.teams.find((r:{teamId:string})=>r.teamId===team).status,"ACCEPTED");
 await assertStatus(await call(delegate.accessToken,assignedPath(comp)+"/registrations/"+team2,"PATCH",{status:"ACCEPTED"}),200,"web approves second registration");
 await assertStatus(await call(delegate.accessToken,assignedPath(comp)+"/state","POST",{action:"CLOSE_REGISTRATION"}),200,"close registration");
 const generated=await assertStatus(await call(delegate.accessToken,assignedPath(comp)+"/state","POST",{action:"GENERATE_FIXTURES"}),200,"generate fixtures");
 const matchId=generated.competition.matches[0].id;
 const free=slots.find(x=>x.areaId===area&&x.startsAt!==slot.startsAt&&x.status==="AVAILABLE")??slots.find(x=>x.areaId===area&&x.startsAt!==slot.startsAt);
 assert.ok(free,"second scheduling slot");
 await assertStatus(await call(delegate.accessToken,assignedPath(comp)+"/matches/"+matchId+"/schedule","PUT",{areaId:area,startsAt:free.startsAt,endsAt:free.endsAt,refereeUserId:actors.referee.id}),200,"schedule and assign referee");
 const persisted=await one("select referee_user_id,area_id from competition_matches where id=$1",[matchId]);assert.equal(persisted.referee_user_id,actors.referee.id);assert.equal(persisted.area_id,area);
 // The isolated fixture represents a played match; no production test writes.
 await q("update competition_matches set starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' where id=$1",[matchId]);
 const mobileSchedule=await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp),"GET",undefined,false),200,"mobile sees web schedule");
 assert.equal(mobileSchedule.competition.matches.find((m:{id:string})=>m.id===matchId).refereeUserId,actors.referee.id);
 await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp)+"/matches/"+matchId+"/result","PUT",{homeScore:3,awayScore:1},false),200,"mobile records result");
 const webResult=await assertStatus(await call(delegate.accessToken,assignedPath(comp)),200,"web sees mobile result");
 assert.equal(webResult.competition.matches.find((m:{id:string})=>m.id===matchId).homeScore,3);
 const result=await one("select result_entered_by_user_id,home_score,away_score from competition_matches where id=$1",[matchId]);assert.equal(result.result_entered_by_user_id,actors.delegate.id);assert.equal(result.home_score,3);assert.equal(result.away_score,1);
 await assertStatus(await call(delegate.accessToken,assignedPath(comp)+"/matches/"+matchId+"/result","PUT",{homeScore:5,awayScore:1}),403,"no correction");
 await assertStatus(await call(own.accessToken,ownerPath(comp)+"/"+actors.delegate.id,"DELETE"),200,"owner revokes assignment");
 await assertStatus(await call(delegate.accessToken,assignedPath(comp)),403,"revoked web access denied with old token");
 await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp),"GET",undefined,false),403,"revoked mobile access denied with old token");
 await assertStatus(await call(delegateMobile.accessToken,assignedPath(comp)+"/state","POST",{action:"COMPLETE"},false),403,"revoked mobile write denied");
 const remaining=await assertStatus(await call(compMobile.accessToken,assignedPath(comp),"GET",undefined,false),200,"other assigned admin remains authorized");
 assert.equal(remaining.competition.id,comp);
 assert.equal((await one("select count(*)::int n from competition_admin_assignments where user_id=$1",[actors.delegate.id])).n,0);
 assert.equal((await one("select count(*)::int n from audit_logs where target_id=$1 and action in ('COMPETITION_ADMIN_ASSIGNED','COMPETITION_ADMIN_REVOKED')",[comp])).n,3);
 console.log("Phase 83: server price, request, admin-only activation, 500 AFN receipt, duplicate payment, assignment requirement and live expiry verified.");
 console.log("Phase 78: grant, actual scoped web/mobile role, registration, fixtures, referee schedule, result actor, same/cross-venue denial and revoke passed.");
 await verifyCrossPlatformJourneys(pool,{actors,password,venue,area,team,bookingId,competitionId:comp});
 for(const actor of [own,other])await fetch(api+"/api/v1/auth/logout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({refreshToken:actor.refreshToken})});
 console.log("Phase 77: two owner accounts, tenant-scoped directory/attendance, foreign cancellation denied.");
 await writeFile(process.env.PHASE70_FIXTURE_FILE!,JSON.stringify({actors,venue,area,team,password,bookingId,competitionId:comp,unassignedCompetitionId:sameVenueComp,foreignCompetitionId:foreignComp}),{mode:0o600});
 console.log("Phase 76: eight role types plus deletion fixture; scoped login, role denial, API isolation and revocation verified.");
}finally{await pool.end();}
