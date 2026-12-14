import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {canonicalReadPath,cacheAge,rememberBounded,touchCacheEntry,CACHE_LIMITS} from "../../apps/mobile/src/lib/api-cache-core.ts";
const source=readFileSync(new URL("../../apps/mobile/src/lib/api-cache.ts",import.meta.url),"utf8");
const coreUrl=new URL("../../apps/mobile/src/lib/api-cache-core.ts",import.meta.url).href;
let instance=0;
async function adapter(){
 const mock=`export const disk=new Map(); const AsyncStorage={async getAllKeys(){return [...disk.keys()];},async getItem(k){return disk.get(k)??null;},async setItem(k,v){disk.set(k,v);},async removeItem(k){disk.delete(k);},async multiRemove(keys){for(const k of keys)disk.delete(k);}};`;
 const s=source.replace('import AsyncStorage from "@react-native-async-storage/async-storage";',mock).replace('"./api-cache-core"',JSON.stringify(coreUrl));
 return import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(s)+"\n// instance "+(++instance)).toString("base64"));
}
const venues="/api/v1/venues",live="/api/v1/venues/abc/availability";
test("canonical distinct keys preserve repeated/malformed query semantics",()=>{
 assert.equal(canonicalReadPath(venues+"?q=Kabul&page=1"),venues+"?page=1&q=Kabul");
 assert.equal(canonicalReadPath(venues+"?q=b&q=a"),venues+"?q=b&q=a");
 assert.equal(canonicalReadPath(venues+"?q=b&%71=a"),venues+"?q=b&%71=a");
 assert.equal(canonicalReadPath(venues+"?%xx=x&a=2"),venues+"?%xx=x&a=2");
 assert.equal(cacheAge({cachedAt:500},400),Infinity);
});
test("bounded LRU respects count, byte budget and oversized entries",()=>{
 const map=new Map(),limits={memoryEntries:2,memoryBytes:300,entryBytes:200};
 for(const k of ["a","b"])assert.equal(rememberBounded(map,k,{value:k,cachedAt:1},limits),true);
 touchCacheEntry(map,"a");rememberBounded(map,"c",{value:"c",cachedAt:1},limits);
 assert.deepEqual([...map.keys()],["a","c"]);
 assert.equal(rememberBounded(map,"huge",{value:"x".repeat(500),cachedAt:1},limits),false);
 const tight=new Map();rememberBounded(tight,"a",{value:"x".repeat(30),cachedAt:1},{...limits,memoryBytes:200});rememberBounded(tight,"b",{value:"x".repeat(30),cachedAt:1},{...limits,memoryBytes:200});assert.deepEqual([...tight.keys()],["b"]);
});
test("real adapter deduplicates equivalent GETs, serves fresh snapshots, and forces refresh",async()=>{
 const a=await adapter();let calls=0,release;
 const load=()=>{calls++;return new Promise(r=>{release=r;});};
 const first=a.cachedApiRead(venues+"?q=Kabul&page=1",undefined,load);
 const second=a.cachedApiRead(venues+"?page=1&q=Kabul",undefined,load);
 while(!release)await new Promise(r=>setImmediate(r));release({id:1});
 assert.deepEqual(await first,{id:1});assert.deepEqual(await second,{id:1});assert.equal(calls,1);
 assert.equal(a.getApiReadSnapshot(venues+"?q=Kabul&page=1").fresh,true);
 assert.deepEqual(await a.cachedApiRead(venues+"?page=1&q=Kabul",undefined,()=>{throw Error("must not fetch");}),{id:1});
 assert.deepEqual(await a.cachedApiRead(venues+"?q=Kabul&page=1",undefined,async()=>({id:2}),{force:true}),{id:2});
 assert.equal(a.getApiReadSnapshot(venues+"?page=1&q=Kabul").value.id,2);
});
test("live and sensitive endpoints never cache or expose snapshots",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","t");
 for(const path of [live,"/api/v1/auth/me","/api/v1/admin/users","/api/v1/owner/bookings/pending","/api/v1/teams/mine","/api/v1/players/a","/api/v1/competitions/a","/api/v1/player-dashboard/overview","/api/v1/bookings/me","/api/v1/notifications","/api/v1/social/feed"]){
  let calls=0;const load=async()=>++calls;
  assert.equal(a.apiReadPolicy(path,"t"),null,path);
  assert.equal(await a.cachedApiRead(path,"t",load),1);assert.equal(await a.cachedApiRead(path,"t",load),2);
  assert.equal(a.getApiReadSnapshot(path,"t"),null);
 }
});
test("private read scopes cannot leak, and mutation cancels superseded reads",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","t");await a.cachedApiRead(venues,"t",async()=>({private:"u"}));
 assert.equal(a.getApiReadSnapshot(venues,"t").value.private,"u");
 assert.equal(a.getApiReadSnapshot(venues,"other"),null);assert.equal(a.getApiReadSnapshot(venues),null);
 let resolve;const pending=a.cachedApiRead(venues,"t",()=>new Promise(r=>{resolve=r;}),{force:true});
 while(!resolve)await new Promise(r=>setImmediate(r));await a.invalidateApiCacheAfterMutation("/api/v1/teams/x","t");resolve({old:true});
 await assert.rejects(pending,{code:"REQUEST_CANCELLED"});assert.equal(a.getApiReadSnapshot(venues,"t"),null);
 a.setApiCacheUserScope("v","new");assert.equal(a.getApiReadSnapshot(venues,"t"),null);assert.equal(a.getApiReadSnapshot(venues,"new"),null);
 await a.clearActiveUserApiCache();assert.equal(a.getApiReadSnapshot(venues,"new"),null);
});
test("public stale fallback is network-only and private stale reads never surface",async()=>{
 const a=await adapter();const real=Date.now;let now=1_000_000;Date.now=()=>now;
 try{
  await a.cachedApiRead(venues,undefined,async()=>({id:1}));now+=6*60_000;
  assert.equal(a.getApiReadSnapshot(venues).fresh,false);
  assert.deepEqual(await a.cachedApiRead(venues,undefined,async()=>{throw {code:"NETWORK_ERROR"};}),{id:1});
  await assert.rejects(a.cachedApiRead(venues,undefined,async()=>{throw {code:"FORBIDDEN"};}),{code:"FORBIDDEN"});
  now+=CACHE_LIMITS.maxStaleMs;assert.equal(a.getApiReadSnapshot(venues),null);
  a.setApiCacheUserScope("u","t");await a.cachedApiRead(venues,"t",async()=>1);now+=6*60_000;
  assert.equal(a.getApiReadSnapshot(venues,"t"),null);
  await assert.rejects(a.cachedApiRead(venues,"t",async()=>{throw {code:"TIMEOUT"};}),{code:"TIMEOUT"});
 }finally{Date.now=real;}
});
test("synchronous rejection releases flight, large response works without retention, and public persistence is bounded",async()=>{
 const a=await adapter();await assert.rejects(a.cachedApiRead(venues,undefined,()=>{throw Error("boom");}),/boom/);
 assert.equal(await a.cachedApiRead(venues,undefined,async()=>1),1);
 const large="x".repeat(CACHE_LIMITS.entryBytes);
 assert.equal(await a.cachedApiRead(venues+"/large",undefined,async()=>large),large);
 assert.equal(a.getApiReadSnapshot(venues+"/large"),null);
 // Drain serialized persistence, then ensure only public eligible values were written.
 await new Promise(r=>setImmediate(r));assert.ok([...a.disk.keys()].some(k=>k.includes("|public|")));
 assert.ok(![...a.disk.keys()].some(k=>k.includes("/large")));
 await a.clearAllApiReadCache();assert.equal(a.disk.size,0);
});

