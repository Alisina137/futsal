import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {translate} from "../packages/localization/src/index.ts";
import {adminAnalyticsResponseSchema,adminBillingReportSchema,adminRoleSubscriptionDtoSchema,adminVenueDtoSchema,authResponseSchema} from "../packages/contracts/src/index.ts";
const require=createRequire(resolve(process.env.PHASE67_BROWSER_ROOT,"package.json"));
const {chromium}=require("playwright");
const root=resolve("apps/mobile/dist-phase67-web"),out=resolve("phase67-browser-evidence");
await mkdir(out,{recursive:true});
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml",".ttf":"font/ttf",".woff":"font/woff",".woff2":"font/woff2",".ico":"image/x-icon"};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
  let path=resolve(root,"."+pathname);
  if(path!==root&&!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  if(path===root||!(await stat(path).catch(()=>null))?.isFile())path=resolve(root,"index.html");
  res.writeHead(200,{"content-type":mime[extname(path)]??"application/octet-stream"}).end(await readFile(path));
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const now=new Date().toISOString(),later=new Date(Date.now()+86400000).toISOString();
const user={id:id(1),displayName:"Synthetic admin",username:"ci-admin",phone:"",profileImageUrl:null,age:null,email:null,emailVerified:true,city:null,bio:null,defaultLatitude:null,defaultLongitude:null,preferredLanguage:"en",roles:["PLATFORM_ADMIN"],status:"ACTIVE"};
const session=authResponseSchema.parse({accessToken:"phase67-synthetic-access",refreshToken:"phase67-synthetic-refresh",accessTokenExpiresAt:later,refreshTokenExpiresAt:later,user});
const zero=keys=>Object.fromEntries(keys.split(" ").map(k=>[k,0]));
const metrics=zero("newUsers newVenues newTeams newCompetitions confirmedBookings onlineConfirmedBookings bookingGmvAfn recordedVenuePaymentsAfn recordedVenuePaymentsCount");
const business=zero("newUsers newVerifiedUsers engagedUsers newBookings confirmedBookings cancelledBookings pendingBookings onlineBookings posts likes comments follows reviews recordedRevenueAfn voidedReceiptsAfn venueRevenueAfn roleRevenueAfn extraTeamRevenueAfn");
const analytics=adminAnalyticsResponseSchema.parse({generatedAt:now,period:{from:"2026-11-08",to:"2026-12-07",days:30,timezone:"Asia/Kabul"},totals:zero("users activeAccounts venues activeVenues verifiedVenues payingVenues payingTeamManagers activeExtraTeamSlots trialStartedVenues trialConvertedVenues teams activeCompetitions"),metrics,daily:[{date:"2026-12-07",...zero("newUsers newVenues newTeams newCompetitions confirmedBookings bookingGmvAfn recordedVenuePaymentsAfn")}],roleGrants:[],topProvinces:[],attention:zero("pendingVenueVerifications pendingRoleSubscriptions pendingExtraTeamSlots pendingBookings expiringPaidVenues7d"),revenueScope:"RECORDED_VENUE_PAYMENTS_ONLY",gmvScope:"CONFIRMED_BOOKING_VALUE_NOT_CASH",business:{previousPeriod:{from:"2026-10-09",to:"2026-11-07"},current:{...business,newUsers:3,recordedRevenueAfn:123456789},previous:business,daily:[{date:"2026-12-07",recordedRevenueAfn:123456789,newBookings:0,engagementActions:0}],attendance:zero("completed noShow unknown checkedIn"),revenueScope:"ALL_MANUAL_RECORDED_RECEIPTS",engagementScope:"RETAINED_USER_ACTIONS_NOT_APP_SESSIONS",comparisonScope:"EQUAL_KABUL_CALENDAR_WINDOWS_CURRENT_DAY_PARTIAL"}});
const paid=adminRoleSubscriptionDtoSchema.parse({userId:id(2),username:"synthetic-paid",displayName:"Synthetic paid role with a very long display name",role:"TEAM_MANAGER",monthlyPriceAfn:300,status:"PENDING",requestedAt:now,activeUntil:null,paymentReference:"CI-SYNTHETIC-REFERENCE-012345678901234567890123456789"});
const venue=adminVenueDtoSchema.parse({id:id(3),ownerUserId:id(2),name:"Synthetic venue with a long name",province:"Kabul",city:"Kabul",address:"Synthetic",status:"ACTIVE",verificationStatus:"VERIFIED",subscriptionState:"TRIAL",trialEndsAt:later,activeUntil:null,createdAt:now});
const slot={id:id(4),userId:id(2),displayName:"Synthetic extra team slot",username:"synthetic-extra",teamId:null,teamName:null,status:"PENDING",monthlyPriceAfn:300,requestedAt:now,activeUntil:null,paymentReference:"CI-SLOT-REFERENCE"};
const report=adminBillingReportSchema.parse({generatedAt:now,receipts:{items:[{id:id(5),kind:"PAID_ROLE",targetId:id(2),accountName:"Synthetic ledger receipt",description:"Long synthetic receipt description",amountAfn:123456789,status:"RECORDED",provider:"MANUAL",providerReference:"CI-SYNTHETIC-RECEIPT-012345678901234567890",periodStartsAt:now,periodEndsAt:later,createdAt:now,recordedByUserId:id(1),voidedAt:null}],total:1,page:1,pageSize:25,hasMore:false},summary:{period:{},recordedTotalAfn:123456789,voidedTotalAfn:0,byKind:[],attention:zero("pendingPaidRoles pendingExtraTeams expiringVenues7d expiringPaidRoles7d expiringExtraTeams7d"),scope:"MANUAL_RECORDED_RECEIPTS_ONLY",historicalCoverage:"ROLE_AND_EXTRA_TEAM_FROM_PHASE5_ONLY"}});
const browser=await chromium.launch({headless:true});
const results=[];
try{
 for(const lang of ["en","fa-AF","ps-AF"]){
  for(const width of [320,1280]){
   const context=await browser.newContext({viewport:{width,height:800},locale:lang==="en"?"en-US":lang,deviceScaleFactor:1});
   const page=await context.newPage(),errors=[],writes=[],unexpected=[];
   page.on("pageerror",err=>errors.push(err.message));
   await page.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin)return route.continue();
    if(url.hostname!=="phase67.invalid"){return route.abort();}
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,OPTIONS"};
    if(request.method()==="OPTIONS")return route.fulfill({status:204,headers});
    if(request.method()!=="GET"){writes.push(request.method()+" "+url.pathname);return route.fulfill({status:403,headers,json:{error:{code:"CI_NO_WRITES",message:"Test fixture"}}});}
    let body;
    if(url.pathname==="/health")body={service:"futsal-api",status:"ok"};
    else if(url.pathname==="/api/v1/users/me")body={user:{...user,preferredLanguage:lang}};
    else if(url.pathname==="/api/v1/admin/analytics")body=analytics;
    else if(url.pathname==="/api/v1/admin/billing/report")body=report;
    else if(url.pathname==="/api/v1/admin/subscriptions/directory"){
     const items=url.searchParams.get("kind")==="PAID_ROLE"?[paid]:url.searchParams.get("kind")==="VENUE"?[venue]:[slot];
     body={items,total:items.length,page:1,pageSize:20,hasMore:false};
    }else{unexpected.push(url.pathname);return route.fulfill({status:404,headers,json:{error:{code:"CI_UNMOCKED",message:"Test fixture"}}});}
    return route.fulfill({status:200,headers,json:body});
   });
   await page.addInitScript(({session,lang})=>{
    sessionStorage.setItem("leaguekick.auth.session.v1",JSON.stringify({...session,user:{...session.user,preferredLanguage:lang}}));
    localStorage.setItem("leaguekick.language.v1",lang);
   },{session,lang});
   const t=(key,params)=>translate(lang,key,params);
   const started=performance.now();
   await page.goto(origin+"/admin");
   const dashboard=page.getByText(t("admin2.dashboardTitle"),{exact:true}).last();
   await dashboard.waitFor({timeout:45000});
   const shellMs=Math.round(performance.now()-started);
   const checkOverflow=async(label)=>{
    const dimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    assert.ok(dimensions.scroll<=dimensions.width+2,label+" page horizontal overflow "+JSON.stringify(dimensions));
   };
   await checkOverflow("dashboard");
   await page.screenshot({path:resolve(out,lang+"-"+width+"-dashboard.png")});
   if(width<980)await page.getByRole("button",{name:t("phase7.admin.nav.menu"),exact:true}).click();
   await page.getByRole("button",{name:t("admin2.analyticsTitle"),exact:true}).first().click();
   await page.getByText(t("phase67.growth"),{exact:true}).waitFor({timeout:30000});
   for(const key of ["bookings","engagement","revenue"])assert.ok(await page.getByText(t("phase67."+key),{exact:true}).count());
   await checkOverflow("analytics");
   await page.getByText(t("phase67.growth"),{exact:true}).scrollIntoViewIfNeeded();
   await page.screenshot({path:resolve(out,lang+"-"+width+"-analytics.png")});
   if(width<980)await page.getByRole("button",{name:t("phase7.admin.nav.menu"),exact:true}).click();
   await page.getByRole("button",{name:t("phase7.admin.nav.commercial"),exact:true}).click();
   await page.getByRole("button",{name:t("phase7.admin.payments"),exact:true}).first().click();
   await page.getByText(paid.displayName,{exact:true}).waitFor({timeout:30000});
   await page.getByText(venue.name,{exact:true}).waitFor();
   await page.getByText(slot.displayName,{exact:true}).waitFor();
   await page.getByRole("button",{name:t("phase67.select"),exact:true}).first().click();
   const months=page.getByLabel(t("phase7.admin.months"),{exact:true}).first();
   await months.fill("2");
   await page.getByText(t("phase67.paymentTotal",{amount:600}),{exact:true}).waitFor();
   await months.scrollIntoViewIfNeeded();
   await checkOverflow("billing");
   const bounds=await months.boundingBox();assert.ok(bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+1,"input overflow");
   await page.screenshot({path:resolve(out,lang+"-"+width+"-billing.png")});
   await page.getByRole("button",{name:t("roles.confirmPaymentActivate"),exact:true}).first().click();
   await page.getByRole("heading",{name:t("phase7.admin.confirm"),exact:true}).waitFor();
   await page.screenshot({path:resolve(out,lang+"-"+width+"-confirm.png")});
   await page.getByRole("button",{name:t("phase7.admin.cancelAction"),exact:true}).last().click();
   assert.equal(await page.getByRole("heading",{name:t("phase7.admin.confirm"),exact:true}).count(),0);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   results.push({lang,width,shellMs,passed:true});console.log("Phase 67 browser "+JSON.stringify(results.at(-1)));
   await context.close();
  }
 }
}finally{await browser.close();await new Promise(r=>server.close(r));await writeFile(resolve(out,"results.json"),JSON.stringify(results,null,2));}
console.log("Phase 67 browser: six synthetic admin viewport/locale cases passed, no production requests or mutations.");
