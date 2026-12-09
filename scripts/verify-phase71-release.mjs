import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loginDestination} from "../apps/mobile/src/lib/login-destination.ts";
const read=path=>JSON.parse(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
const template=read("docs/store/phase71-release-evidence-template.json");
const app=read("apps/mobile/app.json").expo,eas=read("apps/mobile/eas.json"),pkg=read("apps/mobile/package.json");
assert.equal(app.android.package,template.packageName);
assert.equal(app.version,template.runtime);
assert.equal(app.runtimeVersion.policy,"appVersion");
assert.match(pkg.dependencies.expo,/^~57\./);
assert.equal(eas.cli.appVersionSource,"remote");
assert.equal(eas.build.production.android.buildType,"app-bundle");
assert.equal(eas.build.production.channel,"production");
assert.equal(eas.build.production.environment,"production");
assert.equal(eas.build.production.autoIncrement,true);
assert.equal(eas.build.preview.android.buildType,"apk");
assert.equal(eas.build.preview.channel,"preview");
assert.equal(eas.build.preview.environment,"preview");
assert.equal(template.schema,1);
assert.equal(template.gates.length,10);
assert.equal(new Set(template.gates.map(g=>g.id)).size,10);
assert.ok(template.gates.every(g=>g.status==="pending"&&!g.evidence));
for(const next of [undefined,null,["/admin"],"https://evil.invalid","//evil.invalid","/owner/settings","/account-deletion?redirect=https://evil.invalid"]){
 assert.equal(loginDestination(next,false),"/home");
 assert.equal(loginDestination(next,true),"/admin");
}
assert.equal(loginDestination("/admin",false),"/admin");
assert.equal(loginDestination("/account-deletion",false),"/account-deletion");
assert.equal(loginDestination("/account-deletion",true),"/admin");
export function validateProductionEvidence(report,expected){
 assert.match(expected??"",/^[a-f0-9]{40}$/i,"Exact candidate commit required");
 assert.equal(report.schema,template.schema);
 assert.equal(report.candidateCommit,expected,"Evidence must refer to exact candidate");
 for(const field of ["packageName","runtime","channel"])assert.equal(report[field],template[field],field);
 assert.ok(typeof report.approvedBy==="string"&&report.approvedBy.trim()&&report.approvedBy.length<=120,"Owner approval reference required");
 assert.ok(Number.isFinite(Date.parse(report.approvedAt))&&Date.parse(report.approvedAt)<=Date.now(),"Valid approval timestamp required");
 assert.deepEqual(report.gates.map(g=>g.id),template.gates.map(g=>g.id));
 for(const [i,g] of report.gates.entries()){
  assert.equal(g.description,template.gates[i].description);
  assert.equal(g.status,"pass",g.id+" is not approved");
  assert.ok(typeof g.evidence==="string"&&g.evidence.trim()&&g.evidence.length<=500,g.id+" evidence reference required");
 }
}
if(process.argv[2]||process.env.PHASE71_RELEASE_EVIDENCE){
 const report=process.env.PHASE71_RELEASE_EVIDENCE?JSON.parse(process.env.PHASE71_RELEASE_EVIDENCE):JSON.parse(readFileSync(process.argv[2],"utf8"));
 validateProductionEvidence(report,process.env.GITHUB_SHA??process.argv[3]);
 console.log("Production evidence manifest accepted; operator assertions are not independent proof of compliance.");
}else{
 // Synthetic validator behavior tests only, never an actual approval.
 const expected="a".repeat(40),valid={...template,candidateCommit:expected,approvedBy:"CI synthetic",approvedAt:"2026-01-01T00:00:00Z",gates:template.gates.map(g=>({...g,status:"pass",evidence:"synthetic-test-only"}))};
 validateProductionEvidence(valid,expected);
 assert.throws(()=>validateProductionEvidence(template,expected));
 assert.throws(()=>validateProductionEvidence(valid,"b".repeat(40)));
 assert.throws(()=>validateProductionEvidence({...valid,gates:valid.gates.map((g,i)=>i===0?{...g,status:"pending"}:g)},expected));
 assert.throws(()=>validateProductionEvidence({...valid,gates:valid.gates.map((g,i)=>i===0?{...g,evidence:""}:g)},expected));
 console.log("Phase 71 static EAS config, safe login routing and fail-closed evidence validation passed. Store approval NOT asserted.");
}