test("role dashboard reads always validate live, coalesce overlap, and preserve unchanged references",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","token");let resolve,calls=0;
 const load=()=>{calls++;return new Promise(r=>{resolve=r;});};
 const one=a.dashboardLiveRead("token","manager-overview:t",load),two=a.dashboardLiveRead("token","manager-overview:t",load);
 while(!resolve)await new Promise(r=>setImmediate(r));resolve({team:"t",records:[1]});
 const first=await one;assert.equal(await two,first);assert.equal(calls,1);
 const next=await a.dashboardLiveRead("token","manager-overview:t",async()=>{calls++;return {team:"t",records:[1]};});
 assert.equal(first,next);assert.equal(calls,2);assert.equal(a.getDashboardSnapshot("token","manager-overview:t"),null);
});
test("warm private dashboard requires exact current access proof, resource and matching account",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","token");
 const summary={roster:["member"]};await a.dashboardLiveRead("token","manager-overview:t",async()=>summary);
 const key="manager-teams",gate=await a.dashboardLiveRead("token",key,async()=>({teams:["t"]})),allowed=v=>v.teams.includes("t");
 assert.equal(a.dashboardSnapshotAfterAccess("token","manager-overview:t",key,gate,allowed),summary);
 assert.equal(a.dashboardSnapshotAfterAccess("token","manager-overview:t",key,{teams:["t"]},allowed),null);
 assert.equal(a.dashboardSnapshotAfterAccess("token","manager-overview:t",key,gate,()=>false),null);
 assert.equal(a.dashboardSnapshotAfterAccess("wrong","manager-overview:t",key,gate,allowed),null);
 const denied=await a.dashboardLiveRead("token",key,async()=>({teams:[]}));
 assert.equal(a.dashboardSnapshotAfterAccess("token","manager-overview:t",key,denied,allowed),null);
 await a.invalidateApiCacheAfterMutation("/api/v1/teams/t","token");
 assert.equal(a.dashboardSnapshotAfterAccess("token","manager-overview:t",key,gate,allowed),null);
});
test("own player preview strips current team and private groups; referee preview strips assignments",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","token");
 await a.dashboardLiveRead("token","player-overview",async()=>({profile:{id:"u",teams:[{id:"t"}]},teams:[{id:"t"}],selectedTeamId:"t",selectedShirtNumber:9,whatsappGroups:{t:"private"},preferences:{defaultTeamId:"t"},requests:[1],invitations:[1],stats:{matches:4},nextMatch:{id:"m"},activities:[1],recentMatches:[1]}));
 const p=a.getPlayerOverviewPreview("token");assert.deepEqual(p.teams,[]);assert.deepEqual(p.profile.teams,[]);assert.deepEqual(p.whatsappGroups,{});assert.equal(p.nextMatch,null);assert.equal(p.selectedShirtNumber,null);assert.deepEqual(p.activities,[]);assert.equal(p.stats.matches,4);
 await a.dashboardLiveRead("token","referee-overview",async()=>({person:{id:"u",name:"Ref"},stats:{completed:7,pending:2},assignments:[{id:"secret"}]}));
 assert.deepEqual(a.getRefereeOwnPreview("token"),{id:"u",name:"Ref",completed:7});
 a.setApiCacheUserScope("v","token2");assert.equal(a.getPlayerOverviewPreview("token"),null);assert.equal(a.getRefereeOwnPreview("token2"),null);
});
test("self career snapshots expire; sensitive inventory never retained",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","token");const original=Date.now;let now=1000;Date.now=()=>now;
 try{
  await a.dashboardLiveRead("token","player-career",async()=>({matches:4}));
  assert.deepEqual(a.getDashboardSnapshot("token","player-career"),{matches:4});now+=30001;
  assert.equal(a.getDashboardSnapshot("token","player-career"),null);
  await a.dashboardLiveRead("token","staff-availability:d",async()=>[{free:true}],false);
  assert.equal(a.hasRetainedDashboard("token","staff-availability:d"),false);
  await a.dashboardLiveRead("token","player-career",async()=>({matches:5}));
  await assert.rejects(a.dashboardLiveRead("token","player-career",async()=>{throw {code:"FORBIDDEN"};}),{code:"FORBIDDEN"});
  assert.equal(a.getDashboardSnapshot("token","player-career"),null);
 }finally{Date.now=original;}
});
test("dashboard response from before a mutation or actor switch cannot repopulate cache",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","token");let finish;
 const p=a.dashboardLiveRead("token","player-career",()=>new Promise(r=>{finish=r;}));
 while(!finish)await new Promise(r=>setImmediate(r));await a.invalidateApiCacheAfterMutation("/api/v1/player-dashboard/preferences","token");finish({old:true});
 await assert.rejects(p,{code:"REQUEST_CANCELLED"});assert.equal(a.getDashboardSnapshot("token","player-career"),null);
});

