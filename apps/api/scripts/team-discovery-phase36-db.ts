import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDatabase} from "@leaguekick/database";
import {teamDiscoveryQuerySchema} from "@leaguekick/contracts";
import {DrizzleTeamRepository} from "../src/modules/team/team.repository.js";
const url=process.env.DATABASE_URL??"",parsed=url?new URL(url):null;
if(process.env.CI!=="true"||parsed?.pathname!=="/futsal_ci"||!["127.0.0.1","localhost"].includes(parsed?.hostname))throw Error("Disposable CI only");
const {db,pool}=createDatabase(url);
const one=async(s:string,p:unknown[]=[]) => (await pool.query(s,p)).rows[0];
const stamp=randomUUID().slice(0,10);
const user=async(n:string)=>(await one("insert into users(display_name,username,username_normalized,password_hash,preferred_language) values($1,$1,$1,'CI_ONLY','en') returning id",["qa36"+n+stamp])).id as string;
try{
 const [manager,a,b]=await Promise.all([user("manager"),user("a"),user("b")]);
 const create=async(n:string,province:string,status="ACTIVE")=>{
 const id=(await one("insert into teams(name,city,manager_user_id,status) values($1,'Kabul',$2,$3) returning id",[stamp+n,manager,status])).id as string;
 await pool.query("insert into team_manager_profiles(team_id,province,allow_join_requests) values($1,$2,$3)",[id,province,n!==" B"]);return id;
 };
 const first=await create(" A%_","Kabul"),second=await create(" B","Kabul"),third=await create(" C","Herat");
 await create(" Hidden","Kabul","ARCHIVED");
 await pool.query("insert into team_memberships(team_id,user_id,role) values($1,$2,'PLAYER')",[first,a]);
 await pool.query("insert into social_follows(user_id,entity_type,entity_id) values($1,'TEAM',$2)",[a,second]);
 await pool.query("insert into team_join_requests(team_id,requester_user_id) values($1,$2)",[third,a]);
 const repo=new DrizzleTeamRepository(db),query=(x:Record<string,unknown>={})=>teamDiscoveryQuerySchema.parse({q:stamp,searchBy:"name",sort:"alphabetical",...x});
 const p1=await repo.discoverTeams(a,query({limit:2})),p2=await repo.discoverTeams(a,query({limit:2,page:2}));
 assert.equal(p1.total,3);assert.equal(p1.hasMore,true);assert.equal(p2.hasMore,false);
 assert.deepEqual([...p1.teams,...p2.teams].map(t=>t.id),[first,second,third]);
 assert.equal(p1.teams[0]?.myMembershipRole,"PLAYER");assert.equal(p1.teams[1]?.allowJoinRequests,false);
 assert.equal(p2.teams[0]?.joinRequestStatus,"PENDING");
 const other=await repo.discoverTeams(b,query());assert.ok(other.teams.every(t=>t.myMembershipRole===null&&t.joinRequestStatus===null));
 assert.deepEqual((await repo.discoverTeams(a,query({scope:"mine"}))).teams.map(t=>t.id),[first]);
 assert.deepEqual((await repo.discoverTeams(a,query({scope:"following"}))).teams.map(t=>t.id),[second]);
 assert.equal((await repo.discoverTeams(b,query({scope:"following"}))).total,0);
 assert.equal((await repo.discoverTeams(a,query({province:"Kabul"}))).total,2);
 assert.deepEqual((await repo.discoverTeams(a,query({q:stamp+" A%_"}))).teams.map(t=>t.id),[first]);
 assert.equal((await repo.discoverTeams(a,query({q:stamp+" A_"}))).total,0);
 assert.equal((await repo.discoverTeams(a,query({scope:"popular"}))).teams[0]?.id,second);
 console.log("Phase 36 PostgreSQL passed: snapshot paging, literal name search, province, scopes, popularity, pending membership privacy and inactive exclusion.");
}finally{await pool.end();}
