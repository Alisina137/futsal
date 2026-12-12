import {describe,expect,it} from "vitest";
import type {UserRole} from "@leaguekick/contracts";
import {decideBack,defaultBackDestination,focusedStackEntries,rememberVisit,normalizeBackPath,semanticParent,type BackVisit,type BackState} from "../../mobile/src/lib/smart-back-policy.ts";
import {navigationViewKey,readNavigationView,writeNavigationView,setNavigationViewScope} from "../../mobile/src/lib/navigation-view-state.ts";
const route=(path:string)=>({kind:"route",path});
const visit=(key:string,path:string,origin?:string):BackVisit=>({key,path,...(origin?{origin}:{})});
const decide=(path:string,roles:UserRole[]=[],extra:Partial<Parameters<typeof decideBack>[0]>={})=>decideBack({path,roles,authenticated:true,...extra});
describe("Phase 88 Android smart Back",()=>{
 it("uses deterministic role defaults rather than tab history",()=>{
  for(const p of ["/venues","/teams","/competitions","/notifications","/settings","/bookings","/feed","/dashboard/player"])expect(decide(p,["PLAYER"])).toEqual(route("/home"));
  expect(decide("/home")).toEqual({kind:"exit"});
  expect(decide("/owner/bookings",["VENUE_OWNER"])).toEqual(route("/owner/overview"));
  expect(decide("/owner/overview",["VENUE_OWNER"])).toEqual({kind:"exit"});
  expect(decide("/home",["REFEREE"])).toEqual(route("/dashboard/referee"));
  expect(decide("/dashboard",["REFEREE"])).toEqual({kind:"exit"});
  expect(decide("/competitions",["COMPETITION_ADMIN"])).toEqual(route("/competition-admin"));
  expect(decide("/competition-admin",["COMPETITION_ADMIN"])).toEqual({kind:"exit"});
  expect(decide("/dashboard",["VENUE_STAFF"])).toEqual({kind:"exit"});
  expect(decide("/settings",["VENUE_STAFF"])).toEqual(route("/dashboard"));
 });
 it("returns from detail to a verified real origin, including notifications and search",()=>{
  for(const p of ["/notifications","/search","/venues","/home"]){
   const previous=visit("origin",p);const current=visit("detail","/venues/a","origin");
   expect(decide(current.path,[],{current,previous})).toEqual({kind:"pop"});
  }
  expect(decide("/booking/confirm",[],{current:visit("c","/booking/confirm","a"),previous:visit("a","/venues/a")})).toEqual({kind:"pop"});
  expect(decide("/competitions/a/matches/b",[],{current:visit("m","/competitions/a/matches/b","a"),previous:visit("a","/competitions/a")})).toEqual({kind:"pop"});
 });
 it("falls back to a meaningful parent for deep links, stale or absent history",()=>{
  expect(decide("/competitions/a/matches/b")).toEqual(route("/competitions/a"));
  expect(decide("/teams/a/announcements")).toEqual(route("/teams/a"));
  expect(decide("/booking/confirm",[],{venueId:"venue-a"})).toEqual(route("/venues/venue-a"));
  expect(decide("/booking/confirm",[],{venueId:"../admin"})).toEqual(route("/venues"));
  expect(decide("/venues/a",[],{current:visit("a","/venues/a","x"),previous:visit("y","/notifications")})).toEqual(route("/venues"));
  expect(decide("/owner/staff",["VENUE_OWNER"])).toEqual(route("/owner/settings"));
 });
 it("never restores protected, completed or authentication routes as origins",()=>{
  for(const p of ["/login","/admin","/owner/settings","/competition-admin"]){
   expect(decide("/venues/a",[],{current:visit("c","/venues/a","p"),previous:visit("p",p)})).toEqual(route("/venues"));
  }
  expect(decide("/venues/a",[],{current:visit("c","/venues/a","p"),previous:{...visit("p","/booking/confirm"),completed:true}})).toEqual(route("/venues"));
  expect(decide("/booking/confirm",[],{completedTarget:"/bookings"})).toEqual(route("/bookings"));
  expect(decide("/booking/series",[],{completedTarget:"/bookings"})).toEqual(route("/bookings"));
  expect(decide("/login")).toEqual(route("/home"));
  expect(decide("/login",[],{authenticated:false})).toEqual({kind:"exit"});
  expect(decide("/reset-password",[],{authenticated:false})).toEqual(route("/login"));
  expect(normalizeBackPath("//foreign")).toBeNull();
  expect(normalizeBackPath("/owner/%2e%2e/admin")).toBeNull();
  expect(normalizeBackPath("/../admin")).toBeNull();
 });
 it("walks only focused native stack predecessors and ignores tab history",()=>{
  const state:BackState={type:"stack",index:1,routes:[{key:"auth",name:"(auth)"},{key:"app",name:"(app)",state:{type:"stack",index:1,routes:[{key:"tabs",name:"(tabs)",state:{type:"tab",index:1,routes:[{key:"home",name:"home"},{key:"venues",name:"venues"}]}},{key:"detail",name:"venues/[venueId]"}]}}]};
  expect(focusedStackEntries(state).current?.key).toBe("detail");
  expect(focusedStackEntries(state).previous?.key).toBe("venues");
  expect(focusedStackEntries({type:"tab",index:1,routes:[{key:"a",name:"a"},{key:"b",name:"b"}]}).previous).toBeUndefined();
 });
 it("bounds memory and rejects unverified history origins",()=>{
  const map=new Map<string,BackVisit>();const a=rememberVisit(map,undefined,"a","/notifications");
  const b=rememberVisit(map,a,"b","/venues/a","a");expect(b.origin).toBe("a");
  expect(rememberVisit(map,b,"c","/teams/a","x").origin).toBeUndefined();
  b.completed=true;expect(rememberVisit(map,b,"d","/venues","b").origin).toBeUndefined();
  const fallback=rememberVisit(map,b,"a","/notifications","b",true);expect(fallback.origin).toBeUndefined();expect(fallback.completed).toBeUndefined();
  const revisited=rememberVisit(map,fallback,"b","/venues/a","a");expect(revisited.origin).toBe("a");expect(revisited.completed).toBeUndefined();
  for(let n=0;n<200;n++)rememberVisit(map,undefined,String(n),"/home");expect(map.size).toBeLessThanOrEqual(160);
 });
 it("clears view preferences across account and role scope changes",()=>{
  setNavigationViewScope("owner");const a=navigationViewKey("actor-a","/venues","query"),b=navigationViewKey("actor-b","/venues","query");
  writeNavigationView(a,"Kabul");expect(readNavigationView(a,"")).toBe("Kabul");expect(readNavigationView(b,"")).toBe("");
  setNavigationViewScope("owner");expect(readNavigationView(a,"")).toBe("Kabul");setNavigationViewScope("staff");expect(readNavigationView(a,"")).toBe("");
 });
});