test("Group C public live discovery shares overlaps but never retains visibility-sensitive results",async()=>{
 const a=await adapter();const p="/api/v1/competitions/discover?scope=all&page=1";let release,calls=0;
 const loader=()=>{calls++;return new Promise(r=>{release=r;});};
 const one=a.coalescedPublicLiveRead(p,loader),two=a.coalescedPublicLiveRead("/api/v1/competitions/discover?page=1&scope=all",loader);
 while(!release)await new Promise(r=>setImmediate(r));release({items:[1]});
 assert.equal(await one,await two);assert.equal(calls,1);assert.equal(a.getApiReadSnapshot(p),null);
 assert.deepEqual(await a.coalescedPublicLiveRead(p,async()=>({items:[]})),{items:[]});
 assert.equal(a.apiReadPolicy(p),null);
 let resolve;const pending=a.coalescedPublicLiveRead(p,()=>new Promise(r=>{resolve=r;}));
 while(!resolve)await new Promise(r=>setImmediate(r));a.setApiCacheUserScope("other","new");resolve({old:true});
 await assert.rejects(pending,{code:"REQUEST_CANCELLED"});
});

test("Group C authenticated live reads are scoped, share overlap only and are cancelled by mutation",async()=>{
 const a=await adapter();const path="/api/v1/social/feed";a.setApiCacheUserScope("u","t");
 let resolve,calls=0;const loader=()=>{calls++;return new Promise(r=>{resolve=r;});};
 const first=a.coalescedScopedLiveRead(path,"t",loader),second=a.coalescedScopedLiveRead(path,"t",loader);
 await assert.rejects(a.coalescedScopedLiveRead(path,"other",loader),{code:"REQUEST_CANCELLED"});
 while(!resolve)await new Promise(r=>setImmediate(r));resolve({items:[1]});
 assert.equal(await first,await second);assert.equal(calls,1);assert.equal(a.getApiReadSnapshot(path,"t"),null);
 assert.deepEqual(await a.coalescedScopedLiveRead(path,"t",async()=>({items:[]})),{items:[]});
 const pending=a.coalescedScopedLiveRead(path,"t",loader);while(calls<2)await new Promise(r=>setImmediate(r));
 await a.invalidateApiCacheAfterMutation("/api/v1/social/posts/a/like","t");resolve({items:[2]});
 await assert.rejects(pending,{code:"REQUEST_CANCELLED"});
});

