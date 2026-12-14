// Execute the actual Team Manager Dashboard, CompetitionOps, GrowthPanel and Overview components
// with React's reconciler. The platform and API are isolated mocks, not a web
// access bypass. No production credentials, network, writes or native changes.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {existsSync,readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
const testRequire=createRequire(resolve(process.env.PHASE105_RENDERER_DIR,"package.json"));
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
let auth={session:{accessToken:"manager-token",user:{id:"manager-a",displayName:"Manager A",roles:["TEAM_MANAGER"],emailVerified:true}},accessState:"active"};
const requests=[],counts={};
function read(kind,token,input){counts[kind]=(counts[kind]??0)+1;return new Promise((resolve,reject)=>requests.push({kind,token,input,resolve,reject}));}
function take(kind,token=auth.session?.accessToken){const i=requests.findIndex(x=>x.kind===kind&&x.token===token);assert.ok(i>=0,"Missing pending "+kind+" "+token);return requests.splice(i,1)[0];}
class ApiRequestError extends Error{}
const api={ApiRequestError,resolveMediaImageUrl:x=>x??null,
 teamApi:{mine:token=>read("mine",token),roster:(token,id)=>read("roster",token,id),capacity:()=>Promise.resolve({slots:[],baseActive:true}),joinRequests:()=>Promise.resolve({requests:[]}),teamInvitations:()=>Promise.resolve({invitations:[]})},
 authApi:{roleSubscriptions:()=>Promise.resolve({offers:[]})},notificationApi:{list:()=>Promise.resolve({unreadCount:0})},marketingApi:{},
 teamManagerApi:{overview:(token,id)=>read("overview",token,id)},teamOperationsApi:{list:(token,id)=>read("ops",token,id)},
 teamGrowthApi:{list:(token,id)=>read("growth",token,id),mediaPosts:(token,id,input)=>read("media",token,{id,...input})},competitionApi:{myParticipations:()=>Promise.resolve({participations:[]}),discover:()=>Promise.resolve({competitions:[],facets:{provinces:[]},total:0,hasMore:false})}};