describe("Phase 89 navigation regression",()=>{
 it("does not use an origin from a stale current-route snapshot",()=>{
  expect(decide("/venues/a",[],{current:visit("c","/teams/a","p"),previous:visit("p","/notifications")})).toEqual(route("/venues"));
 });
 it("does not retain a stale origin after its native predecessor changes",()=>{
  const map=new Map<string,BackVisit>();const a=rememberVisit(map,undefined,"a","/notifications");
  const b=rememberVisit(map,a,"b","/venues/a","a");expect(b.origin).toBe("a");
  const changed=rememberVisit(map,b,"b","/venues/a","other");expect(changed.origin).toBeUndefined();
  const again=rememberVisit(map,changed,"b","/venues/a","a");expect(again.origin).toBeUndefined();
  expect(decide("/venues/a",[],{current:again,previous:a})).toEqual(route("/venues"));
 });
 it("ignores a completion target that would navigate to the same screen",()=>{
  expect(decide("/bookings",[],{completedTarget:"/bookings?created=1"})).toEqual(route("/home"));
  expect(decide("/booking/confirm",[],{completedTarget:"/booking/confirm"})).toEqual(route("/venues"));
 });
 it("does not exit from the referee dashboard using stale signed-out roles",()=>{
  expect(decide("/dashboard",["REFEREE"],{authenticated:false})).toEqual(route("/login"));
 });
 it("uses safe parents for notification and deep-link entry without history",()=>{
  expect(decide("/notifications/preferences")).toEqual(route("/notifications"));
  expect(decide("/posts/a/comments")).toEqual(route("/posts/a"));
  expect(decide("/teams/a/manage",["TEAM_MANAGER"])).toEqual(route("/teams/a"));
  expect(decide("/owner/staff",["PLAYER"])).toEqual(route("/home"));
  expect(decide("/competition-admin/a",["COMPETITION_ADMIN"])).toEqual(route("/competition-admin"));
 });
});