test("Group D invalidation detaches old flights before new reads and preserves unrelated public cache",async()=>{
 const a=await adapter();a.setApiCacheUserScope("u","t");const feed="/api/v1/feed",comp="/api/v1/competitions";
 await a.cachedApiRead(comp,undefined,async()=>({keep:1}));
 let finish;const old=a.cachedApiRead(feed,undefined,()=>new Promise(r=>{finish=r;}));
 while(!finish)await new Promise(r=>setImmediate(r));
 const events=[];const unsubscribe=a.subscribePublicCacheInvalidation(p=>events.push(p));
 await a.invalidateApiCacheAfterMutation("/api/v1/staff/promotions/x/close","t");
 assert.equal(a.getApiReadSnapshot(comp).value.keep,1);
 assert.deepEqual(await a.cachedApiRead(feed,undefined,async()=>({fresh:true})),{fresh:true});
 finish({stale:true});await assert.rejects(old,{code:"REQUEST_CANCELLED"});
 assert.deepEqual(a.getApiReadSnapshot(feed).value,{fresh:true});
 assert.equal(events.length,1);assert.ok(events[0].includes(feed));unsubscribe();
 await a.invalidateApiCacheAfterMutation("/api/v1/owner/posts/x","t");assert.equal(events.length,1);
 assert.equal(a.publicCachePathMatches("/api/v1/venues/x?q=y",[venues]),true);
 assert.equal(a.publicCachePathMatches("/api/v1/venues-other",[venues]),false);
});
test("Group D revoked public records cannot be restored after a rejected refresh",async()=>{
 const a=await adapter();const path=venues+"/v";
 await a.cachedApiRead(path,undefined,async()=>({id:"v"}));
 await assert.rejects(a.cachedApiRead(path,undefined,async()=>{throw {code:"FORBIDDEN"};},{force:true}),{code:"FORBIDDEN"});
 assert.equal(a.getApiReadSnapshot(path),null);
 await new Promise(r=>setImmediate(r));assert.ok(![...a.disk.keys()].some(k=>k.endsWith(path)));
});
test("Group D unchanged public refresh reuses references; changed data replaces them",async()=>{
 const a=await adapter();const p="/api/v1/feed";
 const first=await a.cachedApiRead(p,undefined,async()=>({items:[1]}));
 assert.equal(await a.cachedApiRead(p,undefined,async()=>({items:[1]}),{force:true}),first);
 const changed=await a.cachedApiRead(p,undefined,async()=>({items:[2]}),{force:true});
 assert.notEqual(changed,first);assert.deepEqual(changed.items,[2]);
});

