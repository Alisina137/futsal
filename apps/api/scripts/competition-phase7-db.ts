import {DrizzleAdminAnalyticsRepository as Phase65Analytics} from "./phase66-baseline/admin-analytics.repository.js";
import {ManualTeamService} from "../src/modules/manual-team/manual-team.service.js";
import {DrizzleTeamRepository} from "../src/modules/team/team.repository.js";
import {DrizzleNotificationRepository} from "../src/modules/notifications/notification.repository.js";
import {DrizzlePushDeliveryStore} from "../src/modules/notifications/push-delivery.js";
import {DrizzleAdminBillingRepository} from "../src/modules/commercial/admin-billing.repository.js";
import {DrizzleCommercialRepository} from "../src/modules/commercial/commercial.repository.js";
import {DrizzleSubscriptionDirectory} from "../src/modules/commercial/subscription-directory.repository.js";
import {TeamSlotsService} from "../src/modules/team/team-slots.js";
import {addSubscriptionMonths} from "../src/modules/billing/subscription-lifecycle.js";
import {AdminTrustService} from "../src/modules/trust/admin-trust.service.js";
import {DrizzleAdminOperationsRepository} from "../src/modules/commercial/admin-operations.repository.js";
/**
 * Disposable-Postgres integration: real competition repository, transaction locks,
 * visibility and manager-owned My Competitions. CI ONLY; never points to production.
 * Run after pnpm db:migrate on the futsal_ci GitHub Actions database.
 */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDatabase} from "@leaguekick/database";
import {DrizzleAdminUsersRepository} from "../src/modules/commercial/admin-users.repository.js";
import {DrizzleAuthRepository} from "../src/modules/auth/auth.repository.js";
import {TokenService} from "../src/modules/auth/token.service.js";
import {DrizzleAdminAnalyticsRepository} from "../src/modules/commercial/admin-analytics.repository.js";
import {verifyGroupFRelease} from "../src/group-f-release.js";
import {competitionDiscoveryQuerySchema} from "@leaguekick/contracts";
import {DrizzleCompetitionRepository} from "../src/modules/competition/competition.repository.js";
import {CompetitionService} from "../src/modules/competition/competition.service.js";
import {DrizzleBookingRepository} from "../src/modules/booking/booking.repository.js";
import {RefereeService} from "../src/modules/referee/referee.routes.js";
import {RefereePhase2Service} from "../src/modules/referee/referee-phase2.routes.js";
import {RefereeCareerService} from "../src/modules/referee/referee-career.routes.js";
import {TeamManagerPhase2Service} from "../src/modules/team/team-manager-phase2.routes.js";
import {TeamManagerPhase3Service} from "../src/modules/team/team-manager-phase3.routes.js";

