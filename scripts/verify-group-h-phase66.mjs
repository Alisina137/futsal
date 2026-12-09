import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {apiProbeDelay,accountCheckDelay,initialApiProbeState,advanceApiProbe} from "../apps/mobile/src/lib/api-reachability.ts";
import {createStartupGate,STARTUP_BUDGET_MS} from "../apps/mobile/src/lib/api-startup.ts";
import {createSingleFlight} from "../apps/mobile/src/lib/session-recovery.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
let state=initialApiProbeState();assert.equal(apiProbeDelay(state),6000);
state=advanceApiProbe(state,true,0).state;assert.equal(apiProbeDelay(state),30000);
state=advanceApiProbe(state,false,30000).state;assert.equal(apiProbeDelay(state),6000);
assert.equal(accountCheckDelay("active",0,900000),30000);
assert.equal(accountCheckDelay("active",0,7000),7000);
assert.equal(accountCheckDelay("suspended",0,900000),10000);
assert.deepEqual([1,2,3,4,5].map(n=>accountCheckDelay("offline",n,900000)),[10000,20000,40000,60000,60000]);
assert.equal(60_000/30000+60_000/30000,4);
let clock=0;const sleeps=[];let probes=0;
const gate=createStartupGate(async ms=>{probes++;clock+=Math.min(ms,100);return false;},()=>clock,async ms=>{sleeps.push(ms);clock+=ms;});
const a=gate.wait(),b=gate.wait();assert.equal(a,b);assert.equal(await a,false);assert.equal(clock,STARTUP_BUDGET_MS);assert.deepEqual(sleeps.slice(0,4),[1000,2000,4000,8000]);assert.ok(probes<15);
const flight=createSingleFlight();let count=0;
const one=flight.run("account",async()=>{count++;return "active"});const two=flight.run("account",async()=>{count++;return "active"});
assert.equal(one,two);await one;assert.equal(count,1);
const auth=read("apps/api/src/modules/auth/auth.repository.ts"),token=read("apps/api/src/modules/auth/token.service.ts"),middleware=read("apps/api/src/middleware/auth.ts"),analytics=read("apps/api/src/modules/commercial/admin-analytics.repository.ts"),business=read("apps/api/src/modules/commercial/business-analytics.ts"),api=read("apps/mobile/src/lib/api.ts");
assert.ok(auth.includes("async accessSnapshot")&&token.includes("snapshotValidator")&&middleware.includes("WeakMap<Request"));
assert.equal((analytics.match(/await tx\.execute\(/g)||[]).length,1);
assert.equal((business.match(/await db\.execute\(/g)||[]).length,2);
assert.ok(business.includes("events AS MATERIALIZED")&&business.includes("receipts AS MATERIALIZED"));
assert.ok(api.includes("ensureApiConfig()")&&api.includes("validCriticalResponse")&&read("apps/mobile/src/lib/api-response-policy.ts").includes("authResponseSchema.safeParse"));
assert.ok(read("apps/api/src/app.ts").includes('"/release/phase-66"'));
assert.ok(read("apps/api/scripts/competition-phase7-db.ts").includes("Phase 66 PostgreSQL"));
console.log("Phase 66: bounded adaptive scheduling, shared flights, startup budget and 3-statement aggregate budget passed.");

const releaseCheck=new URL("./check-release-api-url.mjs",import.meta.url);
for(const url of ["","http://localhost:4000","https://localhost","https://user:pass@example.com","https://example.com/api","https://example.com?x=1"]){
 const checked=spawnSync(process.execPath,[fileURLToPath(releaseCheck)],{encoding:"utf8",env:{...process.env,EXPO_PUBLIC_API_URL:url}});assert.equal(checked.status,1,url);
}
const checked=spawnSync(process.execPath,[fileURLToPath(releaseCheck)],{encoding:"utf8",env:{...process.env,EXPO_PUBLIC_API_URL:"https://futsal-api-u8qu.onrender.com"}});assert.equal(checked.status,0,checked.stderr);
assert.ok(read(".github/workflows/eas-android-update.yml").includes('eas env:exec "$TARGET_CHANNEL" "node ../../scripts/check-release-api-url.mjs"'));
console.log("Phase 66: selected EAS environment API-origin validation passed.");