test("Group E navigation preferences are actor scoped, bounded and collision safe",async()=>{
 const n=await import("../../apps/mobile/src/lib/navigation-view-state.ts");
 n.setNavigationViewScope("a:active","a");const key=n.navigationViewKey("a","/teams","q");
 n.writeNavigationView(key,"first");assert.equal(n.readNavigationView(key,""),"first");
 assert.notEqual(n.navigationViewKey("a","/a:b","c"),n.navigationViewKey("a","/a","b:c"));
 n.setNavigationViewScope("b:active","b");n.writeNavigationView(key,"late");assert.equal(n.readNavigationView(key,""),"");
 const k=n.navigationViewKey("b","/teams","q");n.writeNavigationView(k,"keep");
 for(let i=0;i<n.NAVIGATION_VIEW_LIMIT;i++){n.readNavigationView(k,"");n.writeNavigationView(n.navigationViewKey("b","/teams",String(i)),i);}
 assert.equal(n.readNavigationView(k,""),"keep");
 n.setNavigationViewScope("b:suspended","b");assert.equal(n.readNavigationView(k,""),"");
});
test("Group E scroll restoration clamps to real viewport and ignores malformed offsets",async()=>{
 const n=await import("../../apps/mobile/src/lib/navigation-view-state.ts");
 assert.equal(n.clampScrollOffset(600,500,300),200);
 assert.equal(n.clampScrollOffset(70,900,300),70);
 assert.equal(n.clampScrollOffset(70,0,300),null);
 assert.equal(n.clampScrollOffset(70,900,0),null);
 assert.equal(n.clampScrollOffset(NaN,900,300),0);
 assert.equal(n.clampScrollOffset(-20,900,300),0);
});

