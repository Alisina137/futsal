import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,stat,mkdir} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {translate} from "../packages/localization/src/index.ts";
import {businessMetricGroups} from "../apps/mobile/src/lib/phase67-layout.ts";

// Use the actual Expo web export, not a component mock. Network is fully
// intercepted; no production credentials, data or mutations are used.
const {chromium}=await import(pathToFileURL(process.env.PHASE67_PLAYWRIGHT_MODULE).href);
const root=resolve("apps/mobile/dist-web"),out=resolve("phase67-browser-evidence");
await mkdir(out,{recursive:true});
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css",".json":"application/json",".ttf":"font/ttf",".woff2":"font/woff2",".woff":"font/woff",".png":"image/png",".svg":"image/svg+xml",".jpg":"image/jpeg",".webp":"image/webp",".ico":"image/x-icon",".map":"application/json"};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
  let file=resolve(root,"."+pathname);
  if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403);return res.end();}
  const candidates=[file,resolve(file,"index.html"),file+".html",resolve(root,"index.html")];
  let chosen;
  for(const candidate of candidates){if((await stat(candidate).catch(()=>null))?.isFile()){chosen=candidate;break;}}
  if(!chosen){res.writeHead(404);return res.end();}
  res.writeHead(200,{"Content-Type":mime[extname(chosen)]??"application/octet-stream"});res.end(await readFile(chosen));
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
const ids={admin:"11111111-1111-4111-8111-111111111111",role:"22222222-2222-4222-8222-222222222222",venue:"33333333-3333-4333-8333-333333333333",slot:"44444444-4444-4444-8444-444444444444"};
const date="2026-12-07T12:00:00.000Z",future=new Date(Date.now()+86400000).toISOString();
const user=lang=>({id:ids.admin,displayName:"Phase 67 Test Administrator",username:"phase67_ci",phone:"",profileImageUrl:null,age:null,email:"ci@example.invalid",emailVerified:true,city:"Kabul",bio:null,defaultLatitude:null,defaultLongitude:null,preferredLanguage:lang,roles:["PLATFORM_ADMIN"],status:"ACTIVE"});
const zeros=keys=>Object.fromEntries(keys.split(" ").map(k=>[k,0]));
const metrics=Object.fromEntries(Object.values(businessMetricGroups).flat().map((k,i)=>[k,i+1]));
const analytics={generatedAt:date,period:{from:"2026-11-08",to:"2026-12-07",days:30,timezone:"Asia/Kabul"},totals:zeros("users activeAccounts venues activeVenues verifiedVenues payingVenues payingTeamManagers activeExtraTeamSlots trialStartedVenues trialConvertedVenues teams activeCompetitions"),metrics:zeros("newUsers newVenues newTeams newCompetitions confirmedBookings onlineConfirmedBookings bookingGmvAfn recordedVenuePaymentsAfn recordedVenuePaymentsCount"),daily:[{date:"2026-12-07",...zeros("newUsers newVenues newTeams newCompetitions confirmedBookings bookingGmvAfn recordedVenuePaymentsAfn")}],roleGrants:[],topProvinces:[],attention:zeros("pendingVenueVerifications pendingRoleSubscriptions pendingExtraTeamSlots pendingBookings expiringPaidVenues7d"),revenueScope:"RECORDED_VENUE_PAYMENTS_ONLY",gmvScope:"CONFIRMED_BOOKING_VALUE_NOT_CASH",business:{previousPeriod:{from:"2026-10-09",to:"2026-11-07"},current:metrics,previous:Object.fromEntries(Object.keys(metrics).map(k=>[k,0])),daily:[{date:"2026-12-07",recordedRevenueAfn:0,newBookings:1,engagementActions:2}],attendance:zeros("completed noShow unknown checkedIn"),revenueScope:"ALL_MANUAL_RECORDED_RECEIPTS",engagementScope:"RETAINED_USER_ACTIONS_NOT_APP_SESSIONS",comparisonScope:"EQUAL_KABUL_CALENDAR_WINDOWS_CURRENT_DAY_PARTIAL"}};
const billing={generatedAt:date,receipts:{items:[],total:0,page:1,pageSize:25,hasMore:false},summary:{period:{},recordedTotalAfn:0,voidedTotalAfn:0,byKind:[],attention:zeros("pendingPaidRoles pendingExtraTeams expiringVenues7d expiringPaidRoles7d expiringExtraTeams7d"),scope:"MANUAL_RECORDED_RECEIPTS_ONLY",historicalCoverage:"ROLE_AND_EXTRA_TEAM_FROM_PHASE5_ONLY"}};
const role={userId:ids.role,username:"ci_subscription",displayName:"Subscription layout test with a long account name",role:"TEAM_MANAGER",monthlyPriceAfn:300,status:"PENDING",requestedAt:date,activeUntil:null,paymentReference:null};
const venue={id:ids.venue,ownerUserId:ids.role,name:"Test venue with a long name",province:"Kabul",city:"Kabul",address:"Synthetic test address",status:"ACTIVE",verificationStatus:"VERIFIED",subscriptionState:"TRIAL",trialEndsAt:future,activeUntil:null,createdAt:date};
const slot={id:ids.slot,userId:ids.role,displayName:"Additional team test",username:"ci_subscription",teamId:null,teamName:null,status:"PENDING",monthlyPriceAfn:300,activeUntil:null,requestedAt:date,paymentReference:null};
const cors={"access-control-allow-origin":"*","access-control-allow-headers":"authorization, content-type, accept, cache-control, x-request-id","access-control-allow-methods":"GET,OPTIONS,POST","cache-control":"no-store"};
async function scenario(language,width,height){
 const context=await browser.newContext({viewport:{width,height},reducedMotion:"reduce"});
 const page=await context.newPage();const errors=[],mutations=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.addInitScript(({language,account,future})=>{
  localStorage.setItem("leaguekick.language.v1",language);
  sessionStorage.setItem("leaguekick.auth.session.v1",JSON.stringify({user:account,clientPlatform:"WEB",accessToken:"ci-no-real-access-token",refreshToken:"ci-no-real-refresh-token",accessTokenExpiresAt:future,refreshTokenExpiresAt:future}));
 },{language,account:user(language),future});
 await context.route("**/*",async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.origin===origin)return route.continue();
  if(url.hostname!=="futsal-api-u8qu.onrender.com")return route.abort();
  if(method==="OPTIONS")return route.fulfill({status:204,headers:cors});
  if(method!=="GET"){mutations.push(url.pathname);return route.fulfill({status:403,headers:cors,json:{error:{code:"CI_MUTATION_BLOCKED",message:"No mutations in visual test"}}});}
  let data;
  if(url.pathname==="/health")data={status:"ok",service:"futsal-api",version:"test"};
  else if(url.pathname==="/ready")data={status:"ready",service:"futsal-api",version:"test"};
  else if(url.pathname==="/api/v1/users/me")data={user:user(language)};
  else if(url.pathname==="/api/v1/admin/analytics")data=analytics;
  else if(url.pathname==="/api/v1/admin/billing/report")data=billing;
  else if(url.pathname==="/api/v1/admin/role-subscription-prices")data={prices:{VENUE_OWNER:1000,TEAM_MANAGER:300,COMPETITION_ADMIN:500}};
  else if(url.pathname==="/api/v1/admin/subscriptions/directory"){const kind=url.searchParams.get("kind");data={items:[kind==="VENUE"?venue:kind==="PAID_ROLE"?role:slot],total:1,page:1,pageSize:20,hasMore:false};}
  else if(url.pathname==="/api/v1/notifications/unread-count")data={unreadCount:0};
  else return route.fulfill({status:404,headers:cors,json:{error:{code:"CI_FIXTURE_NOT_FOUND",message:"Synthetic endpoint not available"}}});
  return route.fulfill({status:200,headers:cors,json:data});
 });
 const slug=language+"-"+width;
 const check=async(locator)=>{
  await locator.waitFor({state:"visible",timeout:30000});
  await locator.scrollIntoViewIfNeeded();
  const box=await locator.boundingBox();assert.ok(box,slug+" missing bounds");
  assert.ok(box.x>=-2&&box.x+box.width<=width+2,slug+" horizontal overflow: "+JSON.stringify(box));
 };
 try{
  await page.goto(origin+"/admin",{waitUntil:"domcontentloaded"});
  const menu=page.getByTestId("admin-nav-menu");
  const nav=async section=>{
   if(await menu.isVisible())await menu.click();
   if(section==="subscriptions"&&!await page.getByTestId("admin-nav-subscriptions").isVisible())await page.getByTestId("admin-nav-group-commercial").click();
   await page.getByTestId("admin-nav-"+section).click();
  };
  await page.getByTestId("admin-nav-group-overview").or(menu).first().waitFor({state:"visible",timeout:30000});
  await nav("subscriptions");
  const pricePanel=page.getByTestId("phase84-price-panel");
  await check(pricePanel);
  const priceInput=page.getByTestId("phase84-price-COMPETITION_ADMIN");
  await priceInput.fill("0");
  assert.equal(await page.getByTestId("phase84-save-COMPETITION_ADMIN").getAttribute("aria-disabled"),"true");
  await priceInput.fill("550");
  await page.getByTestId("phase84-save-COMPETITION_ADMIN").click();
  await check(page.getByTestId("phase67-confirm-dialog"));
  await page.getByTestId("phase67-confirm-cancel").click();
  await page.screenshot({path:resolve(out,slug+"-price-panel.png")});
  const roleRow=page.getByTestId("phase67-role-"+ids.role);
  await check(roleRow);
  assert.ok(await roleRow.getByText(translate(language,"roles.subscription.PENDING"),{exact:true}).isVisible());
  await roleRow.getByTestId("phase67-select-role").click();
  const form=page.getByTestId("phase67-role-form");
  await check(form);
  await form.getByTestId("phase67-role-months").fill("2");
  await form.getByTestId("phase67-role-reference").fill("CI-REF-67");
  await page.screenshot({path:resolve(out,slug+"-role-form.png")});
  await form.getByTestId("phase67-activate-role").click();
  await check(page.getByTestId("phase67-confirm-dialog"));
  const cancel=page.getByTestId("phase67-confirm-cancel");
  await check(cancel);
  await page.screenshot({path:resolve(out,slug+"-confirmation.png")});
  await cancel.click();
  const venueRow=page.getByTestId("phase67-venue-"+ids.venue);
  await check(venueRow);
  assert.ok(await venueRow.getByText(translate(language,"phase67.trial"),{exact:false}).first().isVisible());
  await venueRow.getByTestId("phase67-select-venue").click();
  await check(page.getByTestId("phase67-venue-form"));
  await page.screenshot({path:resolve(out,slug+"-venue-form.png")});
  await check(page.getByTestId("phase67-slot-"+ids.slot));
  await page.getByTestId("phase67-select-slot").click();
  await check(page.getByTestId("phase67-slot-form"));
  await nav("analytics");
  for(const group of Object.keys(businessMetricGroups))await check(page.getByTestId("phase67-business-"+group));
  await page.screenshot({path:resolve(out,slug+"-analytics.png")});
  assert.deepEqual(mutations,[]);assert.deepEqual(errors,[]);
  console.log("Phase 67 browser "+slug+": localized subscription forms, cancel confirmation, grouped analytics and horizontal bounds passed");
 }catch(error){await page.screenshot({path:resolve(out,slug+"-failure.png")}).catch(()=>{});throw error;}
 finally{await context.close();}
}
try{
 for(const language of ["en","fa-AF","ps-AF"])await scenario(language,320,740);
 await scenario("en",1280,900);
 await scenario("fa-AF",1280,900);
}finally{await browser.close();await new Promise(r=>server.close(r));}