const flights=new Map();
function coalesce(token,key,loader){const id=token+":"+key;if(flights.has(id))return flights.get(id);const promise=loader().finally(()=>flights.delete(id));flights.set(id,promise);return promise;}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)?a:b;
const names=new Proxy({}, {get:(_,k)=>String(k)});
const mocks={
 "react":React,"react/jsx-runtime":testRequire("react/jsx-runtime"),
 "react-native":rn,"@expo/vector-icons/Ionicons":host("Icon"),
 "@leaguekick/design-tokens":{colors:names,radius:{sm:4,md:6,lg:10},spacing:{xs:4,sm:8,md:12,lg:16,xl:20}},
 "expo-router":{router:{push:target=>{lastRoute=target;}},useFocusEffect:cb=>{const active=React.useContext(Focus);React.useEffect(()=>active?cb():undefined,[active,cb]);}},
 "../../lib/api":api,"../../lib/api-cache":{dashboardLiveRead:coalesce,dashboardSnapshotAfterAccess:()=>null,dashboardSameData:same,getPlayerOverviewPreview:()=>null,getDashboardSnapshot:()=>null},
 "../../providers/AuthProvider":{useAuth:()=>React.useContext(Auth)},
 "../../providers/LocaleProvider":{useLocale:()=>({t,language:"en",isRTL:false})},
 "../../providers/ConfirmationToastProvider":{useConfirmationToast:()=>noop},
 "../../hooks/useSmartBackGuard":{useBackInterceptor:noop,useSmartBackGuard:noop},
 "../../hooks/useVisibleTab":{useVisibleTab:()=>({scrollRef:{current:null},onViewport:noop,onContentSize:noop,cellLayout:noop,focus:noop})},
 "../../lib/date-time":{formatCompetitionDateTime:x=>x,formatLocalDateTimeParts:x=>({date:x,time:"12:00"}),formatRefereeCalendarPeriod:()=>"Calendar period"},

 "../ui/AppText":{AppText:host("Text")},"../ui/Button":{Button:host("Button")},"../ui/Card":{Card:host("Card")},
 "../ui/Screen":{Screen:({fixedContent,children,...props})=>h("Screen",props,fixedContent,children)},
 "../ui/TextField":{TextField:host("Input")},"../ui/OptionSelect":{OptionSelect:host("Select")},
 "../ui/DataLoadingState":{DataLoadingState:host("Loading")},"../ui/WhatsAppGroupButton":{WhatsAppGroupButton:host("PrivateLink"),isWhatsAppGroupInviteLink:()=>true},
};
Object.assign(mocks,{
 "expo-image-picker":{},"expo-document-picker":{},"@react-native-async-storage/async-storage":{getItem:async()=>null},"react-native-safe-area-context":{SafeAreaView:host("SafeArea")},
 "../ui/CompactActionEditor":{CompactActionEditor:host("Editor"),CompactActionButton:host("Button")},
 "../ui/DateTimePickerField":{DateTimePickerField:host("DateTimePicker")},
 "../social/DirectoryFilterSelect":{DirectoryFilterSelect:host("Select")},
 "./InvitePlayerFields":{InvitePlayerFields:host("InviteFields")},
 "./CompetitionRosterFields":{CompetitionRosterFields:host("RosterFields")},
 "./ProgramActivityParts":{ProgramActivityIdentity:host("ActivityIdentity"),ProgramAttendanceSummary:host("AttendanceSummary"),ProgramAttendancePlayer:host("AttendancePlayer"),ProgramActivityActions:host("ActivityActions")},
 "./TeamProfileSettings":{TeamProfileSettings:host("ProfileSettings")},
 "./TeamManagementSettings":{TeamManagementSettings:host("ManagementSettings")},
 "./TeamAnalyticsTrends":{TeamAnalyticsTrends:host("Trends")},"./TeamAnalyticsHistory":{TeamAnalyticsHistory:host("History")},"./TeamAnalyticsPlayers":{TeamAnalyticsPlayers:host("AnalyticsPlayers")},
 "./MediaPhotoSurface":{MediaPhotoSurface:host("PhotoSurface")},"./TeamAnnouncementWorkspace":{TeamAnnouncementWorkspace:host("Announcements")}
});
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
const {TeamManagerDashboard}=load(resolve("apps/mobile/src/components/team-manager/TeamManagerDashboard.tsx"));
const {TeamCompetitionOps}=load(resolve("apps/mobile/src/components/team-manager/TeamCompetitionOps.tsx"));
const {TeamGrowthPanel}=load(resolve("apps/mobile/src/components/team-manager/TeamGrowthPanel.tsx"));
const team=(id="team-a",name="Team A",owner="manager-a")=>({id,name,city:"Kabul",logoUrl:null,privacy:"PUBLIC",managerUserId:owner,status:"ACTIVE",rosterCount:1,captainUserId:null,members:[{userId:id+"-player",publicDisplayName:id+" Player",position:"ALA",role:"PLAYER",shirtNumber:7,imageUrl:null}]});
const a=team(),b=team("team-b","Team B"),c=team("team-c","Team C","manager-b");
const profile={province:null,district:null,description:null,foundedOn:null,primaryColor:null,secondaryColor:null,contactPhone:null,homeVenueId:null,allowJoinRequests:true,coverImageUrl:null,whatsappGroupUrl:null};
const summary={canWrite:true,profile,guests:[],stats:{competitions:0,played:0,wins:0,draws:0,losses:0,upcoming:0,winRate:0},nextMatch:null};
const ops={competitions:[],matches:[],activities:[],activeMemberIds:[]};
const growth={posts:[],announcements:[],challenges:[],stats:{played:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0,goalDifference:0,winRate:0,championships:0,players:[],competitionHistory:[]}};
const media={posts:[],total:0,postTotal:0,photoTotal:0,hasMore:false};
const view=()=>h(Auth.Provider,{value:auth},h(Focus.Provider,{value:focused},h(TeamManagerDashboard)));
const flush=async fn=>act(async()=>{fn?.();await Promise.resolve();});
const wait=ms=>act(async()=>{await new Promise(r=>setTimeout(r,ms));});
const hostNodes=(kind,predicate=()=>true)=>app.root.findAll(n=>typeof n.type==="string"&&(!kind||n.type===kind)&&predicate(n));
const id=x=>hostNodes(null,n=>n.props.testID===x)[0];
const label=x=>hostNodes(null,n=>n.props.accessibilityLabel===x||n.props.label===x)[0];
const noSkeleton=()=>assert.equal(hostNodes("Loading").length,0,"Warm view displayed a skeleton");
async function press(node){assert.ok(node,"Missing control");assert.ok(!node.props.disabled,"Control disabled");await flush(()=>node.props.onPress());}
async function focus(value){focused=value;await flush(()=>app.update(view()));}
async function settleMine(teams){await flush(()=>take("mine").resolve({teams}));}
async function settleReads(team){await flush(()=>{take("roster").resolve({team});take("overview").resolve(summary);take("ops").resolve(ops);});await flush(()=>take("growth").resolve(growth));}
async function settleMedia(){await wait(25);while(requests.some(x=>x.kind==="media"))await flush(()=>take("media").resolve(media));}
try{
 await flush(()=>{app=renderer.create(view());});assert.ok(hostNodes("Loading").length);
 await settleMine([a,b]);await settleReads(a);
 assert.ok(id("team-manager-phase2-overview"));noSkeleton();
 const operationsInstance=app.root.findByType(TeamCompetitionOps),growthInstance=app.root.findByType(TeamGrowthPanel);
 await press(id("tm105-main-aboutTeam"));assert.ok(id("tm-players-roster"));noSkeleton();
 const roster=id("tm-players-roster");
 const search=id("tm-players-search");await flush(()=>search.props.onChangeText("team-a"));
 await press(id("tm95-manage-roster-link"));assert.equal(lastRoute.pathname,"/teams/[teamId]/manage");
 await focus(false);await focus(true);
 assert.equal(id("tm-players-roster"),roster);assert.equal(id("tm-players-search").props.value,"team-a");noSkeleton();
 assert.ok(label("teams.invite").props.disabled,"Writes must lock while ownership is pending");
 await settleMine([a,b]);assert.equal(id("tm-players-roster"),roster);noSkeleton();
 assert.ok(label("teams.invite").props.disabled,"Writes must wait for roster and overview");
 await settleReads(a);assert.equal(label("teams.invite").props.disabled,false);
 const countsBefore={...counts};
 await press(id("tm105-sub-competitions"));assert.ok(id("tm4-my-competitions"));noSkeleton();
 await press(id("tm105-sub-matches"));assert.ok(id("tm5-official-matches"));noSkeleton();
 await press(id("tm105-sub-schedule"));assert.ok(id("tm5-program-calendar"));noSkeleton();
 await press(id("tm105-main-statistics"));assert.ok(id("tm7-analytics"));noSkeleton();
 await press(id("tm105-main-media"));await settleMedia();assert.ok(id("tm6-published-posts"));noSkeleton();
 const postCount=counts.media;
 const mediaChoice=prefix=>hostNodes("Pressable",n=>n.props.accessibilityRole==="tab"&&n.children.some(x=>typeof x!=="string"&&x.findAll?.(y=>typeof y.type==="string"&&y.type==="Text"&&y.children.some(c=>typeof c==="string"&&c.startsWith(prefix))).length))[0];
 await press(mediaChoice("tm93.photos"));await settleMedia();assert.equal(counts.media,postCount+1);noSkeleton();
 await press(mediaChoice("tm93.posts"));await wait(20);assert.ok(id("tm6-published-posts"));noSkeleton();assert.equal(counts.media,postCount+1);
 await press(id("tm105-main-aboutTeam"));assert.ok(id("tm5-program-calendar"));noSkeleton();
 assert.equal(app.root.findByType(TeamCompetitionOps),operationsInstance);assert.equal(app.root.findByType(TeamGrowthPanel),growthInstance);
 assert.equal(counts.ops,countsBefore.ops);assert.equal(counts.growth,countsBefore.growth);
 await press(id("tm105-sub-players"));assert.equal(id("tm-players-search").props.value,"team-a");
 await press(id("tm105-main-settings"));assert.ok(id("tm8-settings"));noSkeleton();
 await focus(false);await focus(true);assert.ok(id("tm8-settings"));noSkeleton();
 await settleMine([a,b]);await settleReads(a);
 await press(id("tm105-main-aboutTeam"));assert.ok(id("tm-players-roster"));
 const selector=label("tmnav.team");await flush(()=>selector.props.onChange("team-b"));
 assert.ok(!id("tm-players-roster"),"Different resource must never retain old roster");
 await settleReads(b);assert.ok(id("tm-players-roster"));
 await focus(false);await focus(true);assert.ok(id("tm-players-roster"));noSkeleton();
 await settleMine([]);assert.ok(!id("tm-players-roster"),"Revoked ownership must clear roster");assert.equal(app.root.findAllByType(TeamCompetitionOps).length,0);
 auth={...auth,session:{accessToken:"other-token",user:{id:"manager-b",displayName:"Manager B",roles:["TEAM_MANAGER"],emailVerified:true}}};
 await flush(()=>app.update(view()));await settleMine([c]);await settleReads(c);
 assert.ok(id("team-manager-phase2-overview"));await press(id("tm105-main-aboutTeam"));assert.ok(id("tm-players-roster"));
 auth={...auth,accessState:"suspended"};await flush(()=>app.update(view()));assert.equal(app.toJSON(),null);
 console.log("Phase 105 A actual React components: roster return with delayed ownership and detail, write lock, persistent operations/growth, all main and About Team tabs, retained filters, team switch, revocation and suspension passed.");
}finally{if(app)await flush(()=>app.unmount());}
