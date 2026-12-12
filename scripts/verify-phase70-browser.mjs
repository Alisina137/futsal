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
  const upstream=await fetch(api+url.pathname+url.search,{method:req.method(),headers:{origin:"https://phase70.invalid","x-forwarded-for":"198.51.100."+String(10+["normal","owner","manager","player","referee","admin","staff","competition"].indexOf(role)),...(req.headers().authorization?{authorization:req.headers().authorization}:{}),...(req.headers()["content-type"]?{"content-type":req.headers()["content-type"]}:{})},...(req.postDataBuffer()?{body:req.postDataBuffer()}:{}),redirect:"error"});
  responses.push({path:url.pathname,status:upstream.status});
  const body=Buffer.from(await upstream.arrayBuffer());
  await route.fulfill({status:upstream.status,headers:{...cors,"content-type":upstream.headers.get("content-type")??"application/json"},body});
 });
 const slug=role+"-"+language+"-"+width;
 const visible=async loc=>{await loc.waitFor({state:"visible",timeout:35000});await loc.scrollIntoViewIfNeeded();const b=await loc.boundingBox();assert.ok(b&&b.x>=-2&&b.x+b.width<=width+2,slug+" horizontal bounds");};
 const navigate=async p=>page.goto(origin+p,{waitUntil:"domcontentloaded"});
 const fill=async account=>{
  await visible(page.getByLabel(translate(language,"auth.identifier"),{exact:true}));
  await page.getByLabel(translate(language,"auth.identifier"),{exact:true}).fill(fixture.actors[account].username);
  await page.getByLabel(translate(language,"auth.password"),{exact:true}).fill(fixture.password);
 };
 const login=async account=>{
  await navigate("/login");await fill(account);
  const expected=["owner","admin","competition"].includes(account)?200:403;
  const reply=page.waitForResponse(r=>r.url().includes("/api/v1/auth/login")&&r.request().method()==="POST");
  await page.getByRole("button",{name:translate(language,"auth.login"),exact:true}).click();
  const response=await reply;assert.equal(response.status(),expected);
  if(expected===403){
    await visible(page.getByText(translate(language,"phase76.webDenied"),{exact:true}));
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("leaguekick.auth.session.v1")),null);
    await navigate("/admin");await page.waitForURL(/\/login(?:[?#].*)?$/,{timeout:35000});
    return;
  }
  const result=await response.json();assert.equal(result.clientPlatform,"WEB");
  await page.waitForURL(/\/(admin|owner\/overview|dashboard)(?:[?#].*)?$/,{timeout:35000});
 };
 try{
  if(role==="normal"){
    await navigate("/account-deletion");
    await visible(page.getByTestId("phase76-deletion-submit"));
    if(language==="en"){
      await fill("deletion");
      await page.getByRole("button",{name:translate(language,"phase76.deletionConfirm"),exact:true}).click();
      const reply=page.waitForResponse(r=>r.url().includes("/api/v1/trust/public/account-deletion")&&r.request().method()==="POST");
      await page.getByTestId("phase76-deletion-submit").click();const response=await reply;
      assert.equal(response.status(),202);const body=await response.json();assert.ok(body.id);assert.ok(!body.accessToken&&!body.refreshToken);
      await visible(page.getByTestId("phase76-deletion-result"));
      assert.equal(await page.evaluate(()=>sessionStorage.getItem("leaguekick.auth.session.v1")),null);
    }
  }
  await login(role);
  const loggedInMs=Date.now()-started;
  if(role==="owner"||role==="admin"||role==="competition"){
    // Wait for tab-scoped persistence, then verify the real browser restores it.
    await page.waitForFunction(()=>Boolean(sessionStorage.getItem("leaguekick.auth.session.v1")));
    await page.reload({waitUntil:"domcontentloaded"});
    await page.waitForURL(/\/(admin|owner\/overview|dashboard)(?:[?#].*)?$/,{timeout:35000});
    assert.equal(await page.evaluate(()=>localStorage.getItem("leaguekick.auth.session.v1")),null);
    if(role==="owner"){
      await visible(page.getByTestId("owner-phase1-overview"));
      if(width>=1024){
        const sidebar=page.getByTestId("phase77-owner-sidebar"),header=page.getByTestId("phase77-owner-header");
        await visible(sidebar);await visible(header);await visible(page.getByTestId("phase77-owner-metrics"));
        const bar=await sidebar.boundingBox();assert.ok(bar);
        assert.ok(language==="en"?bar.x<5:bar.x+bar.width>=width-5,"RTL sidebar edge");
        const nav=async(key,path)=>{
          await page.getByTestId("phase77-nav-"+key).click();
          await page.waitForURL(u=>u.pathname===path,{timeout:35000});
          await visible(header);
          await page.waitForFunction(id=>{const item=document.querySelector('[data-testid="'+id+'"]');return item&&getComputedStyle(item).backgroundColor==="rgb(232, 240, 255)";},"phase77-nav-"+key,{timeout:10000});
        };
        await page.screenshot({path:resolve(out,slug+"-owner-desktop.png")});
        await nav("bookings","/owner/bookings");
        await visible(page.getByTestId("owner-phase3-booking-"+fixture.bookingId));
        await nav("customers","/owner/customers");await visible(page.getByTestId("owner-phase32-customers"));
        await nav("weekly","/owner/timetable/weekly");await visible(page.getByTestId("owner-weekly-header"));
        await nav("competitions","/owner/competitions");await visible(page.getByTestId("owner-phase5-competition-controls"));
        await nav("posts","/owner/posts");await visible(page.getByTestId("owner-media-create-entry"));
        await nav("profile","/owner/media-profile");await visible(page.getByTestId("owner-phase6-public-profile"));
        await nav("analytics","/owner/analytics");await visible(page.getByText(translate(language,"phase7.analytics.title"),{exact:true}));
        await nav("referees","/owner/referees");await visible(page.getByText(translate(language,"roles.venueRefereesTitle"),{exact:true}));
        await nav("staff","/owner/staff");await visible(page.getByTestId("phase85-staff-screen"));await visible(page.getByText("QA85 Staff Edited",{exact:true}));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"staff screen no overflow");
        await page.screenshot({path:resolve(out,slug+"-phase85-staff.png")});
        await nav("settings","/owner/settings");await visible(page.getByText(translate(language,"venueSettings.title"),{exact:true}).last());
        await nav("overview","/owner/overview");await visible(page.getByTestId("owner-phase1-overview"));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"no document overflow");
      }else{
        assert.equal(await page.getByTestId("phase77-owner-sidebar").count(),0);
        await visible(page.getByTestId("owner-phase1-main-nav"));
      }
      await navigate("/admin");await page.waitForURL(/\/dashboard(?:[?#].*)?$/,{timeout:35000});
      await visible(page.getByTestId("phase76-venue-owner"));
    }else if(role==="admin"){
      await visible(page.getByTestId("phase79-admin-web-workspace"));
      await visible(page.getByTestId("admin-nav-menu").or(page.getByTestId("admin-nav-group-overview")).first());
      if(width>=1024&&language==="en"){
        const menu=page.getByTestId("admin-nav-menu");
        if(await menu.isVisible())await menu.click();
        if(!await page.getByTestId("admin-nav-subscriptions").isVisible())await page.getByTestId("admin-nav-group-commercial").click();
        await page.getByTestId("admin-nav-subscriptions").click();
        const input=page.getByTestId("phase84-price-COMPETITION_ADMIN"),save=page.getByTestId("phase84-save-COMPETITION_ADMIN");
        await visible(input);
        assert.equal(await input.inputValue(),"500");
        async function changePrice(expected,next){
          await input.fill(String(next));
          await save.click();
          await visible(page.getByTestId("phase67-confirm-dialog"));
          const reply=page.waitForResponse(r=>r.url().includes("/api/v1/admin/role-subscription-prices/COMPETITION_ADMIN")&&r.request().method()==="PUT");
          await page.getByTestId("phase67-confirm-submit").click();
          const response=await reply;
          assert.equal(response.status(),200);
          assert.deepEqual(response.request().postDataJSON(),{monthlyPriceAfn:next,expectedMonthlyPriceAfn:expected});
          assert.equal((await response.json()).prices.COMPETITION_ADMIN,next);
          await page.getByTestId("phase67-confirm-dialog").waitFor({state:"hidden"});
          await page.waitForFunction(v=>document.querySelector('[data-testid="phase84-price-COMPETITION_ADMIN"]')?.value===String(v),next);
        }
        await changePrice(500,550);
        await changePrice(550,500);
        await page.screenshot({path:resolve(out,slug+"-phase84-price-editor.png")});
      }
      await navigate("/owner/overview");await page.waitForURL(/\/dashboard(?:[?#].*)?$/,{timeout:35000});
      await visible(page.getByTestId("phase76-platform-admin"));
    }else{
      await visible(page.getByTestId("phase76-competition-admin"));
      await page.getByTestId("phase76-competition-admin").click();
      await page.waitForURL(/\/competition-admin$/,{timeout:35000});
      await visible(page.getByTestId("phase78-open-"+fixture.competitionId));
      await page.getByRole("button",{name:translate(language,"roles.manageSubscription"),exact:true}).click();
      await page.waitForURL(/\/role-subscriptions\/competition-admin(?:[?#].*)?$/,{timeout:35000});
      const detail=page.getByTestId("phase84-subscription-detail");
      await visible(detail.getByText("500 AFN",{exact:true}));
      await visible(detail.getByText(translate(language,"roles.subscription.ACTIVE"),{exact:true}));
      await visible(detail.getByText(translate(language,"roles.accessEndsAt"),{exact:true}));
      await page.screenshot({path:resolve(out,slug+"-phase84-subscription.png")});
      await detail.getByRole("button",{name:translate(language,"phase78.workspace"),exact:true}).click();
      await page.waitForURL(/\/competition-admin$/,{timeout:35000});
      await visible(page.getByTestId("phase78-open-"+fixture.competitionId));
      assert.equal(await page.getByTestId("phase78-open-"+fixture.unassignedCompetitionId).count(),0);
      await page.getByTestId("phase78-open-"+fixture.competitionId).click();
      await visible(page.getByTestId("phase78-tab-fixtures"));
      await page.getByTestId("phase78-tab-fixtures").click();
      await visible(page.getByText("3 : 1",{exact:true}));
      await navigate("/competition-admin/"+fixture.unassignedCompetitionId);
      await visible(page.getByRole("alert"));
      assert.equal(await page.getByTestId("phase78-tab-fixtures").count(),0);
      await navigate("/owner/overview");await page.waitForURL(/\/dashboard(?:[?#].*)?$/,{timeout:35000});
      await visible(page.getByTestId("phase76-competition-admin"));
    }
    await navigate("/bookings");await page.waitForURL(/\/dashboard(?:[?#].*)?$/,{timeout:35000});
    await visible(page.getByTestId("phase76-management"));
    assert.equal(await page.evaluate(()=>localStorage.getItem("leaguekick.auth.session.v1")),null);
    await page.getByRole("button",{name:translate(language,"common.signOut"),exact:true}).click();
    await page.waitForURL(/\/login(?:[?#].*)?$/,{timeout:35000});
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("leaguekick.auth.session.v1")),null);
  }
  await page.screenshot({path:resolve(out,slug+"-platform.png")});
  assert.deepEqual(errors,[]);
  evidence.push({role,language,width,loginAndInitialNavigationMs:loggedInMs,totalMs:Date.now()-started,liveApiResponses:responses.length,status:"pass"});
  console.log("Phase 70 live browser "+slug+" passed");
 }catch(error){await page.screenshot({path:resolve(out,slug+"-failure.png")}).catch(()=>{});throw error;}
 finally{await context.close();}
}
try{
 for(const lang of ["en","fa-AF","ps-AF"])await scenario("normal",lang,360);
 for(const role of ["owner","manager","player","referee","admin","staff","competition"])await scenario(role,"en",390);
 for(const lang of ["en","fa-AF","ps-AF"])await scenario("admin",lang,1280);
 for(const lang of ["fa-AF","ps-AF"])for(const role of ["manager","player","referee","staff"])await scenario(role,lang,390);
 for(const lang of ["en","fa-AF","ps-AF"])await scenario("owner",lang,1280);
 for(const lang of ["en","fa-AF","ps-AF"])await scenario("competition",lang,1280);
}finally{
 await writeFile(resolve(out,"browser-results.json"),JSON.stringify({scope:"real disposable API and PostgreSQL; Chromium only; no physical Android assertion",cases:evidence},null,2));
 await browser.close();await new Promise(r=>server.close(r));
}