const url=process.env.DATABASE_URL??"";
const parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||
  !["127.0.0.1","localhost"].includes(parsed?.hostname)){
  throw new Error("Phase 7 competition DB tests refuse non-disposable CI databases.");
}
let measuredQueries:Array<{query:string;params:unknown[]}>|null=null;
const {db,pool}=createDatabase(url,{logQuery(query,params){if(measuredQueries)measuredQueries.push({query,params});}});
const q=async(sql:string,params:unknown[]=[])=> (await pool.query(sql,params)).rows;
const one=async(sql:string,params:unknown[]=[])=> (await q(sql,params))[0];
const now=()=>new Date();
const service=new CompetitionService(new DrizzleCompetitionRepository(db),now);
const repository=new DrizzleCompetitionRepository(db);
const stamp=randomUUID().replace(/-/g,"").slice(0,18);
const insertUser=async(role:string)=>{
  const name="qa7"+role.toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)+stamp.slice(0,9);
  const row=await one("insert into users(display_name,username,username_normalized,email_normalized,email_verified_at,password_hash,preferred_language,status,city) values($1,$2,$2,$3,now(),'!CI_ONLY','en','ACTIVE','Kabul') returning id",[name,name,name+"@futsal.test"]);
  return row.id as string;
};
try{
  await verifyGroupFRelease(sql=>pool.query(sql));
  const owner=await insertUser("owner");
  const managerIds=await Promise.all([insertUser("mgr1"),insertUser("mgr2"),insertUser("mgr3")]);
  const venue=await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,verified_at,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI-only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now(),now()) returning id",[owner,"Phase 7 Arena "+stamp]);
  await q("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '1 year')",[venue.id]);
  const teams=[];
  for(let i=0;i<3;i++){
    const team=await one("insert into teams(name,city,manager_user_id,status,privacy) values($1,'Kabul',$2,'ACTIVE','PUBLIC') returning id",["QA7 Team "+stamp+" "+i,managerIds[i]]);
    teams.push(team.id as string);
  }
  const baseline={
    name:"Phase 7 Release QA "+stamp,description:"Disposable concurrency / privacy QA",
    format:"LEAGUE" as const,maxTeams:2,registrationFeeAfn:0,
    winPoints:3,drawPoints:1,lossPoints:0,
    tieBreakOrder:["POINTS","GOAL_DIFFERENCE","GOALS_FOR"] as const,
    groupCount:null,qualifiersPerGroup:null,
    registrationClosesAt:new Date(Date.now()+10*86400000).toISOString(),
    matchDurationMinutes:60,startsAt:new Date(Date.now()+14*86400000).toISOString(),endsAt:null,
  };
  // Validate truly simultaneous approvals: only two of three may win.
  const cup=await service.create(owner,{...baseline,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,cup.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++)await service.apply(managerIds[i]!,cup.id,{teamId:teams[i]!});
  const decisions=await Promise.allSettled(teams.map((teamId,i)=>service.decideRegistration(
    owner,cup.id,teamId,{status:"ACCEPTED",seed:i+1},
  )));
  assert.equal(decisions.filter(x=>x.status==="fulfilled").length,2,
    "Only two concurrent approvals may fill a two-team competition.");
  assert.equal(decisions.filter(x=>x.status==="rejected"&&
    (x.reason as {code?:string}).code==="COMPETITION_FULL").length,1,
    "The final simultaneous approval must fail with COMPETITION_FULL.");
  const count1=await one("select count(*)::int as n from competition_teams where competition_id=$1 and status='ACCEPTED'",[cup.id]);
  assert.equal(count1.n,2);

  // Shrink and last-slot acceptance race on the SAME competition row lock.
  const shrinkCup=await service.create(owner,{...baseline,name:"Capacity shrink "+stamp,
    tieBreakOrder:[...baseline.tieBreakOrder],maxTeams:3});
  await service.changeState(owner,shrinkCup.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++)await service.apply(managerIds[i]!,shrinkCup.id,{teamId:teams[i]!});
  for(let i=0;i<2;i++)await service.decideRegistration(owner,shrinkCup.id,teams[i]!,
    {status:"ACCEPTED",seed:i+1});
  const raced=await Promise.allSettled([
    service.update(owner,shrinkCup.id,{maxTeams:2}),
    service.decideRegistration(owner,shrinkCup.id,teams[2]!,{status:"ACCEPTED",seed:3}),
  ]);
  assert.equal(raced.filter(x=>x.status==="fulfilled").length,1,
    "A concurrent capacity shrink and final approval cannot both commit.");
  const stored=await one("select max_teams from competitions where id=$1",[shrinkCup.id]);
  const accepted=await one("select count(*)::int as n from competition_teams where competition_id=$1 and status='ACCEPTED'",[shrinkCup.id]);
  assert.ok(accepted.n<=stored.max_teams,"Accepted teams must not exceed the persisted team limit.");

  // Publicly exposed photos must not use the latest PRIVATE photo as a cover.
  await q("insert into social_posts(entity_type,entity_id,created_by_user_id,body,image_url,visibility,status,published_at) values('COMPETITION',$1,$2,'Public photo','https://example.com/qa7-public.jpg','PUBLIC','PUBLISHED',now()-interval '1 hour'),('COMPETITION',$1,$2,'Private photo','https://example.com/qa7-private.jpg','PRIVATE','PUBLISHED',now())",[cup.id,owner]);
  const publicPosts=await service.listPublicMedia(cup.id);
  assert.equal(publicPosts.posts.length,1);
  assert.ok(publicPosts.posts[0]?.imageUrl?.includes("qa7-public"));
  const ownerPosts=await service.listOwnerMedia(owner,cup.id);
  assert.equal(ownerPosts.posts.length,2);
  const list=await repository.listPublicCompetitions();
  assert.equal(list.find(x=>x.id===cup.id)?.coverImageUrl,"https://example.com/qa7-public.jpg");
  const discovery=await service.discoverPublic(competitionDiscoveryQuerySchema.parse({
    q:stamp,scope:"all",page:1,limit:12,
  }));
  assert.equal(discovery.competitions.find(x=>x.id===cup.id)?.coverImageUrl,
    "https://example.com/qa7-public.jpg");
  const managerCompetitions=await service.listMyPublic(managerIds[0]!);
  assert.ok(managerCompetitions.competitions.some(x=>x.id===cup.id),
    "Team manager must see My Competitions without a separate membership row.");
  await q("update competition_teams set fee_payment_reference='CI7_PRIVATE_REFERENCE',fee_status='PAID' where competition_id=$1",[cup.id]);
  assert.ok(!JSON.stringify(await service.getPublic(cup.id)).includes("CI7_PRIVATE_REFERENCE"),
    "Public competition response must redact payment references.");
  // Phase 46: all personalized discovery surfaces agree on current team access.
  const member46=await insertUser("member46");
  await q("insert into team_memberships(team_id,user_id,role) values($1,$2,'PLAYER')",[teams[0],member46]);
  const mine46=competitionDiscoveryQuerySchema.parse({q:stamp,scope:"mine",page:1,limit:12});
  const visible46=async(userId:string)=>{
    const [page,list,participation]=await Promise.all([service.discoverPublic(mine46,userId),service.listMyPublic(userId),service.myParticipations(userId,cup.id)]);
    return [page.competitions.some(x=>x.id===cup.id),list.competitions.some(x=>x.id===cup.id),participation.participations.some(x=>x.teamId===teams[0])];
  };
  assert.deepEqual(await visible46(member46),[true,true,true]);
  await q("update team_memberships set status='REMOVED',left_at=now() where team_id=$1 and user_id=$2",[teams[0],member46]);
  assert.deepEqual(await visible46(member46),[false,false,false]);
  assert.deepEqual(await visible46(managerIds[0]!),[true,true,true]);
  await q("update teams set status='ARCHIVED' where id=$1",[teams[0]]);
  assert.deepEqual(await visible46(managerIds[0]!),[false,false,false]);
  // Archiving a participating team must not hide the whole public competition.
  assert.ok((await service.discoverPublic(competitionDiscoveryQuerySchema.parse({q:stamp,scope:"all"}))).competitions.some(x=>x.id===cup.id));
  console.log("Phase 46 PostgreSQL: consistent current membership, archived team exclusion and public discovery passed.");
  // Phase 47: public visibility and official participant integrity.
  await q("update teams set status='ACTIVE' where id=$1",[teams[0]]);
  const cup47=await service.create(owner,{...baseline,name:"Profile privacy "+stamp,maxTeams:3,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,cup47.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++){await service.apply(managerIds[i]!,cup47.id,{teamId:teams[i]!});await service.decideRegistration(owner,cup47.id,teams[i]!,{status:"ACCEPTED",seed:i+1});}
  const match47=await one("insert into competition_matches(competition_id,stage,round_number,slot_number,home_team_id,away_team_id,status,home_score,away_score) values($1,'LEAGUE',1,1,$2,$3,'COMPLETED',2,1) returning id",[cup47.id,teams[0],teams[1]]);
  const good47=await insertUser("good47"),wrong47=await insertUser("wrong47");
  for(const [player,team,goals] of [[good47,teams[0],2],[wrong47,teams[2],99]]){
    await q("insert into player_profiles(user_id,public_display_name) values($1,'QA profile')",[player]);
    await q("insert into team_memberships(team_id,user_id,role) values($1,$2,'PLAYER')",[team,player]);
    await q("insert into player_match_stats(match_id,player_user_id,team_id,goals) values($1,$2,$3,$4)",[match47.id,player,team,goals]);
  }
  assert.deepEqual((await service.getPublic(cup47.id)).playerStats.map(x=>x.playerUserId),[good47]);
  assert.deepEqual((await service.getPublicMatch(cup47.id,match47.id)).playerStats.map(x=>x.playerUserId),[good47]);
  await q("update player_profiles set visibility='PRIVATE' where user_id=$1",[good47]);
  assert.equal((await service.getPublic(cup47.id)).playerStats.length,0);
  assert.equal((await service.getPublicMatch(cup47.id,match47.id)).playerStats.length,0);
  await q("update player_profiles set visibility='PUBLIC' where user_id=$1",[good47]);
  await q("update competition_matches set status='SCHEDULED' where id=$1",[match47.id]);
  assert.equal((await repository.listPublicMatchPlayerStats(match47.id)).length,0);
  assert.equal((await service.getPublic(cup47.id)).playerStats.length,0);
  await q("update competitions set published=false where id=$1",[cup47.id]);
  for(const read of [()=>service.getPublic(cup47.id),()=>service.getPublicMatch(cup47.id,match47.id),()=>service.listPublicMedia(cup47.id),()=>service.listPublicMediaPage(cup47.id,{page:1,limit:12,kind:"all",sort:"newest"})]){
    await assert.rejects(read,{code:"COMPETITION_NOT_FOUND"});
  }
  console.log("Phase 47 PostgreSQL: public profile, media and match visibility, participant integrity and finalized statistics passed.");
  // Phase 48 — concurrent submissions, stale decisions, entitlement and fee history.
  const cup48=await service.create(owner,{...baseline,name:"Organizer QA "+stamp,maxTeams:3,registrationFeeAfn:500,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,cup48.id,{action:"OPEN_REGISTRATION"});
  const same48=await Promise.allSettled([service.apply(managerIds[0]!,cup48.id,{teamId:teams[0]!}),service.apply(managerIds[0]!,cup48.id,{teamId:teams[0]!})]);
  assert.equal(same48.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(same48.filter(x=>x.status==="rejected"&&(x.reason as {code?:string}).code==="REGISTRATION_EXISTS").length,1);
  await service.decideRegistration(owner,cup48.id,teams[0]!,{status:"ACCEPTED"});
  await assert.rejects(()=>repository.decideRegistration({competitionId:cup48.id,teamId:teams[0]!,ownerUserId:owner,status:"REJECTED",seed:null,now:now()}),{code:"REGISTRATION_NOT_PENDING"});
  await service.updateFee(owner,cup48.id,teams[0]!,{status:"PAID",paymentReference:"CI48_PRIVATE"});
  await assert.rejects(()=>service.update(owner,cup48.id,{registrationFeeAfn:800}),{code:"COMPETITION_FEE_LOCKED"});
  await service.withdraw(managerIds[0]!,cup48.id,teams[0]!);
  await service.apply(managerIds[0]!,cup48.id,{teamId:teams[0]!});
  assert.equal((await repository.getRegistration(cup48.id,teams[0]!))?.feePaymentReference,"CI48_PRIVATE");
  await service.inviteTeam(owner,cup48.id,{teamId:teams[1]!,seed:null});
  const invitation48=await Promise.allSettled([service.respondInvitation(managerIds[1]!,cup48.id,teams[1]!,{status:"ACCEPTED"}),service.respondInvitation(managerIds[1]!,cup48.id,teams[1]!,{status:"REJECTED"})]);
  assert.equal(invitation48.filter(x=>x.status==="fulfilled").length,1);
  await q("update venue_subscriptions set active_until=now()-interval '1 day' where venue_id=$1",[venue.id]);
  await assert.rejects(()=>repository.updateTeamFee({competitionId:cup48.id,teamId:teams[0]!,ownerUserId:owner,status:"WAIVED",paymentReference:null,now:now()}),{code:"SUBSCRIPTION_REQUIRED"});
  await assert.rejects(()=>repository.acceptRegistrationWithCapacity({competitionId:cup48.id,teamId:teams[0]!,actorUserId:owner,kind:"APPROVAL",seed:null,now:now()}),{code:"SUBSCRIPTION_REQUIRED"});
  await q("update venue_subscriptions set active_until=now()+interval '1 year' where venue_id=$1",[venue.id]);
  await service.changeState(owner,cup48.id,{action:"CLOSE_REGISTRATION"});
  await assert.rejects(()=>repository.applyTeam({competitionId:cup48.id,teamId:teams[2]!,managerUserId:managerIds[2]!,now:now()}),{code:"REGISTRATION_CLOSED"});
  await service.changeState(owner,cup48.id,{action:"CANCEL"});
  await assert.rejects(()=>service.remove(owner,cup48.id),{code:"COMPETITION_FEE_HISTORY_REQUIRED"});
  console.log("Phase 48 PostgreSQL: concurrent applications, stale decisions, premium entitlement and confirmed fee history passed.");
  // Phase 49: generation and lifecycle must commit as one operation.
  const cup49=await service.create(owner,{...baseline,name:"Atomic league "+stamp,maxTeams:3,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,cup49.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++){await service.apply(managerIds[i]!,cup49.id,{teamId:teams[i]!});await service.decideRegistration(owner,cup49.id,teams[i]!,{status:"ACCEPTED",seed:i+1});}
  await service.changeState(owner,cup49.id,{action:"CLOSE_REGISTRATION"});
  const generation49=await Promise.allSettled([service.changeState(owner,cup49.id,{action:"GENERATE_FIXTURES"}),service.changeState(owner,cup49.id,{action:"GENERATE_FIXTURES"})]);
  assert.equal(generation49.filter(x=>x.status==="fulfilled").length,1);
  const league49=await service.getOwner(owner,cup49.id);
  assert.equal(league49.status,"SCHEDULED");assert.equal(league49.matches.length,3);
  assert.equal(new Set(league49.matches.map(m=>[m.homeTeamId,m.awayTeamId].sort().join(":"))).size,3);
  await assert.rejects(()=>service.update(owner,cup49.id,{winPoints:5}),{code:"FORMAT_LOCKED"});
  const group49=await service.create(owner,{...baseline,name:"Insufficient groups "+stamp,format:"GROUP_KNOCKOUT",groupCount:2,qualifiersPerGroup:1,maxTeams:4,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,group49.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++){await service.apply(managerIds[i]!,group49.id,{teamId:teams[i]!});await service.decideRegistration(owner,group49.id,teams[i]!,{status:"ACCEPTED",seed:i+1});}
  await service.changeState(owner,group49.id,{action:"CLOSE_REGISTRATION"});
  await assert.rejects(()=>service.changeState(owner,group49.id,{action:"GENERATE_FIXTURES"}),{code:"INVALID_GROUP_CONFIGURATION"});
  assert.equal((await service.getOwner(owner,group49.id)).status,"REGISTRATION_CLOSED");
  assert.equal((await service.getOwner(owner,group49.id)).matches.length,0);
  const knock49=await service.create(owner,{...baseline,name:"Atomic knockout "+stamp,format:"KNOCKOUT",maxTeams:3,tieBreakOrder:[...baseline.tieBreakOrder]});
  await service.changeState(owner,knock49.id,{action:"OPEN_REGISTRATION"});
  for(let i=0;i<3;i++){await service.apply(managerIds[i]!,knock49.id,{teamId:teams[i]!});await service.decideRegistration(owner,knock49.id,teams[i]!,{status:"ACCEPTED",seed:i+1});}
  await service.changeState(owner,knock49.id,{action:"CLOSE_REGISTRATION"});
  await service.changeState(owner,knock49.id,{action:"GENERATE_FIXTURES"});
  const bracket49=await service.getOwner(owner,knock49.id);
  const first49=bracket49.matches.find(m=>m.nextMatchId)!;
  const final49=bracket49.matches.find(m=>m.id===first49.nextMatchId)!;
  assert.equal(bracket49.matches.length,2);
  await q("update competition_matches set status='SCHEDULED' where id=$1",[first49.id]);
  await service.enterResult(owner,knock49.id,first49.id,{homeScore:2,awayScore:1,playerStats:[],confirmImpact:false});
  const advanced49=await repository.getMatch(final49.id);
  assert.ok([advanced49?.homeTeamId,advanced49?.awayTeamId].includes(first49.homeTeamId));
  // Inject a broken progression link after the first result, forcing a failure
  // AFTER result/audit writes. The outer transaction must roll those back.
  const foreign49=league49.matches[0]!;
  await q("update competition_matches set next_match_id=$2 where id=$1",[first49.id,foreign49.id]);
  await assert.rejects(()=>service.enterResult(owner,knock49.id,first49.id,{homeScore:1,awayScore:2,playerStats:[],correctionReason:"CI rollback",confirmImpact:true}),{code:"KNOCKOUT_LINK_INVALID"});
  const rolled49=await repository.getMatch(first49.id);
  assert.equal(rolled49?.homeScore,2);assert.equal(rolled49?.awayScore,1);assert.equal(rolled49?.status,"COMPLETED");
  const audit49=await one("select count(*)::int as n from audit_logs where target_id=$1 and action='COMPETITION_RESULT_CORRECTED'",[first49.id]);
  assert.equal(audit49.n,0);
  await q("update competition_matches set next_match_id=$2 where id=$1",[first49.id,final49.id]);
  await q("update competition_matches set status='SCHEDULED' where id=$1",[final49.id]);
  await assert.rejects(()=>service.enterResult(owner,knock49.id,first49.id,{homeScore:1,awayScore:2,playerStats:[],correctionReason:"CI impact",confirmImpact:false}),{code:"IMPACT_CONFIRMATION_REQUIRED"});
  await service.enterResult(owner,knock49.id,first49.id,{homeScore:1,awayScore:2,playerStats:[],correctionReason:"CI confirmed impact",confirmImpact:true});
  const corrected49=await repository.getMatch(final49.id);
  assert.ok([corrected49?.homeTeamId,corrected49?.awayTeamId].includes(first49.awayTeamId));
  await service.enterResult(owner,knock49.id,final49.id,{homeScore:3,awayScore:2,playerStats:[],confirmImpact:false});
  await service.changeState(owner,knock49.id,{action:"COMPLETE"});
  await assert.rejects(()=>service.enterResult(owner,knock49.id,first49.id,{homeScore:2,awayScore:1,playerStats:[],correctionReason:"CI locked final",confirmImpact:true}),{code:"DOWNSTREAM_RESULT_LOCKED"});
  assert.equal((await service.getOwner(owner,knock49.id)).status,"COMPLETED");
  console.log("Phase 49 PostgreSQL: fixture generation race, group size, rule freeze, knockout advancement and transaction rollback passed.");
  // Phase 50 — shared resource locks across courts, teams and referees.
  const owner50=await insertUser("owner50");
  const venue50=await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,verified_at,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI-only','Asia/Kabul','INSTANT','ACTIVE','VERIFIED',now(),now()) returning id",[owner50,"Phase 50 Arena "+stamp]);
  await q("insert into venue_subscriptions(venue_id,status,active_until) values($1,'ACTIVE',now()+interval '1 year')",[venue50.id]);
  const area50=await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn) values($1,'CI Pitch',60,500) returning id",[venue.id]);
  const otherArea50=await one("insert into venue_areas(venue_id,name,default_session_duration_minutes,base_price_afn) values($1,'CI Pitch',60,500) returning id",[venue50.id]);
  const newManagers50=[await insertUser("manager4"),await insertUser("manager5")];
  const extraTeams50:string[]=[];
  for(let i=0;i<2;i++)extraTeams50.push((await one("insert into teams(name,city,manager_user_id,status,privacy) values($1,'Kabul',$2,'ACTIVE','PUBLIC') returning id",["QA50 Team "+stamp+" "+i,newManagers50[i]])).id);
  const createFixture50=async(name:string,ids:string[],owners:string[])=>{
    const c=await service.create(owner50,{...baseline,name:name+" "+stamp,maxTeams:2,tieBreakOrder:[...baseline.tieBreakOrder]});
    await service.changeState(owner50,c.id,{action:"OPEN_REGISTRATION"});
    for(let i=0;i<2;i++){await service.apply(owners[i]!,c.id,{teamId:ids[i]!});await service.decideRegistration(owner50,c.id,ids[i]!,{status:"ACCEPTED",seed:i+1});}
    await service.changeState(owner50,c.id,{action:"CLOSE_REGISTRATION"});await service.changeState(owner50,c.id,{action:"GENERATE_FIXTURES"});
    return (await service.getOwner(owner50,c.id)).matches[0]!;
  };
  const m50=league49.matches[0]!;
  const cross50=await createFixture50("Cross venue",teams.slice(0,2),managerIds.slice(0,2));
  const independent50=await createFixture50("Independent referee",extraTeams50,newManagers50);
  const date50=new Date(Date.now()+15*86400000);date50.setUTCHours(7,30,0,0);
  const at50=(minutes:number)=>new Date(date50.getTime()+minutes*60000);
  const slot50=(area:string,minutes:number,refereeUserId:string|null=null)=>({areaId:area,startsAt:at50(minutes).toISOString(),endsAt:at50(minutes+60).toISOString(),refereeUserId});
  const ref50=await insertUser("ref50");
  for(const v of [venue.id,venue50.id])await q("insert into venue_referees(venue_id,user_id,assigned_by_user_id) values($1,$2,$3)",[v,ref50,v===venue.id?owner:owner50]);
  const referee50=new RefereeService(db,now);
  await referee50.saveProfile(ref50,{level:null,experienceYears:0,biography:null,acceptingAssignments:true,weeklyAvailability:Array.from({length:7},(_,day)=>({day,start:"00:00",end:"23:59"})),exceptions:[]});
  await q("insert into team_activities(team_id,kind,title,starts_at,ends_at) values($1,'TRAINING','CI scheduling activity',$2,$3)",[m50.homeTeamId,at50(0),at50(60)]);
  await assert.rejects(()=>service.scheduleMatch(owner,cup49.id,m50.id,slot50(area50.id,0)),{code:"TEAM_ACTIVITY_TIME_CONFLICT"});
  await q("insert into team_friendly_challenges(from_team_id,to_team_id,proposed_at,status,responded_at) values($1,$2,$3,'ACCEPTED',now())",[m50.homeTeamId,extraTeams50[0],at50(90)]);
  await assert.rejects(()=>service.scheduleMatch(owner,cup49.id,m50.id,slot50(area50.id,60)),{code:"TEAM_FRIENDLY_TIME_CONFLICT"});
  const bookings50=new DrizzleBookingRepository(db);
  await bookings50.createBlockAtomic({venueId:venue.id,areaId:area50.id,ownerUserId:owner,startsAt:at50(120),endsAt:at50(180),reason:"CI block"});
  await assert.rejects(()=>service.scheduleMatch(owner,cup49.id,m50.id,slot50(area50.id,120)),{code:"SLOT_UNAVAILABLE"});
  await service.scheduleMatch(owner,cup49.id,m50.id,slot50(area50.id,180,ref50));
  await referee50.respond(ref50,m50.id,{action:"ACCEPTED"});
  await service.scheduleMatch(owner,cup49.id,m50.id,slot50(area50.id,180,ref50));
  assert.equal((await one("select status from referee_match_responses where match_id=$1 and referee_user_id=$2",[m50.id,ref50])).status,"ACCEPTED");
  await assert.rejects(()=>service.scheduleMatch(owner50,cross50.competitionId,cross50.id,slot50(otherArea50.id,180)),{code:"TEAM_MATCH_TIME_CONFLICT"});
  await assert.rejects(()=>service.scheduleMatch(owner50,independent50.competitionId,independent50.id,slot50(otherArea50.id,180,ref50)),{code:"REFEREE_TIME_CONFLICT"});
  await service.scheduleMatch(owner50,independent50.competitionId,independent50.id,slot50(otherArea50.id,240,ref50));
  await q("update referee_profiles set accepting_assignments=false where user_id=$1",[ref50]);
  await assert.rejects(()=>service.scheduleMatch(owner50,independent50.competitionId,independent50.id,slot50(otherArea50.id,300,ref50)),{code:"REFEREE_UNAVAILABLE_TIME"});
  await q("update referee_profiles set accepting_assignments=true where user_id=$1",[ref50]);
  await q("update users set status='SUSPENDED' where id=$1",[ref50]);
  await assert.rejects(()=>referee50.respond(ref50,independent50.id,{action:"ACCEPTED"}),{code:"REFEREE_UNAVAILABLE"});
  await q("update users set status='ACTIVE' where id=$1",[ref50]);
  // The opposite direction must also reject a new team activity/friendly.
  const participating50=teams.indexOf(m50.homeTeamId!);
  const mgr50=managerIds[participating50]!;
  await q("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,'TEAM_MANAGER','ACTIVE',300,now()+interval '1 year')",[mgr50]);
  const ops50=new TeamManagerPhase2Service(db,now);
  await assert.rejects(()=>ops50.createActivity(mgr50,m50.homeTeamId!,{kind:"TRAINING",title:"CI overlap",notes:null,location:null,startsAt:at50(190).toISOString(),endsAt:at50(210).toISOString()}),{code:"ACTIVITY_SCHEDULE_CONFLICT"});
  await q("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,'TEAM_MANAGER','ACTIVE',300,now()+interval '1 year')",[newManagers50[1]]);
  const growth50=new TeamManagerPhase3Service(db,now);
  const challenge50=await growth50.createChallenge(mgr50,m50.homeTeamId!,{toTeamId:extraTeams50[1]!,proposedAt:at50(190).toISOString(),venueName:null,message:null});
  const pending50=await one("select id from team_friendly_challenges where from_team_id=$1 and to_team_id=$2 and status='PENDING'",[m50.homeTeamId,extraTeams50[1]]);
  await assert.rejects(()=>growth50.answerChallenge(newManagers50[1]!,extraTeams50[1]!,pending50.id,"ACCEPTED"),{code:"CHALLENGE_TIME_CONFLICT"});
  // Simultaneous reservation and fixture creation use the same court lock.
  const last50=league49.matches.find(m=>m.id!==m50.id)!;
  const race50=await Promise.allSettled([
    service.scheduleMatch(owner,cup49.id,last50.id,slot50(area50.id,360)),
    bookings50.createBookingAtomic({venueId:venue.id,areaId:area50.id,playerUserId:null,createdByUserId:owner,source:"MANUAL",status:"CONFIRMED",startsAt:at50(360),endsAt:at50(420),priceAfn:500,customerName:"CI only",customerPhone:null,note:null,cancellationPolicySnapshot:"CI",idempotencyKey:null}),
  ]);
  assert.equal(race50.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(race50.filter(x=>x.status==="rejected"&&(x.reason as {code?:string}).code==="SLOT_UNAVAILABLE").length,1);
  console.log("Phase 50 PostgreSQL: team/venue/referee conflicts, adjacent slots, idempotent referee response, reciprocal activity/friendly validation and reservation race passed.");
  // Phase 51: eligibility, retry and read-only history after revocation.
  const ordinary51=await insertUser("ordinary51");
  await assert.rejects(()=>referee50.overview(ordinary51),{code:"REFEREE_UNAVAILABLE"});
  const profile51={level:null,experienceYears:0,biography:null,acceptingAssignments:true,
    weeklyAvailability:Array.from({length:7},(_,day)=>({day,start:"00:00",end:"23:59"})),exceptions:[]};
  await assert.rejects(()=>referee50.saveProfile(ordinary51,profile51),{code:"REFEREE_UNAVAILABLE"});
  await q("insert into user_roles(user_id,role) values($1,'REFEREE')",[ordinary51]);
  await referee50.saveProfile(ordinary51,profile51);
  assert.equal((await referee50.overview(ordinary51)).assignments.length,0);
  await referee50.respond(ref50,independent50.id,{action:"DECLINED",reason:"First response"});
  await referee50.respond(ref50,independent50.id,{action:"DECLINED",reason:"Retry"});
  assert.equal((await one("select reason from referee_match_responses where match_id=$1 and referee_user_id=$2",[independent50.id,ref50])).reason,"First response");
  await q("update competitions set status='CANCELLED' where id=$1",[independent50.competitionId]);
  assert.equal((await referee50.overview(ref50)).assignments.find(m=>m.id===independent50.id)?.matchStatus,"CANCELLED");
  await q("delete from venue_referees where user_id=$1",[ref50]);
  const revoked51=await referee50.overview(ref50);
  assert.equal(revoked51.assignments.find(m=>m.id===m50.id)?.authorized,false);
  assert.equal(revoked51.stats.upcoming,0);
  await assert.rejects(()=>referee50.saveProfile(ref50,profile51),{code:"REFEREE_UNAVAILABLE"});
  await assert.rejects(()=>referee50.respond(ref50,m50.id,{action:"WITHDRAW_REQUESTED"}),{code:"REFEREE_VENUE_REQUIRED"});
  console.log("Phase 51 PostgreSQL: account eligibility, idempotent decline, cancelled assignments and grant revocation passed.");
  // Phase 52: real match lifecycle, concurrent event recording and atomic audit.
  await q("insert into venue_referees(venue_id,user_id,assigned_by_user_id) values($1,$2,$3)",[venue.id,ref50,owner]);
  const live52=new RefereePhase2Service(db,service,undefined,()=>at50(180));
  assert.equal((await live52.get(ref50,m50.id)).report,null);
  await assert.rejects(()=>live52.clockAction(ref50,m50.id,{action:"START",revision:0}),{code:"CHECKLIST_INCOMPLETE"});
  const checked52=await live52.update(ref50,m50.id,{revision:0,checks:{homePresent:true,awayPresent:true,rosterChecked:true,venueReady:true}});
  const started52=await live52.clockAction(ref50,m50.id,{action:"START",revision:checked52.report.revision});
  assert.ok(started52.report.startedAt);
  assert.equal((await service.getOwner(owner,cup49.id)).status,"IN_PROGRESS");
  assert.equal((await service.getPublicMatch(cup49.id,m50.id)).match.status,"IN_PROGRESS");
  assert.equal((await one("select status,material_play_started_at from competitions where id=$1",[cup49.id])).status,"IN_PROGRESS");
  await assert.rejects(()=>referee50.respond(ref50,m50.id,{action:"WITHDRAW_REQUESTED"}),{code:"REFEREE_INVITATION_CLOSED"});
  const player53=await insertUser("player53");
  await q("insert into player_profiles(user_id,public_display_name) values($1,'QA referee player')",[player53]);
  await q("insert into team_memberships(team_id,user_id,role) values($1,$2,'PLAYER')",[m50.homeTeamId,player53]);
  const event52={id:randomUUID(),kind:"GOAL" as const,side:"HOME" as const,playerUserId:player53,period:1,details:"CI goal",recordedOffline:true,elapsedSeconds:0};
  const other52={...event52,id:randomUUID(),side:"AWAY" as const,playerUserId:null};
  await Promise.all([live52.addEvent(ref50,m50.id,event52),live52.addEvent(ref50,m50.id,other52)]);
  const recorded52=(await live52.get(ref50,m50.id)).report!;
  assert.deepEqual(recorded52.score,{homeScore:1,awayScore:1});
  const retried52=await live52.addEvent(ref50,m50.id,event52);
  assert.equal(retried52.report.revision,recorded52.revision);
  await assert.rejects(()=>live52.addEvent(ref50,m50.id,{...event52,side:"AWAY"}),{code:"EVENT_ID_CONFLICT"});
  await assert.rejects(()=>live52.clockAction(ref50,m50.id,{action:"PAUSE",revision:started52.report.revision}),{code:"REFEREE_REPORT_STALE"});
  const removed52=await live52.deleteEvent(ref50,m50.id,other52.id,"CI retraction",recorded52.revision);
  assert.equal(removed52.report.score.awayScore,0);
  assert.equal((await one("select count(*)::int as n from audit_logs where target_id=$1 and action='REFEREE_EVENT_RETRACTED'",[m50.id])).n,1);
  const finished52=await live52.clockAction(ref50,m50.id,{action:"FINISH",revision:removed52.report.revision});
  const submitted52=await live52.submit(ref50,m50.id,{revision:finished52.report.revision});
  assert.equal(submitted52.report.status,"SUBMITTED");
  assert.equal((await one("select count(*)::int as n from audit_logs where target_id=$1 and action='REFEREE_REPORT_SUBMITTED'",[m50.id])).n,1);
  assert.equal((await live52.get(ref50,m50.id)).match.authorized,true);
  // Phase 53: returned report, stale review protection, single approval and correction provenance.
  const review53=new RefereePhase2Service(db,service,undefined,()=>at50(181));
  const career53=new RefereeCareerService(db,()=>at50(182));
  await assert.rejects(()=>service.enterResult(owner,cup49.id,m50.id,{homeScore:2,awayScore:0,playerStats:[],confirmImpact:false}),{code:"REFEREE_REPORT_LOCKED"});
  await assert.rejects(()=>review53.review(owner50,m50.id,{action:"APPROVE",feedback:"",confirmImpact:false}),{code:"VENUE_OWNER_REQUIRED"});
  const returned53=await review53.review(owner,m50.id,{action:"RETURN",feedback:"Check card",confirmImpact:false,revision:submitted52.report.revision});
  assert.equal(returned53.report.status,"CHANGES_REQUESTED");
  const repeated53=await review53.review(owner,m50.id,{action:"RETURN",feedback:"Check card",confirmImpact:false,revision:submitted52.report.revision});
  assert.equal(repeated53.report.revision,returned53.report.revision);
  const card53=await live52.addEvent(ref50,m50.id,{...event52,id:randomUUID(),kind:"YELLOW_CARD",details:"CI card"});
  const resubmitted53=await live52.submit(ref50,m50.id,{revision:card53.report.revision});
  await assert.rejects(()=>review53.review(owner,m50.id,{action:"APPROVE",feedback:"",confirmImpact:false,revision:submitted52.report.revision}),{code:"REPORT_REVIEW_CONFLICT"});
  const approved53=await Promise.all([1,2].map(()=>review53.review(owner,m50.id,{action:"APPROVE",feedback:"",confirmImpact:false,revision:resubmitted53.report.revision})));
  assert.equal(approved53[0]!.report.revision,approved53[1]!.report.revision);
  assert.equal(approved53[0]!.report.status,"APPROVED");
  assert.equal((await one("select count(*)::int as n from audit_logs where target_id=$1 and action='REFEREE_REPORT_APPROVED'",[m50.id])).n,1);
  const stats53=await one("select goals,yellow_cards from player_match_stats where match_id=$1 and player_user_id=$2",[m50.id,player53]);
  assert.equal(stats53.goals,1);assert.equal(stats53.yellow_cards,1);
  const reward53=[{category:"TEAM" as const,title:"Winner",prize:"Trophy",description:null}];
  await service.replaceRewards(owner,cup49.id,reward53);
  await service.enterResult(owner,cup49.id,m50.id,{homeScore:0,awayScore:1,correctionReason:"CI correction",confirmImpact:true,playerStats:[{playerUserId:player53,teamId:m50.homeTeamId!,appeared:true,goals:0,assists:0,yellowCards:0,redCards:0,cleanSheet:false,playerOfMatch:true}]});
  assert.equal((await one("select goals,yellow_cards,player_of_match from player_match_stats where match_id=$1 and player_user_id=$2",[m50.id,player53])).yellow_cards,0);
  const corrected53=await service.getOwner(owner,cup49.id);
  assert.deepEqual(corrected53.rewards,reward53);
  assert.equal(corrected53.teamDisciplineStats?.find(x=>x.teamId===m50.homeTeamId)?.yellowCards,0);
  const history53=(await career53.career(ref50,"all")).history.find(x=>x.matchId===m50.id)!;
  assert.equal(history53.homeScore,0);assert.equal(history53.awayScore,1);
  assert.deepEqual(history53.reportScore,{homeScore:1,awayScore:0});assert.equal(history53.resultCorrected,true);
  assert.equal((await live52.get(ref50,m50.id)).report?.status,"APPROVED");
  console.log("Phase 53 PostgreSQL: return/re-submit, stale revision, concurrent approval, correction, discipline, rewards and career provenance passed.");
  // Phase 54: secure downloads reauthorize even if issued before suspension.
  const ticket54=await career53.newTicket(ref50,m50.id,false);
  await q("update users set status='SUSPENDED' where id=$1",[ref50]);
  await assert.rejects(()=>career53.download(ticket54.token),{code:"REFEREE_PDF_FORBIDDEN"});
  await q("update users set status='ACTIVE' where id=$1",[ref50]);
  await assert.rejects(()=>career53.download(ticket54.token),{code:"PDF_LINK_EXPIRED"});
  const fresh54=await career53.newTicket(ref50,m50.id,false);
  assert.ok((await career53.download(fresh54.token)).toString("ascii").startsWith("%PDF-1.4"));
  await assert.rejects(()=>review53.listReports(owner50,cup49.id),{code:"COMPETITION_OWNER_REQUIRED"});
  await service.changeState(owner,cup49.id,{action:"CANCEL"});
  const cancelled54=await service.getOwner(owner,cup49.id);
  assert.equal(cancelled54.matches.find(m=>m.id===m50.id)?.status,"CORRECTED");
  assert.ok(cancelled54.matches.filter(m=>m.id!==m50.id).every(m=>m.status==="CANCELLED"));
  await assert.rejects(()=>service.remove(owner,cup49.id),{code:"COMPETITION_HISTORY_REQUIRED"});
  console.log("Phase 54 PostgreSQL: synchronized kickoff, blocked withdrawal, ticket revocation, owner isolation, cancellation and history retention passed.");
  assert.equal((await live52.get(ref50,m50.id)).match.authorized,false);
  await assert.rejects(()=>live52.update(ref50,m50.id,{revision:submitted52.report.revision,summary:"Blocked"}),{code:"MATCH_ALREADY_OFFICIAL"});
  console.log("Phase 52 PostgreSQL: kickoff, concurrent events, idempotency, stale revisions, audit and closed competition passed.");
  // Final public/owner/referee acceptance after cancellation must retain official history.
  const public55=await service.getPublicMatch(cup49.id,m50.id);
  assert.equal(public55.match.status,"CORRECTED");
  assert.equal(public55.match.homeScore,0);assert.equal(public55.match.awayScore,1);
  assert.equal((await career53.career(ref50,"all")).history.find(x=>x.matchId===m50.id)?.resultCorrected,true);
  await assert.rejects(()=>career53.newTicket(owner50,m50.id,true),{code:"REFEREE_PDF_FORBIDDEN"});
  console.log("Phase 55 PostgreSQL: production schema probe and final cross-role history verified.");
  const analytics56=await new DrizzleAdminAnalyticsRepository(db).snapshot(new Date(),30);
  assert.equal(analytics56.daily.length,30);
  assert.equal(analytics56.metrics.newUsers,analytics56.daily.reduce((n,d)=>n+d.newUsers,0));
  assert.equal(analytics56.metrics.confirmedBookings,analytics56.daily.reduce((n,d)=>n+d.confirmedBookings,0));
  assert.equal(analytics56.metrics.recordedVenuePaymentsAfn,analytics56.daily.reduce((n,d)=>n+d.recordedVenuePaymentsAfn,0));
  assert.ok(analytics56.totals.users>=analytics56.totals.activeAccounts);
  assert.equal(analytics56.period.timezone,"Asia/Kabul");
  assert.equal(analytics56.revenueScope,"RECORDED_VENUE_PAYMENTS_ONLY");
  console.log("Phase 56 PostgreSQL: coherent dashboard snapshot, daily totals, scopes and Kabul period verified.");
  const users57=new DrizzleAdminUsersRepository(db),auth57=new DrizzleAuthRepository(db);
  const admin57=await insertUser("admin57"),target57=await insertUser("target57");
  await q("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[admin57]);
  // Derived player labels and role filters must match live auth, even without a stored grant.
  for(const userId of [admin57,target57,player53,ref50,...managerIds]){
    const user=await auth57.getUserById(userId);assert.ok(user);
    const page=await users57.page(user.username!,1,25,"newest",{});
    const row=page.users.find(r=>r.id===userId);assert.ok(row);
    assert.deepEqual([...row.roles].sort(),[...user.roles].sort());
    assert.deepEqual([...(await users57.detail(userId))!.effectiveRoles].sort(),[...user.roles].sort());
    for(const role of user.roles.length?user.roles:["NORMAL_USER" as const]){
      const filtered=await users57.page(user.username!,1,25,"newest",{role});
      assert.ok(filtered.users.some(r=>r.id===userId));assert.ok(filtered.total>=1);
    }
  }
  await assert.rejects(()=>users57.setStatus(target57,admin57,"SUSPENDED","Not authorized",now()),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>users57.setStatus(admin57,admin57,"SUSPENDED","Self suspension",now()),{code:"ADMIN_SELF_SUSPEND"});
  const old57=new Date(Date.now()-60000);
  const refreshHash57=randomUUID();
  await auth57.createSession({userId:target57,refreshTokenHash:refreshHash57,expiresAt:new Date(Date.now()+86400000),expectedPasswordHash:"!CI_ONLY",authenticatedAt:old57});
  assert.equal((await users57.detail(target57))?.sessions.active,1);
  await users57.revokeSessions(admin57,target57,"CI revocation",now());
  assert.equal((await users57.detail(target57))?.sessions.active,0);
  assert.equal((await users57.detail(target57))?.sessions.total,1);
  await assert.rejects(()=>auth57.createSession({userId:target57,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+86400000),expectedPasswordHash:"!CI_ONLY",authenticatedAt:old57}),{code:"SESSION_REVOKED"});
  await users57.setStatus(admin57,target57,"SUSPENDED","CI suspension",now());
  await assert.rejects(()=>auth57.createSession({userId:target57,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+86400000)}),{code:"ACCOUNT_UNAVAILABLE"});
  await users57.setStatus(admin57,target57,"ACTIVE","CI restore",now());
  await users57.addNote(admin57,target57,"CI support note","CI reason",now());
  await q("insert into audit_logs(actor_user_id,action,target_type,target_id,metadata) values($1,'OTHER_ACTION','USER',$2,$3)",[admin57,target57,JSON.stringify({password:"do-not-expose",reason:"private foreign event"})]);
  const detail57=await users57.detail(target57);
  assert.ok(detail57?.activity.some(a=>a.action==="USER_NOTE_ADDED"&&a.metadata.note==="CI support note"));
  assert.deepEqual(detail57?.activity.find(a=>a.action==="OTHER_ACTION")?.metadata,{});
  const token57=new TokenService("qa-secret-at-least-32-characters-long","qa","qa");
  token57.setAdminRoleValidator(async()=>["PLAYER"]);
  const issued57=await token57.createAccessToken(target57,["TEAM_MANAGER","REFEREE"]);
  assert.deepEqual((await token57.verifyAccessToken(issued57.token)).roles,[]);
  await q("delete from user_roles where user_id=$1 and role='PLATFORM_ADMIN'",[admin57]);
  await assert.rejects(()=>users57.addNote(admin57,target57,"Blocked note","Revoked grant",now()),{code:"ADMIN_ACCESS_REVOKED"});
  console.log("Phase 57 PostgreSQL: role parity, private account details, suspension, session counts, stale login and admin authority passed.");
  // Phase 58: read-only operational integration and concurrent investigation protection.
  const ops58=new DrizzleAdminOperationsRepository(db);
  const admin58=await insertUser("admin58");
  await q("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[admin58]);
  const target58=cup49.id;
  const comp58=await ops58.detail("COMPETITION",target58);
  assert.ok(comp58);
  assert.equal(comp58.facts.find(f=>f.label==="Approved reports")?.value,"1");
  assert.ok(comp58.facts.some(f=>f.label==="Match lineups"));
  const team58=await ops58.detail("TEAM",m50.homeTeamId!);
  assert.ok(team58?.facts.some(f=>f.label==="Active members"));
  const ref58=await ops58.detail("REFEREE",ref50);
  assert.equal(ref58?.facts.find(f=>f.label==="Approved reports")?.value,"1");
  const page58=await ops58.list("COMPETITION",{page:1,pageSize:25,sort:"newest"});
  assert.ok(page58.items.length<=page58.total);
  await assert.rejects(()=>ops58.createCase(admin57,"COMPETITION",target58,"Denied","CI blocked",now()),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>ops58.createCase(admin58,"COMPETITION",randomUUID(),"Missing","CI blocked",now()),{code:"TARGET_NOT_FOUND"});
  const attempts58=await Promise.allSettled([1,2].map(()=>ops58.createCase(admin58,"COMPETITION",target58,"Review","CI case",now())));
  assert.equal(attempts58.filter(r=>r.status==="fulfilled").length,1);
  const case58=(await ops58.targetCases("COMPETITION",target58))[0]!;
  const edited58=await ops58.updateCase(admin58,case58.id,"UNDER_REVIEW","Review","CI edited",now(),case58.updatedAt);
  await assert.rejects(()=>ops58.updateCase(admin58,case58.id,"RESOLVED","Resolve","CI stale",now(),case58.updatedAt),{code:"CASE_STALE"});
  await assert.rejects(()=>ops58.updateCase(admin58,case58.id,"OPEN","Reopen","CI invalid",now(),edited58.updatedAt),{code:"CASE_INVALID_TRANSITION"});
  const resolved58=await ops58.updateCase(admin58,case58.id,"RESOLVED","Resolve","CI complete",now(),edited58.updatedAt);
  assert.ok(resolved58.closedAt);
  await assert.rejects(()=>ops58.updateCase(admin58,case58.id,"RESOLVED","Rewrite","CI immutable",now(),resolved58.updatedAt),{code:"CASE_CLOSED"});
  assert.equal((await one("select count(*)::int as n from audit_logs where target_id=$1 and action in ('ADMIN_CASE_OPENED','ADMIN_CASE_UPDATED')",[target58])).n,3);
  console.log("Phase 58 PostgreSQL: Groups E/F operations integration, current admin authority, duplicate case race, version conflict, transition and audit atomicity passed.");
  // Phase 59: real trust records, live privileges, private notes, history and version conflicts.
  const trust59=new AdminTrustService(db);
  const reporter59=await insertUser("report59"),other59=await insertUser("other59");
  const input59={targetType:"USER" as const,targetId:other59,category:"OTHER",description:"CI moderation report"};
  const reportRace59=await Promise.allSettled([trust59.submitReport(reporter59,input59),trust59.submitReport(reporter59,input59)]);
  assert.equal(reportRace59.filter(r=>r.status==="fulfilled").length,1);
  const my59=await trust59.myReports(reporter59,{page:1,pageSize:25});
  assert.equal(my59.total,1);assert.equal((await trust59.myReports(other59,{page:1,pageSize:25})).total,0);
  assert.ok(!("resolutionNote" in my59.items[0]!));assert.ok(!("reviewedByUserId" in my59.items[0]!));
  const report59=my59.items[0]!;
  await assert.rejects(()=>trust59.reviewReport(admin57,report59.id,"REVIEWING","Denied"),{code:"ADMIN_ACCESS_REVOKED"});
  const reviewed59=await trust59.reviewReport(admin58,report59.id,"REVIEWING","CI reviewed",report59.updatedAt.toISOString());
  await assert.rejects(()=>trust59.reviewReport(admin58,report59.id,"RESOLVED","Stale",report59.updatedAt.toISOString()),{code:"REPORT_STALE"});
  await trust59.reviewReport(admin58,report59.id,"RESOLVED","CI resolved",reviewed59.updatedAt.toISOString());
  await assert.rejects(()=>trust59.reviewReport(admin58,report59.id,"DISMISSED","Closed"),{code:"REPORT_CLOSED"});
  assert.equal((await trust59.myReports(reporter59,{page:1,pageSize:25})).items[0]?.status,"RESOLVED");
  const ticket59=await trust59.createTicket(reporter59,{category:"BOOKINGS",subject:"CI booking dispute",description:"CI test booking support"});
  await assert.rejects(()=>trust59.ticketDetail(ticket59.id,other59,false),{code:"TICKET_NOT_FOUND"});
  await assert.rejects(()=>trust59.replyTicket(other59,ticket59.id,"Forbidden reply"),{code:"TICKET_NOT_FOUND"});
  await assert.rejects(()=>trust59.updateTicket(admin57,ticket59.id,{status:"IN_PROGRESS",priority:"HIGH",assignedToUserId:null,note:"Denied"}),{code:"ADMIN_ACCESS_REVOKED"});
  const changed59=await trust59.updateTicket(admin58,ticket59.id,{status:"IN_PROGRESS",priority:"HIGH",assignedToUserId:admin58,note:"Private investigation",expectedUpdatedAt:ticket59.updatedAt.toISOString()});
  await assert.rejects(()=>trust59.updateTicket(admin58,ticket59.id,{status:"RESOLVED",priority:"HIGH",assignedToUserId:admin58,note:"Stale",expectedUpdatedAt:ticket59.updatedAt.toISOString()}),{code:"TICKET_STALE"});
  const waiting59=await trust59.updateTicket(admin58,ticket59.id,{status:"WAITING_FOR_USER",priority:"HIGH",assignedToUserId:admin58,note:"Await evidence",expectedUpdatedAt:changed59.updatedAt.toISOString()});
  await trust59.replyTicket(admin58,ticket59.id,"Public support response",true);
  await trust59.replyTicket(reporter59,ticket59.id,"CI user evidence");
  const user59=await trust59.ticketDetail(ticket59.id,reporter59,false);
  assert.equal(user59.ticket.status,"IN_PROGRESS");assert.equal(user59.ticket.assignedToUserId,null);
  assert.ok(user59.events.every(e=>e.visibility==="PUBLIC"));assert.ok(user59.events.some(e=>e.note==="Public support response"&&e.actorUserId===null));
  assert.ok((await trust59.ticketDetail(ticket59.id,admin58,true)).events.some(e=>e.note==="Private investigation"));
  await q("insert into support_ticket_events(ticket_id,actor_user_id,action,note,visibility,created_at) select $1,$2,'REPLY','CI history '||n,'PUBLIC',clock_timestamp()+n*interval '1 second' from generate_series(1,55)n",[ticket59.id,reporter59]);
  const newest59=await trust59.ticketDetail(ticket59.id,reporter59,false,1);
  const older59=await trust59.ticketDetail(ticket59.id,reporter59,false,2);
  assert.equal(newest59.events.length,50);assert.ok(newest59.hasOlderEvents);assert.ok(newest59.events.some(e=>e.note==="CI history 55"));assert.ok(!older59.hasOlderEvents);
  assert.equal(newest59.eventTotal,newest59.events.length+older59.events.length);
  const resolved59=await trust59.updateTicket(admin58,ticket59.id,{status:"RESOLVED",priority:"HIGH",assignedToUserId:admin58,note:"Resolved dispute",expectedUpdatedAt:user59.ticket.updatedAt.toISOString()});
  await trust59.updateTicket(admin58,ticket59.id,{status:"CLOSED",priority:"HIGH",assignedToUserId:admin58,note:"Closed dispute",expectedUpdatedAt:resolved59.updatedAt.toISOString()});
  await assert.rejects(()=>trust59.replyTicket(reporter59,ticket59.id,"Closed reply"),{code:"TICKET_CLOSED"});
  const tickets59=await trust59.tickets({page:1,pageSize:25,kind:"BOOKINGS",q:"CI booking dispute"},reporter59);
  assert.equal(tickets59.total,1);assert.equal(tickets59.items[0]?.assignedToUserId,null);
  await assert.rejects(()=>trust59.moderate(admin57,"USER",reporter59,"WARN","Denied"),{code:"ADMIN_ACCESS_REVOKED"});
  console.log("Phase 59 PostgreSQL: report privacy, live admin grants, stale edits, private notes, public replies, history pagination and closed disputes passed.");
  // Phase 60: actual concurrent renewals, entitlement boundaries and receipt replay.
  const billing60=new DrizzleCommercialRepository(db),directory60=new DrizzleSubscriptionDirectory(db);
  const owner60=await insertUser("owner60"),admin60=await insertUser("admin60");
  await q("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[admin60]);
  const now60=new Date("2027-01-31T12:00:00.000Z");
  assert.equal(addSubscriptionMonths(now60,1).toISOString(),"2027-02-28T12:00:00.000Z");
  assert.equal(addSubscriptionMonths(new Date("2028-01-31T12:00:00.000Z"),1).toISOString(),"2028-02-29T12:00:00.000Z");
  const venue60=await one("insert into venues(owner_user_id,name,public_phone,province,city,address,timezone,booking_mode,status,verification_status,setup_completed_at) values($1,$2,'0000000000','Kabul','Kabul','CI only','Asia/Kabul','INSTANT','SUSPENDED','VERIFIED',now()) returning id",[owner60,"CI lifecycle "+stamp]);
  const trialStart60=new Date("2027-01-01T12:00:00.000Z");
  await q("insert into venue_subscriptions(venue_id,status,trial_started_at,trial_ends_at) values($1,'TRIAL',$2,$3)",[venue60.id,trialStart60,now60]);
  const activate60=(actorUserId:string,providerReference:string)=>billing60.activateSubscription({actorUserId,venueId:venue60.id,months:1,amountAfn:1000,provider:"MANUAL",providerReference,note:"CI renewal",now:now60});
  await assert.rejects(()=>activate60(admin57,"deny-"+stamp),{code:"ADMIN_ACCESS_REVOKED"});
  await Promise.all([activate60(admin58,"venue60a-"+stamp),activate60(admin60,"venue60b-"+stamp)]);
  const paid60=await one("select status,active_until,trial_started_at from venue_subscriptions where venue_id=$1",[venue60.id]);
  assert.equal(paid60.active_until.toISOString(),"2027-03-28T12:00:00.000Z");
  assert.equal(paid60.trial_started_at.toISOString(),trialStart60.toISOString());
  assert.equal((await one("select status from venues where id=$1",[venue60.id])).status,"SUSPENDED");
  const receipts60=await q("select period_starts_at,period_ends_at from subscription_payments where venue_id=$1 order by period_starts_at",[venue60.id]);
  assert.equal(receipts60.length,2);assert.equal(receipts60[0].period_ends_at.toISOString(),receipts60[1].period_starts_at.toISOString());
  await assert.rejects(()=>billing60.extendTrial(admin60,venue60.id,24,"No overwrite",now60),{code:"PAID_SUBSCRIPTION_ACTIVE"});
  await assert.rejects(()=>activate60(admin60,"venue60a-"+stamp),{code:"PAYMENT_REFERENCE_EXISTS"});
  const role60={actorUserId:admin58,userId:owner60,role:"VENUE_OWNER" as const,monthlyPriceAfn:1000,months:1,paymentReference:"role60-"+stamp,now:now60};
  await assert.rejects(()=>auth57.activateRoleSubscription({...role60,paymentReference:"venue60a-"+stamp}),{code:"PAYMENT_REFERENCE_EXISTS"});
  await auth57.activateRoleSubscription(role60);
  const synced60=await one("select active_until,trial_started_at from venue_subscriptions where venue_id=$1",[venue60.id]);
  assert.equal(synced60.active_until.toISOString(),paid60.active_until.toISOString());
  assert.equal(synced60.trial_started_at.toISOString(),trialStart60.toISOString());
  await assert.rejects(()=>activate60(admin60,"role60-"+stamp),{code:"PAYMENT_REFERENCE_EXISTS"});
  await auth57.activateRoleSubscription({...role60,role:"TEAM_MANAGER",monthlyPriceAfn:300,paymentReference:"manager60-"+stamp});
  const slots60=new TeamSlotsService(db,()=>now60);
  const request60=await slots60.request(owner60,"extra60-"+stamp,null);
  const slot60=request60.slot.id;
  await assert.rejects(()=>slots60.activate(admin57,slot60,1,"extra60-"+stamp),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>slots60.activate(admin60,slot60,1,"role60-"+stamp),{code:"PAYMENT_REFERENCE_EXISTS"});
  const added60=await slots60.activate(admin60,slot60,1,"extra60-"+stamp);
  assert.equal(added60.slot.activeUntil,"2027-02-28T12:00:00.000Z");
  await assert.rejects(()=>slots60.activate(admin60,slot60,1,"repeat60-"+stamp),{code:"TEAM_SLOT_ACTIVE"});
  const expiry60=new Date("2027-02-28T12:00:00.000Z");
  const venuePage60=await directory60.page({kind:"VENUE",page:1,pageSize:10,q:venue60.id,status:"ACTIVE"},expiry60);
  assert.equal(venuePage60.total,1);
  const rolePage60=await directory60.page({kind:"PAID_ROLE",page:1,pageSize:10,q:owner60,status:"EXPIRED"},expiry60);
  assert.equal(rolePage60.total,2);
  const slotPage60=await directory60.page({kind:"EXTRA_TEAM",page:1,pageSize:10,q:slot60,status:"EXPIRED"},expiry60);
  assert.equal(slotPage60.total,1);
  const beyond60=await directory60.page({kind:"EXTRA_TEAM",page:2,pageSize:10,q:slot60},expiry60);
  assert.equal(beyond60.items.length,0);assert.equal(beyond60.total,1);
  await q("update venue_subscriptions set active_until=null where venue_id=$1",[venue60.id]);
  await assert.rejects(()=>activate60(admin60,"unlimited60-"+stamp),{code:"UNLIMITED_SUBSCRIPTION_ACTIVE"});
  console.log("Phase 60 PostgreSQL: serialized renewals, calendar months, preserved access, duplicate reference protection, paid roles, extra-team slots and effective-state pages passed.");
  const ledger61=new DrizzleAdminBillingRepository(db);
  const receipt61=await one("select id,amount_afn from subscription_payments where venue_id=$1 order by period_starts_at limit 1",[venue60.id]);
  const paidReceipt61=await one("select id,amount_afn from paid_entitlement_payments where provider_reference=$1",["extra60-"+stamp]);
  const review61={kind:"VENUE" as const,verifiedAmountAfn:900,evidenceReference:"CI external receipt",reason:"Compared external evidence",expectedReviewId:null};
  await assert.rejects(()=>ledger61.reconcile(admin57,receipt61.id,review61,now60),{code:"ADMIN_ACCESS_REVOKED"});
  const race61=await Promise.allSettled([ledger61.reconcile(admin58,receipt61.id,review61,now60),ledger61.reconcile(admin60,receipt61.id,review61,now60)]);
  assert.equal(race61.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(race61.filter(r=>r.status==="rejected"&&r.reason?.code==="RECONCILIATION_STALE").length,1);
  const mismatch61=await ledger61.report({page:1,pageSize:10,q:receipt61.id,reconciliation:"DISCREPANCY"},now60);
  assert.equal(mismatch61.receipts.total,1);
  assert.equal(mismatch61.receipts.items[0]?.reconciliation?.verifiedAmountAfn,900);
  const prior61=mismatch61.receipts.items[0]!.reconciliation!.reviewId;
  const corrected61=await ledger61.reconcile(admin60,receipt61.id,{...review61,verifiedAmountAfn:1000,expectedReviewId:prior61},now60);
  assert.equal(corrected61.state,"MATCHED");
  await assert.rejects(()=>ledger61.reconcile(admin60,receipt61.id,review61,now60),{code:"RECONCILIATION_STALE"});
  await assert.rejects(()=>ledger61.reconcile(admin60,paidReceipt61.id,review61,now60),{code:"PAYMENT_NOT_FOUND"});
  await ledger61.reconcile(admin60,paidReceipt61.id,{...review61,kind:"EXTRA_TEAM",verifiedAmountAfn:200},now60);
  const report61=await ledger61.report({page:1,pageSize:10,q:paidReceipt61.id},now60);
  assert.equal(report61.receipts.items[0]?.reconciliation?.state,"DISCREPANCY");
  assert.ok(report61.summary.reconciliation!.discrepancyCount>=1);
  assert.equal((await one("select amount_afn from subscription_payments where id=$1",[receipt61.id])).amount_afn,1000);
  assert.equal((await one("select count(*)::int as n from audit_logs where target_id=$1 and action='BILLING_RECEIPT_RECONCILED'",[receipt61.id])).n,2);
  await q("update venues set name=$2 where id=$1",[venue60.id,'=CI formula test']);
  const csv61=await ledger61.csv({page:1,pageSize:10,q:receipt61.id,from:"2027-01-31",to:"2027-01-31"});
  assert.ok(csv61.includes("'=CI formula test"));assert.ok(csv61.includes("MATCHED"));assert.equal(csv61.split("\r\n").length,3);
  assert.ok(!csv61.includes("CI external receipt"));
  await assert.rejects(()=>ledger61.csv({page:1,pageSize:10}),{code:"BILLING_EXPORT_PERIOD_REQUIRED"});
  await assert.rejects(()=>billing60.voidPayment(admin57,receipt61.id,"Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  await billing60.voidPayment(admin60,receipt61.id,"CI correction",now60);
  await assert.rejects(()=>ledger61.reconcile(admin60,receipt61.id,{...review61,expectedReviewId:corrected61.reviewId},now60),{code:"PAYMENT_ALREADY_VOIDED"});
  await assert.rejects(()=>ledger61.voidPaidReceipt(admin57,paidReceipt61.id,"Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  await ledger61.voidPaidReceipt(admin60,paidReceipt61.id,"CI correction",now60);
  assert.equal((await one("select active_until from venue_subscriptions where venue_id=$1",[venue60.id])).active_until,null);
  assert.equal((await one("select status from team_extra_subscriptions where id=$1",[slot60])).status,"ACTIVE");
  console.log("Phase 61 PostgreSQL: reconciliation races, immutable receipt amounts, filtered financial snapshots, CSV safety, live admin checks and entitlement-preserving voids passed.");
  // Phase 62: isolated future test window, including Kabul midnight and partial today.
  const actor62=await insertUser("activity62"),previous62=await insertUser("previous62"),future62=await insertUser("future62");
  await q("update users set created_at=$2,email_verified_at=$2 where id=$1",[actor62,"2027-01-24T19:30:00Z"]);
  await q("update users set created_at=$2,email_verified_at=$2 where id=$1",[previous62,"2027-01-24T19:29:59Z"]);
  await q("update users set created_at=$2,email_verified_at=$2 where id=$1",[future62,"2027-01-31T12:01:00Z"]);
  const post62=await one("insert into social_posts(entity_type,entity_id,created_by_user_id,body,visibility,status,created_at,published_at) values('USER',$1,$1,'CI public','PUBLIC','PUBLISHED',$2,$2) returning id",[actor62,"2027-01-30T20:00:00Z"]);
  await q("insert into social_posts(entity_type,entity_id,created_by_user_id,body,visibility,status,created_at,published_at) values('USER',$1,$1,'CI private','PRIVATE','PUBLISHED',$2,$2)",[future62,"2027-01-30T20:00:00Z"]);
  await q("insert into social_post_likes(post_id,user_id,created_at) values($1,$2,$3)",[post62.id,actor62,"2027-01-31T10:00:00Z"]);
  await q("insert into social_post_comments(post_id,user_id,body,created_at,hidden_at) values($1,$2,'CI hidden',$3,$3)",[post62.id,future62,"2027-01-31T10:00:00Z"]);
  await q("insert into social_follows(user_id,entity_type,entity_id,created_at) values($1,'USER',$2,$3)",[actor62,previous62,"2027-01-31T10:00:00Z"]);
  // Actual attendance events: latest revision wins, unrecorded outcomes stay unknown.
  const booking62=await one("insert into bookings(venue_id,area_id,player_user_id,created_by_user_id,source,status,starts_at,ends_at,price_afn,cancellation_policy_snapshot,created_at) values($1,$2,$3,$3,'ONLINE','CONFIRMED','2027-01-29T08:00:00Z','2027-01-29T09:00:00Z',500,'CI policy','2027-01-29T07:00:00Z') returning id",[venue.id,area50.id,actor62]);
  await q("insert into booking_attendance_events(booking_id,revision,actor_user_id,action,previous_state,state,recorded_at) values($1,1,$2,'CHECK_IN','UNKNOWN','CHECKED_IN','2027-01-29T08:00:00Z'),($1,2,$2,'COMPLETE','CHECKED_IN','COMPLETED','2027-01-29T09:00:00Z')",[booking62.id,admin60]);
  await q("insert into bookings(venue_id,area_id,player_user_id,created_by_user_id,source,status,starts_at,ends_at,price_afn,cancellation_policy_snapshot,created_at) values($1,$2,$3,$3,'ONLINE','CONFIRMED','2027-01-30T08:00:00Z','2027-01-30T09:00:00Z',500,'CI policy','2027-01-30T07:00:00Z')",[venue.id,area50.id,actor62]);
  const snap62=await new DrizzleAdminAnalyticsRepository(db).snapshot(now60,7);
  const b62=snap62.business!;
  assert.equal(snap62.period.from,"2027-01-25");assert.equal(b62.previousPeriod.from,"2027-01-18");assert.equal(b62.previousPeriod.to,"2027-01-24");
  assert.equal(b62.current.newUsers,1);assert.equal(b62.previous.newUsers,1);
  assert.equal(b62.current.newVerifiedUsers,1);
  assert.equal(b62.current.posts,1);assert.equal(b62.current.likes,1);assert.equal(b62.current.comments,0);assert.equal(b62.current.follows,1);assert.equal(b62.current.engagedUsers,1);
  assert.equal(b62.current.venueRevenueAfn,1000);assert.equal(b62.current.roleRevenueAfn,1300);assert.equal(b62.current.extraTeamRevenueAfn,0);assert.equal(b62.current.recordedRevenueAfn,2300);assert.equal(b62.current.voidedReceiptsAfn,1300);
  assert.equal(b62.daily.length,7);assert.equal(b62.daily.reduce((n,d)=>n+d.recordedRevenueAfn,0),2300);assert.equal(b62.daily.reduce((n,d)=>n+d.engagementActions,0),5);
  assert.equal(b62.current.newBookings,2);assert.equal(b62.current.onlineBookings,2);assert.equal(b62.attendance.completed,1);assert.equal(b62.attendance.unknown,1);assert.equal(b62.attendance.checkedIn,0);
  assert.equal(b62.current.newBookings,b62.current.confirmedBookings+b62.current.cancelledBookings+b62.current.pendingBookings);
  assert.ok(!JSON.stringify(b62).includes(actor62));assert.ok(!JSON.stringify(b62).includes("CI private"));
  console.log("Phase 62 PostgreSQL: Kabul windows, partial-day cutoff, all receipt sources, void exclusion, unique engagement, private content exclusion and daily totals passed.");
  // Phase 63: remaining legacy administrative mutations must recheck live authority.
  await assert.rejects(()=>billing60.applyVenueAction(admin57,venue60.id,"RESTORE","Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>billing60.addSupportNote(admin57,"VENUE",venue60.id,"Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>billing60.unpublishPost(admin57,randomUUID(),"Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  await assert.rejects(()=>billing60.closePromotion(admin57,randomUUID(),"Denied",now60),{code:"ADMIN_ACCESS_REVOKED"});
  const current63=await billing60.getSettings();
  const settings63={monthlyPriceAfn:current63?.monthlyPriceAfn??1000,annualPriceAfn:current63?.annualPriceAfn??12000,trialDurationHours:current63?.trialDurationHours??72,featureFlags:{...current63?.featureFlags,ci63:true},notificationTemplates:current63?.notificationTemplates??{},reason:"CI integration test only",expectedUpdatedAt:current63?.updatedAt.toISOString()??new Date(0).toISOString()};
  await assert.rejects(()=>billing60.updateSettings(admin57,settings63,now60),{code:"ADMIN_ACCESS_REVOKED"});
  await billing60.updateSettings(admin60,settings63,now60);
  await assert.rejects(()=>billing60.updateSettings(admin60,settings63,now60),{code:"SETTINGS_STALE"});
  await assert.rejects(()=>billing60.addSupportNote(admin60,"USER",randomUUID(),"Missing target",now60),{code:"TARGET_NOT_FOUND"});
  await billing60.addSupportNote(admin60,"VENUE",venue60.id,"CI private note",now60);
  const note63=await billing60.auditPage({page:1,pageSize:10,action:"SUPPORT_NOTE_ADDED",q:venue60.id});
  assert.equal(note63.total,1);assert.ok(!JSON.stringify(note63).includes("CI private note"));
  await billing60.applyVenueAction(admin60,venue60.id,"RESTORE","CI restore",now60);
  assert.equal((await one("select status from venues where id=$1",[venue60.id])).status,"ACTIVE");
  await assert.rejects(()=>billing60.applyVenueAction(admin60,venue60.id,"RESTORE","Duplicate",now60),{code:"VENUE_ACTION_NO_CHANGE"});
  console.log("Phase 63 PostgreSQL: live legacy admin authority, atomic settings versioning, redacted support audit and safe venue restoration passed.");
  // Phase 65: one shared allocation path, private report visibility and session-bound push.
  const manager65=await insertUser("mgr65"),actor65=await insertUser("actor65"),other65=await insertUser("other65");
  await q("update users set phone_e164='+93799706565' where id=$1",[manager65]);
  const managerName65=(await one("select username from users where id=$1",[manager65])).username;
  await q("insert into role_subscriptions(user_id,role,status,monthly_price_afn,active_until) values($1,'TEAM_MANAGER','ACTIVE',300,$2)",[manager65,"2028-01-01T00:00:00Z"]);
  const teamRepo65=new DrizzleTeamRepository(db),manual65=new ManualTeamService(db,()=>now60);
  const base65=await teamRepo65.createTeam({name:"CI base 65",city:"Kabul",managerUserId:manager65,logoUrl:null,privacy:"PUBLIC",now:now60});
  const offline65=await one("insert into teams(name,city,manager_user_id,offline_venue_id,status,privacy,created_at) values('CI older offline','Kabul',$1,$2,'ACTIVE','PRIVATE','2026-01-01') returning id",[owner,venue.id]);
  const claim65={username:managerName65,phone:"0799706565"};
  await assert.rejects(()=>manual65.assign(admin60,offline65.id,claim65),{code:"TEAM_ADDITIONAL_SUBSCRIPTION_REQUIRED"});
  const extra65=await one("insert into team_extra_subscriptions(user_id,status,monthly_price_afn,active_until) values($1,'ACTIVE',300,'2028-01-01') returning id",[manager65]);
  const claims65=await Promise.allSettled([manual65.assign(admin60,offline65.id,claim65),teamRepo65.createTeam({name:"CI competitor 65",city:"Kabul",managerUserId:manager65,logoUrl:null,privacy:"PUBLIC",now:now60})]);
  assert.equal(claims65.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(claims65.filter(x=>x.status==="rejected"&&x.reason?.code==="TEAM_ADDITIONAL_SUBSCRIPTION_REQUIRED").length,1);
  assert.equal((await one("select count(*)::int as n from teams where manager_user_id=$1 and status='ACTIVE'",[manager65])).n,2);
  assert.ok((await one("select team_id from team_extra_subscriptions where id=$1",[extra65.id])).team_id);
  assert.equal((await one("select count(*)::int as n from team_extra_subscriptions where team_id=$1",[base65.id])).n,0);
  const private65=await one("insert into social_posts(entity_type,entity_id,created_by_user_id,body,visibility,status) values('USER',$1,$1,'CI private','PRIVATE','PUBLISHED') returning id",[actor65]);
  const followers65=await one("insert into social_posts(entity_type,entity_id,created_by_user_id,body,visibility,status) values('USER',$1,$1,'CI followers','FOLLOWERS','PUBLISHED') returning id",[actor65]);
  const report65=(id:string)=>({targetType:"POST" as const,targetId:id,category:"OTHER",description:"CI report"});
  for(const id of [private65.id,followers65.id,randomUUID()])await assert.rejects(()=>trust59.submitReport(other65,report65(id)),{code:"TARGET_NOT_FOUND"});
  await q("insert into social_follows(user_id,entity_type,entity_id) values($1,'USER',$2)",[other65,actor65]);
  await trust59.submitReport(other65,report65(followers65.id));
  const auth65=new DrizzleAuthRepository(db),notify65=new DrizzleNotificationRepository(db),push65=new DrizzlePushDeliveryStore(db);
  const expiry65=new Date(Date.now()+86400000);
  const sess65=await auth65.createSession({userId:actor65,refreshTokenHash:"phase65a-"+stamp,expiresAt:expiry65});
  const sess65b=await auth65.createSession({userId:other65,refreshTokenHash:"phase65b-"+stamp,expiresAt:expiry65});
  await q("update sessions set created_at=now()-interval '1 minute' where id=$1",[sess65.id]);
  const pushToken65="ExponentPushToken[phase65-"+stamp+"]";
  const pushInput65={expoPushToken:pushToken65,platform:"ANDROID" as const};
  await notify65.registerDevice(actor65,pushInput65,new Date(),sess65.id);
  assert.deepEqual(await push65.eligibleTokens(actor65),[pushToken65]);
  await notify65.registerDevice(other65,pushInput65,new Date(),sess65b.id);
  await assert.rejects(()=>notify65.registerDevice(actor65,pushInput65,new Date(),sess65.id),{code:"PUSH_DEVICE_SUPERSEDED"});
  await notify65.unregisterDevice(actor65,pushToken65,sess65.id);
  assert.deepEqual(await push65.eligibleTokens(other65),[pushToken65]);assert.deepEqual(await push65.eligibleTokens(actor65),[]);
  await auth65.revokeSessionById(other65,sess65b.id);
  assert.equal(await auth65.isSessionActive(other65,sess65b.id),false);assert.equal(await auth65.isSessionActive(actor65,sess65.id),true);
  assert.deepEqual(await push65.eligibleTokens(other65),[]);
  await assert.rejects(()=>notify65.registerDevice(other65,pushInput65,new Date(),sess65b.id),{code:"SESSION_REVOKED"});
  console.log("Phase 65 PostgreSQL: atomic shared team capacity, private report visibility, session-bound push registration and single-session revocation passed.");
  // Phase 66: compare real statements and outputs on the same disposable database.
  const snapshot66=async(userId:string,sessionId?:string)=>{
    measuredQueries=[];const value=await auth65.accessSnapshot(userId,sessionId);const queries=measuredQueries;measuredQueries=null;
    assert.equal(queries.length,1);assert.ok(!queries[0]!.query.includes("password_hash"));assert.ok(!queries[0]!.query.includes("email_normalized"));
    return value;
  };
  const token66=new TokenService("phase66-test-secret-that-is-long-enough","phase66","mobile");
  let reads66=0;
  token66.setSnapshotValidator(async(id,sid)=>{reads66++;return snapshot66(id,sid);});
  const session66=await auth65.createSession({userId:admin60,refreshTokenHash:"phase66-"+stamp,expiresAt:expiry65});
  const adminToken66=(await token66.createAccessToken(admin60,["PLATFORM_ADMIN"],session66.id)).token;
  assert.deepEqual((await token66.verifyAccessToken(adminToken66)).roles,["PLATFORM_ADMIN"]);assert.equal(reads66,1);
  await q("delete from user_roles where user_id=$1 and role='PLATFORM_ADMIN'",[admin60]);
  await assert.rejects(()=>token66.verifyAccessToken(adminToken66),{code:"ADMIN_ACCESS_REVOKED"});assert.equal(reads66,2);
  await q("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[admin60]);
  await q("update users set status='SUSPENDED' where id=$1",[admin60]);
  await assert.rejects(()=>token66.verifyAccessToken(adminToken66),{code:"ACCOUNT_SUSPENDED"});
  await q("update users set status='ACTIVE' where id=$1",[admin60]);
  await auth65.revokeSessionById(admin60,session66.id);
  await assert.rejects(()=>token66.verifyAccessToken(adminToken66),{code:"SESSION_REVOKED"});
  assert.equal((await snapshot66(actor65,sess65b.id)).sessionActive,false);
  assert.equal((await snapshot66(actor65,sess65.id)).sessionActive,true);
  assert.equal((await snapshot66(randomUUID())).status,null);
  // Extra realistic synthetic social events; no production customer data.
  await q("insert into social_posts(entity_type,entity_id,created_by_user_id,body,visibility,status,created_at,published_at) select 'USER',$1,$1,'CI perf fixture','PUBLIC','PUBLISHED',t,t from generate_series('2026-02-01T00:00:00Z'::timestamptz,'2027-01-30T00:00:00Z'::timestamptz,interval '3 hours') t",[actor65]);
  const oldAnalytics66=new Phase65Analytics(db),newAnalytics66=new DrizzleAdminAnalyticsRepository(db);
  const normalized=(x:Awaited<ReturnType<typeof newAnalytics66.snapshot>>)=>({...x,roleGrants:[...x.roleGrants].sort((a,b)=>a.role.localeCompare(b.role)),topProvinces:[...x.topProvinces].sort((a,b)=>a.province.localeCompare(b.province))});
  async function measured66(repository:{snapshot:typeof newAnalytics66.snapshot},days:7|30|90|365){
    measuredQueries=[];const t=performance.now();const value=await repository.snapshot(now60,days);const elapsed=performance.now()-t;
    const queries=measuredQueries;measuredQueries=null;
    const reads=queries.filter(x=>/^\s*(select|with)\b/i.test(x.query));return {value,elapsed,reads};
  }
  for(const days of [7,30,90,365] as const){
    // Warm both paths, then alternate order to reduce ordering/cache bias.
    await oldAnalytics66.snapshot(now60,days);await newAnalytics66.snapshot(now60,days);
    const oldTimes:number[]=[],newTimes:number[]=[];
    let planCount=0;
    for(let trial=0;trial<3;trial++){
      const first=await measured66(trial%2?newAnalytics66:oldAnalytics66,days),second=await measured66(trial%2?oldAnalytics66:newAnalytics66,days);
      const old=trial%2?second:first,updated=trial%2?first:second;
      assert.deepEqual(normalized(updated.value),normalized(old.value));
      assert.equal(old.reads.length,23);assert.equal(updated.reads.length,3);
      oldTimes.push(old.elapsed);newTimes.push(updated.elapsed);
      if(days===365&&trial===0){
        for(const statement of updated.reads){
          const plan=await pool.query("EXPLAIN (FORMAT JSON) "+statement.query,statement.params);
          assert.ok(plan.rows.length);planCount++;
        }
      }
    }
    const median=(values:number[])=>Math.round([...values].sort((a,b)=>a-b)[1]!*100)/100;
    console.log("Phase 66 benchmark "+JSON.stringify({days,baselineQueries:23,updatedQueries:3,baselineMedianMs:median(oldTimes),updatedMedianMs:median(newTimes),explainPlans:planCount,scope:"disposable PostgreSQL synthetic dataset, three warmed runs"}));
  }
  console.log("Phase 66 PostgreSQL: live authorization in one query, immediate revocation, cross-session rejection, analytics parity across all four periods, query budgets and EXPLAIN verified.");
  // Phase 66: real live authorization and independent legacy aggregation parity.
  const snapshot66=await auth65.accessSnapshot(actor65,sess65.id);
  assert.equal(snapshot66.status,"ACTIVE");assert.equal(snapshot66.sessionActive,true);
  assert.equal((await auth65.accessSnapshot(actor65,sess65b.id)).sessionActive,false);
  assert.equal((await auth65.accessSnapshot(other65,sess65b.id)).sessionActive,false);
  assert.equal((await auth65.accessSnapshot(randomUUID(),sess65.id)).status,null);
  const t66=new TokenService("qa-secret-at-least-32-characters-long","qa","qa");
  let calls66=0;t66.setSnapshotValidator(async(id,sid)=>{calls66++;return auth65.accessSnapshot(id,sid);});
  const normal66=await t66.createAccessToken(actor65,[],sess65.id);
  assert.deepEqual((await t66.verifyAccessToken(normal66.token)).roles,[]);
  assert.equal(calls66,1);
  await q("insert into user_roles(user_id,role) values($1,'PLATFORM_ADMIN')",[actor65]);
  assert.deepEqual((await t66.verifyAccessToken(normal66.token)).roles,[]);
  const admin66=await t66.createAccessToken(actor65,["PLATFORM_ADMIN"],sess65.id);
  assert.deepEqual((await t66.verifyAccessToken(admin66.token)).roles,["PLATFORM_ADMIN"]);
  await q("delete from user_roles where user_id=$1 and role='PLATFORM_ADMIN'",[actor65]);
  await assert.rejects(()=>t66.verifyAccessToken(admin66.token),{code:"ADMIN_ACCESS_REVOKED"});
  await auth65.revokeSessionById(actor65,sess65.id);
  await assert.rejects(()=>t66.verifyAccessToken(normal66.token),{code:"SESSION_REVOKED"});
  assert.equal(calls66,5);
  const at66=new Date(),s66=await new DrizzleAdminAnalyticsRepository(db).snapshot(at66,30);
  const counts66=await one("select count(*)::int as total,count(*) filter(where status='ACTIVE')::int as active from users");
  assert.equal(s66.totals.users,counts66.total);assert.equal(s66.totals.activeAccounts,counts66.active);
  const bounds66=[s66.period.from+"T00:00:00+04:30",s66.period.to+"T00:00:00+04:30"];
  const b66=await one("select count(*)::int as n,coalesce(sum(price_afn),0)::int as gmv from bookings where status='CONFIRMED' and starts_at >= $1::timestamptz and starts_at < $2::timestamptz+interval '1 day'",bounds66);
  assert.equal(s66.metrics.confirmedBookings,b66.n);assert.equal(s66.metrics.bookingGmvAfn,b66.gmv);
  const p66=await one("select count(*)::int as n,coalesce(sum(amount_afn),0)::int as total from subscription_payments where status='RECORDED' and created_at >= $1::timestamptz and created_at < $2::timestamptz+interval '1 day'",bounds66);
  assert.equal(s66.metrics.recordedVenuePaymentsCount,p66.n);assert.equal(s66.metrics.recordedVenuePaymentsAfn,p66.total);
  console.log("Phase 66 PostgreSQL: live authorization projection, fresh revocation checks and independent analytics parity passed.");
  console.log("Phase 7 PostgreSQL passed: last-slot race, atomic limit reduction, private photo isolation, manager inclusion, fee redaction.");
}finally{
  await pool.end();
}
