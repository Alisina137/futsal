// Execute the actual Player Dashboard, Activity, Career and Overview components
// with React's reconciler. The platform and API are isolated mocks, not a web
// access bypass. No production credentials, network, writes or native changes.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {existsSync,readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
const testRequire=createRequire(resolve(process.env.PHASE104_RENDERER_DIR,"package.json"));
const React=testRequire("react"),renderer=testRequire("react-test-renderer");
const ts=createRequire(resolve("apps/mobile/package.json"))("typescript");
const {act}=renderer;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.requestAnimationFrame=cb=>setTimeout(cb,0);
globalThis.cancelAnimationFrame=clearTimeout;
const h=React.createElement;
const host=name=>React.forwardRef(({children,...props},ref)=>h(name,{...props,ref},children));
const rn={View:host("View"),Pressable:host("Pressable"),ScrollView:host("ScrollView"),Image:host("Image"),Modal:host("Modal"),StyleSheet:{create:x=>x,hairlineWidth:1,absoluteFill:{}},useWindowDimensions:()=>({width:390,height:800,fontScale:1}),Alert:{alert(){}},Share:{share:async()=>{}}};
const Auth=React.createContext(null),Focus=React.createContext(true);
const t=key=>key,noop=()=>{};
let lastRoute=null,app,focused=true;
let auth={session:{accessToken:"player-token",user:{id:"player-a",displayName:"Player A",roles:["PLAYER"],emailVerified:true}},accessState:"active"};
const requests=[],counts={};
function read(kind,token,input){counts[kind]=(counts[kind]??0)+1;return new Promise((resolve,reject)=>requests.push({kind,token,input,resolve,reject}));}
function take(kind,token=auth.session?.accessToken){const i=requests.findIndex(x=>x.kind===kind&&x.token===token);assert.ok(i>=0,"Missing pending "+kind+" "+token);return requests.splice(i,1)[0];}
class ApiRequestError extends Error{}
const api={ApiRequestError,resolveMediaImageUrl:x=>x??null,playerDashboardApi:{overview:token=>read("overview",token)},playerActivityApi:{list:token=>read("activity",token)},bookingApi:{mine:token=>read("bookings",token)},playerCareerApi:{mine:token=>read("career",token)},teamApi:{discover:(token,input)=>read("directory",token,input)},teamOperationsApi:{}};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)?a:b;
const names=new Proxy({}, {get:(_,k)=>String(k)});
const mocks={
 "react":React,"react/jsx-runtime":testRequire("react/jsx-runtime"),
 "react-native":rn,"@expo/vector-icons/Ionicons":host("Icon"),
 "@leaguekick/design-tokens":{colors:names,radius:{sm:4,md:6,lg:10},spacing:{xs:4,sm:8,md:12,lg:16,xl:20}},
 "expo-router":{router:{push:target=>{lastRoute=target;}},useFocusEffect:cb=>{const active=React.useContext(Focus);React.useEffect(()=>active?cb():undefined,[active,cb]);}},
 "../../lib/api":api,"../../lib/api-cache":{dashboardLiveRead:(_token,_key,loader)=>loader(),dashboardSameData:same,getPlayerOverviewPreview:()=>null,getDashboardSnapshot:()=>null},
 "../../providers/AuthProvider":{useAuth:()=>React.useContext(Auth)},
 "../../providers/LocaleProvider":{useLocale:()=>({t,language:"en",isRTL:false})},
 "../../providers/ConfirmationToastProvider":{useConfirmationToast:()=>noop},
 "../../hooks/useSmartBackGuard":{useBackInterceptor:noop},
 "../../hooks/useVisibleTab":{useVisibleTab:()=>({scrollRef:{current:null},onViewport:noop,onContentSize:noop,cellLayout:noop,focus:noop})},
 "../../lib/date-time":{formatCompetitionDateTime:x=>x,formatLocalDateTimeParts:x=>({date:x,time:"12:00"})},
 "../../lib/team-manager-schedule":{overlapsCalendarPeriod:()=>true},
 "../ui/AppText":{AppText:host("Text")},"../ui/Button":{Button:host("Button")},"../ui/Card":{Card:host("Card")},
 "../ui/Screen":{Screen:({fixedContent,children,...props})=>h("Screen",props,fixedContent,children)},
 "../ui/TextField":{TextField:host("Input")},"../ui/OptionSelect":{OptionSelect:host("Select")},
 "../ui/DataLoadingState":{DataLoadingState:host("Loading")},"../ui/WhatsAppGroupButton":{WhatsAppGroupButton:host("PrivateLink"),isWhatsAppGroupInviteLink:()=>true},
};
const modules=new Map();
function load(path){
 if(modules.has(path))return modules.get(path).exports;
 const module={exports:{}};modules.set(path,module);
 const source=readFileSync(path,"utf8");
 const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const require=id=>{
  if(Object.hasOwn(mocks,id))return mocks[id];
  if(id.startsWith(".")){
   const base=resolve(dirname(path),id);
   for(const f of [base,base+".ts",base+".tsx"])if(existsSync(f)&&/\.tsx?$/.test(f))return load(f);
  }
  throw Error("Unmocked module: "+id+" in "+path);
 };
 new Function("require","module","exports",result)(require,module,module.exports);
 return module.exports;
}
const {PlayerDashboard}=load(resolve("apps/mobile/src/components/player/PlayerDashboard.tsx"));
const fixtureTeam={id:"team-a",name:"Team A",city:"Kabul",logoUrl:null,managerUserId:"manager",status:"ACTIVE",province:"Kabul",rosterCount:8};
const prefs={defaultTeamId:"team-a",biography:null,province:null,district:null,secondaryPosition:null,preferredFoot:null,publicCareerDetails:false};
const overview=(team=fixtureTeam)=>({profile:{publicDisplayName:auth.session.user.displayName,position:"ALA",imageUrl:null,teams:[{id:team.id,role:"PLAYER"}]},teams:[team],selectedTeamId:team.id,selectedShirtNumber:7,preferences:prefs,whatsappGroups:{[team.id]:"https://chat.whatsapp.com/test"},requests:[],invitations:[],nextMatch:null,activities:[],recentMatches:[],stats:{matches:0,goals:0,assists:0,awards:0}});
const activities={competitions:[],matches:[],friendlies:[],activities:[]};
const career={visibility:"PUBLIC",records:[],achievements:[],teams:[],competitions:[]};
const booking={id:"booking-a",venueId:"venue-a",venueName:"Fixture venue",areaName:"Pitch",status:"CONFIRMED",priceAfn:300,startsAt:new Date(Date.now()+86400000).toISOString(),endsAt:new Date(Date.now()+90000000).toISOString()};
const page=(name,id)=>({page:1,limit:20,teams:[{...fixtureTeam,id,name,myMembershipRole:null,joinRequestStatus:null,allowJoinRequests:true}],total:1,hasMore:false,facets:{provinces:["Kabul"]}});
const view=()=>h(Auth.Provider,{value:auth},h(Focus.Provider,{value:focused},h(PlayerDashboard)));
const flush=async fn=>act(async()=>{fn?.();await Promise.resolve();});
const wait=ms=>act(async()=>{await new Promise(r=>setTimeout(r,ms));});
const hostNodes=(kind,predicate=()=>true)=>app.root.findAll(n=>typeof n.type==="string"&&(!kind||n.type===kind)&&predicate(n));
function visible(n){for(let p=n;p;p=p.parent){const styles=Array.isArray(p.props?.style)?p.props.style.flat():[p.props?.style];if(styles.some(s=>s?.display==="none"))return false;}return true;}
const id=x=>hostNodes(null,n=>n.props.testID===x).find(visible);
const button=label=>hostNodes("Button",n=>n.props.label===label).find(visible);
const visibleText=s=>hostNodes("Text",n=>n.children.some(x=>typeof x==="string"&&x===s)).some(visible);
const noSkeleton=()=>assert.equal(hostNodes("Loading").filter(visible).length,0,"Warm visible view displayed a skeleton");
async function press(node){assert.ok(node,"Missing visible control");assert.ok(!node.props.disabled,"Control disabled");await flush(()=>node.props.onPress());}
async function focus(value){focused=value;await flush(()=>app.update(view()));}
async function settleAll(ov=overview()){await flush(()=>{take("overview").resolve(ov);take("activity").resolve(activities);take("bookings").resolve({bookings:[booking]});take("career").resolve(career);});}
try{
 await flush(()=>{app=renderer.create(view());});
 assert.equal(hostNodes("Loading").filter(visible).length,1,"First visit needs a real cold state");
 await flush(()=>take("overview").resolve(overview()));
 await flush(()=>{take("activity").resolve(activities);take("bookings").resolve({bookings:[booking]});take("career").resolve(career);});
 assert.equal(counts.activity,1);assert.equal(counts.career,1);
 await press(id("player-main-tab-teams"));
 assert.ok(id("player-team-card-team-a"));noSkeleton();
 const oldCard=id("player-team-card-team-a");
 await press(button("pd1.viewTeam"));assert.equal(lastRoute.pathname,"/teams/[teamId]");
 await focus(false);await focus(true);
 assert.ok(requests.some(x=>x.kind==="overview"));assert.equal(id("player-team-card-team-a"),oldCard);noSkeleton();
 assert.ok(!hostNodes("PrivateLink").some(visible),"Private invite is unavailable before revalidation");
 await settleAll(overview({...fixtureTeam,name:"Team A updated"}));
 assert.ok(visibleText("Team A updated"));assert.equal(id("player-team-card-team-a"),oldCard);noSkeleton();
 const activityCount=counts.activity,careerCount=counts.career;
 await press(id("player-main-tab-activity"));assert.ok(id("player-schedule-summary"));noSkeleton();
 const workspace=id("player-activity-workspace");
 await press(id("player-activity-subtab-bookings"));assert.ok(visibleText("Fixture venue"));noSkeleton();
 await press(id("player-main-tab-career"));await press(id("player-career-subtab-history"));assert.ok(id("player-career-history"));noSkeleton();
 await press(id("player-main-tab-activity"));assert.equal(id("player-activity-workspace"),workspace);assert.ok(visibleText("Fixture venue"));noSkeleton();
 assert.equal(counts.activity,activityCount);assert.equal(counts.career,careerCount);
 await focus(false);await focus(true);
 assert.ok(visibleText("Fixture venue"));noSkeleton();assert.equal(button("pd2.cancelBooking").props.disabled,true);
 await settleAll(overview({...fixtureTeam,name:"Team A updated"}));assert.equal(button("pd2.cancelBooking").props.disabled,false);
 await press(id("player-main-tab-teams"));await press(id("player-team-subtab-FIND"));
 await wait(300);await flush(()=>take("directory").resolve(page("Directory A","dir-a")));assert.ok(visibleText("Directory A"));noSkeleton();
 await press(id("player-main-tab-activity"));await press(id("player-main-tab-teams"));await wait(20);
 assert.ok(visibleText("Directory A"));noSkeleton();const oldDirectory=take("directory");
 const input=hostNodes("Input",n=>n.props.label==="pd1.searchTeams").find(visible);
 assert.ok(input);await flush(()=>input.props.onChangeText("New"));
 assert.ok(!visibleText("Directory A"),"Changed query must not show old results");
 await flush(()=>oldDirectory.resolve(page("Old late result","late")));await wait(300);
 await flush(()=>take("directory").resolve(page("Directory B","dir-b")));assert.ok(visibleText("Directory B"));noSkeleton();
 await press(id("player-team-subtab-MINE"));await focus(false);await focus(true);
 const previous=auth.session.accessToken;auth={...auth,session:{accessToken:"second-token",user:{id:"player-b",displayName:"Player B",roles:["PLAYER"],emailVerified:true}}};
 await flush(()=>app.update(view()));assert.ok(!visibleText("Team A updated"));assert.ok(!id("player-team-card-team-a"));
 await flush(()=>{take("overview",previous).resolve(overview({...fixtureTeam,name:"Old late team"}));take("activity",previous).resolve(activities);take("bookings",previous).resolve({bookings:[booking]});take("career",previous).resolve(career);});
 assert.ok(!visibleText("Old late team"));
 await flush(()=>take("overview").resolve(overview({...fixtureTeam,id:"team-b",name:"Team B"})));
 await flush(()=>{take("activity").resolve(activities);take("bookings").resolve({bookings:[]});take("career").resolve(career);});
 await press(id("player-main-tab-teams"));assert.ok(id("player-team-card-team-b"));
 await focus(false);await focus(true);assert.ok(id("player-team-card-team-b"));noSkeleton();
 await flush(()=>{take("overview").reject(new ApiRequestError("FORBIDDEN"));take("activity").resolve(activities);take("bookings").resolve({bookings:[]});take("career").resolve(career);});
 assert.ok(!id("player-team-card-team-b"),"Denied authorization must clear previous display");
 auth={...auth,accessState:"suspended"};await flush(()=>app.update(view()));assert.equal(app.toJSON(),null);
 console.log("Phase 104 actual React components: Teams detail return, delayed live reads, Activity/Career mounted identity, no warm skeleton, booking write lock, directory filter isolation, stale response rejection, account switch and suspension passed.");
}finally{if(app)await flush(()=>app.unmount());}
