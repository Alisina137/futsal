import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {translate} from "../packages/localization/src/index.ts";
const fixture=JSON.parse(await readFile(process.env.PHASE70_FIXTURE_FILE,"utf8"));
const {chromium}=await import(pathToFileURL(process.env.PHASE70_PLAYWRIGHT_MODULE).href);
const root=resolve("apps/mobile/dist-phase70"),out=resolve("phase70-evidence");
await mkdir(out,{recursive:true});
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css",".json":"application/json",".ttf":"font/ttf",".woff2":"font/woff2",".woff":"font/woff",".png":"image/png",".svg":"image/svg+xml",".jpg":"image/jpeg",".webp":"image/webp",".ico":"image/x-icon"};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname),file=resolve(root,"."+pathname);
  if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403);return res.end();}
  for(const candidate of [file,resolve(file,"index.html"),file+".html",resolve(root,"index.html")]){
   if((await stat(candidate).catch(()=>null))?.isFile()){res.writeHead(200,{"Content-Type":mime[extname(candidate)]??"application/octet-stream"});return res.end(await readFile(candidate));}
  }
  res.writeHead(404);res.end();
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const api="http://127.0.0.1:4170";
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
const evidence=[];
async function scenario(role,language,width){
 const started=Date.now();
 const context=await browser.newContext({viewport:{width,height:800},reducedMotion:"reduce"});
 const page=await context.newPage(),errors=[],responses=[];
 let networkBlocked=false;
 page.on("pageerror",()=>errors.push("Unhandled browser exception"));
 await page.addInitScript(lang=>localStorage.setItem("leaguekick.language.v1",lang),language);
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin)return route.continue();
  if(url.hostname!=="phase70.invalid"||url.protocol!=="https:")return route.abort();
  const cors={"access-control-allow-origin":origin,"access-control-allow-headers":"authorization,content-type,accept,cache-control,x-request-id","access-control-allow-methods":"GET,POST,PATCH,PUT,DELETE,OPTIONS","access-control-expose-headers":"x-request-id","cache-control":"no-store"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:cors});
  if(networkBlocked&&url.pathname==="/api/v1/bookings/me")return route.abort("internetdisconnected");
  // Forward only to the disposable local API. Never a production network request.
  const upstream=await fetch(api+url.pathname+url.search,{method:req.method(),headers:{...(req.headers().authorization?{authorization:req.headers().authorization}:{}),...(req.headers()["content-type"]?{"content-type":req.headers()["content-type"]}:{})},...(req.postDataBuffer()?{body:req.postDataBuffer()}:{}),redirect:"error"});
  responses.push({path:url.pathname,status:upstream.status});
  const body=Buffer.from(await upstream.arrayBuffer());
  await route.fulfill({status:upstream.status,headers:{...cors,"content-type":upstream.headers.get("content-type")??"application/json"},body});
 });
 const slug=role+"-"+language+"-"+width;
 const visible=async loc=>{await loc.waitFor({state:"visible",timeout:35000});await loc.scrollIntoViewIfNeeded();const b=await loc.boundingBox();assert.ok(b&&b.x>=-2&&b.x+b.width<=width+2,slug+" horizontal bounds");};
 const login=async (account,returnToDeletion=false)=>{
  await page.goto(origin+"/login"+(returnToDeletion?"?next=%2Faccount-deletion":""),{waitUntil:"domcontentloaded"});
  const identifier=page.getByLabel(translate(language,"auth.identifier"),{exact:true});
  await visible(identifier);
  await identifier.fill(fixture.actors[account].username);
  await page.getByLabel(translate(language,"auth.password"),{exact:true}).fill(fixture.password);
  const success=page.waitForResponse(r=>r.url().includes("/api/v1/auth/login")&&r.request().method()==="POST"&&r.status()===200);
  await page.getByRole("button",{name:translate(language,"auth.login"),exact:true}).click();
  await success;await page.waitForURL(returnToDeletion?/\/account-deletion(?:[?#].*)?$/:/\/home(?:[?#].*)?$/,{timeout:35000});
 };
 const navigate=async p=>page.goto(origin+p,{waitUntil:"domcontentloaded"});
 try{
  if(role==="normal"){
   await navigate("/account-deletion");await visible(page.getByTestId("phase71-deletion-continue"));
   await page.getByTestId("phase71-deletion-continue").click();await page.waitForURL(/\/login\?/);
   await login(role,true);
   await visible(page.getByTestId("phase71-deletion-continue"));
   await page.getByTestId("phase71-deletion-continue").click();await page.waitForURL(/\/profile\/privacy(?:[?#].*)?$/);
   console.log("Phase 71 public deletion entry "+language+": unauthenticated access, safe sign-in return and authenticated privacy route passed");
  }else await login(role);
  const loggedInMs=Date.now()-started;
  if(role==="normal"){
   await navigate("/bookings");
   const panel=page.getByTestId("my-reservations-panel");
   await visible(panel.getByText("QA70 Arena",{exact:true}).first());
   await page.screenshot({path:resolve(out,slug+"-reservation.png")});
   // Simulate the booking GET failing, then restore network and reload. Session remains valid.
   networkBlocked=true;await navigate("/bookings");
   await panel.getByText(translate(language,"booking.loadBookingsError"),{exact:true}).waitFor({timeout:35000});
   networkBlocked=false;await page.reload({waitUntil:"domcontentloaded"});
   await visible(panel.getByText("QA70 Arena",{exact:true}).first());
   await navigate("/venues");
   await visible(page.getByTestId("venue-search-panel"));
   await visible(page.getByTestId("venue-name-location-search"));
   await page.screenshot({path:resolve(out,slug+"-venues.png")});
   // Direct protected admin URL must deny normal account. Use actual sign out.
   await navigate("/admin");
   await visible(page.getByText(translate(language,"phase7.admin.denied"),{exact:true}));
   await page.getByRole("button",{name:translate(language,"common.signOut"),exact:true}).click();
   await page.waitForURL(/\/login(?:[?#].*)?$/,{timeout:35000});
   await login("player");
   const scopedRead=page.waitForResponse(r=>r.url().includes("/api/v1/bookings/me")&&r.status()===200);
   await navigate("/bookings");const scopedResponse=await scopedRead;
   const scopedData=await scopedResponse.json();assert.ok(scopedData.bookings.every(b=>b.playerUserId===fixture.actors.player.id));
   await visible(page.getByTestId("my-reservations-panel"));
   assert.equal(await page.getByTestId("my-reservations-panel").getByText("QA70 Arena",{exact:true}).count(),0,"private reservation leaked across actor change");
  }else{
   await navigate("/dashboard");
   const target={owner:"owner-phase1-overview",manager:"tm-players-workspace",player:"player-overview-content",referee:"referee-overview-identity",admin:"admin-nav-menu"}[role];
   if(role==="manager"){
    // The dashboard renders the actual team name only after its live scoped team read.
    await visible(page.getByText("QA70 Team",{exact:true}).first());
   }else if(role==="admin"){
    await visible(page.getByTestId("admin-nav-menu").or(page.getByTestId("admin-nav-group-overview")).first());
   }else await visible(page.getByTestId(target));
   if(role==="referee"){
    await navigate("/dashboard/player");
    await page.waitForURL(/\/dashboard\/referee(?:[?#].*)?$/,{timeout:35000});
    await visible(page.getByTestId("referee-overview-identity"));
   }
   await page.screenshot({path:resolve(out,slug+"-dashboard.png")});
  }
  assert.deepEqual(errors,[]);
  evidence.push({role,language,width,loginAndInitialNavigationMs:loggedInMs,totalMs:Date.now()-started,liveApiResponses:responses.length,status:"pass"});
  console.log("Phase 70 live browser "+slug+" passed");
 }catch(error){await page.screenshot({path:resolve(out,slug+"-failure.png")}).catch(()=>{});throw error;}
 finally{await context.close();}
}
try{
 for(const lang of ["en","fa-AF","ps-AF"])await scenario("normal",lang,360);
 for(const role of ["owner","manager","player","referee","admin"])await scenario(role,"en",390);
 await scenario("admin","fa-AF",1280);
}finally{
 await writeFile(resolve(out,"browser-results.json"),JSON.stringify({scope:"real disposable API and PostgreSQL; Chromium only",cases:evidence},null,2));
 await browser.close();await new Promise(r=>server.close(r));
}