test("Group F workload: 500 warm public returns avoid repeated network reads; live reads stay live",async t=>{
 const a=await adapter(),p="/api/v1/venues?province=Kabul",live="/api/v1/teams/discover";
 let publicCalls=0,liveCalls=0;const payload={venues:Array.from({length:40},(_,i)=>({id:"v"+i,name:"Venue "+i,city:"Kabul"}))};
 const loader=async()=>{publicCalls++;return payload;};
 const t0=performance.now();const cold=await a.cachedApiRead(p,undefined,loader);
 const warmStart=performance.now();
 for(let i=0;i<500;i++)assert.equal(await a.cachedApiRead(p,undefined,loader),cold);
 const warmElapsedMs=performance.now()-warmStart;
 assert.equal(publicCalls,1);
 for(let i=0;i<20;i++)await a.cachedApiRead(live,undefined,async()=>++liveCalls);
 assert.equal(liveCalls,20);
 t.diagnostic(JSON.stringify({scope:"synthetic node adapter, not Android frame time",coldAndWarmRequests:501,publicNetworkCalls:publicCalls,avoidedPublicCalls:500,liveRequests:20,liveNetworkCalls:liveCalls,warmElapsedMs:Math.round(warmElapsedMs*100)/100,totalElapsedMs:Math.round((performance.now()-t0)*100)/100}));
});
test("Group F stress: repeated scopes, forced refresh, overlapping reads and mutations cannot leak data",async()=>{
 const a=await adapter(),p="/api/v1/venues?province=Kabul";
 for(let i=0;i<20;i++){
  const token="test-token-"+i;a.setApiCacheUserScope("test-user-"+i,token);
  const first=await a.dashboardLiveRead(token,"player-career",async()=>({actor:i}));
  assert.equal(first.actor,i);assert.equal(a.getDashboardSnapshot(token,"player-career").actor,i);
  assert.equal(a.getDashboardSnapshot("test-token-"+(i-1),"player-career"),null);
  let count=0;const read=()=>a.cachedApiRead(p,undefined,async()=>{count++;return {i};},{force:true});
  const results=await Promise.all(Array.from({length:20},read));assert.equal(count,1);assert.ok(results.every(r=>r.i===i));
  await a.invalidateApiCacheAfterMutation("/api/v1/admin/venues/x",token);
  assert.equal(a.getApiReadSnapshot(p),null);assert.equal(a.getDashboardSnapshot(token,"player-career"),null);
 }
 a.setApiCacheUserScope("test-user","test-token");
 await a.dashboardLiveRead("test-token","player-career",async()=>({secret:"fixture"}));
 a.setApiCacheUserScope(null,null);
 assert.equal(a.getDashboardSnapshot("test-token","player-career"),null);
 await assert.rejects(a.dashboardLiveRead("test-token","player-career",async()=>({})),{code:"REQUEST_CANCELLED"});
});
test("Group F protected reads never become public cache entries",async()=>{
 const a=await adapter();a.setApiCacheUserScope("test","token");
 for(const p of ["/api/v1/admin/users","/api/v1/owner/analytics","/api/v1/staff/reservations","/api/v1/bookings/me","/api/v1/venues/x/availability","/api/v1/teams/x","/api/v1/teams/discover","/api/v1/players/x","/api/v1/competitions/x","/api/v1/social/feed","/api/v1/feed/following","/api/v1/notifications","/api/v1/users/me"]){
  assert.equal(a.apiReadPolicy(p,"token"),null,p);assert.equal(a.apiReadPolicy(p),null,p);
  assert.equal(a.getApiReadSnapshot(p,"token"),null,p);
 }
});

test("Phase 103 directory window refresh is bounded, atomic, ordered and deduplicated",async()=>{
 const {refreshDirectoryWindow}=await import("../../apps/mobile/src/lib/directory-refresh.ts");
 let active=0,max=0,calls=[];
 const result=await refreshDirectoryWindow(8,async page=>{calls.push(page);max=Math.max(max,++active);await new Promise(r=>setImmediate(r));active--;return {page,hasMore:page<4,rows:[{id:"shared"},{id:String(page)}]};},p=>p.rows,r=>r.id,()=>true);
 assert.equal(max,3);assert.deepEqual(calls,[1,2,3,4,5,6]);assert.deepEqual(result.pages.map(x=>x.page),[1,2,3,4]);
 assert.deepEqual(result.items.map(x=>x.id),["shared","1","2","3","4"]);
 let valid=true;
 assert.equal(await refreshDirectoryWindow(3,async page=>{valid=false;return {page,hasMore:true,rows:[]};},p=>p.rows,r=>r.id,()=>valid),null);
 await assert.rejects(refreshDirectoryWindow(1,async()=>({page:2,hasMore:false,rows:[]}),p=>p.rows,r=>r.id,()=>true),/DIRECTORY_PAGE_MISMATCH/);
});

test("Phase 103 public directory preview is scoped to exact key and invalidated on competition change",async()=>{
 const a=await adapter(),key="public-list:Kabul";
 const epoch=a.publicCompetitionPreviewEpoch();
 a.savePublicCompetitionPreview(key,{items:[{id:"published"}]},epoch);
 assert.deepEqual(a.publicCompetitionPreview(key),{items:[{id:"published"}]});
 assert.equal(a.publicCompetitionPreview("different-filter"),null);
 await a.invalidateApiCacheAfterMutation("/api/v1/owner/competitions/a");
 assert.equal(a.publicCompetitionPreview(key),null);
 a.savePublicCompetitionPreview(key,{items:[{id:"late"}]},epoch);
 assert.equal(a.publicCompetitionPreview(key),null);
});
