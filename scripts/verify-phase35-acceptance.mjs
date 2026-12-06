import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parsePhase34Readiness,phase35Copy} from "../apps/mobile/src/lib/phase35-release.ts";
const template=JSON.parse(readFileSync(new URL("../docs/phase35-acceptance-template.json",import.meta.url),"utf8"));
const ids=Array.from({length:15},(_,i)=>"D35-"+String(i+1).padStart(2,"0"));
assert.deepEqual(template.cases.map(c=>c.id),ids);
assert.deepEqual([...new Set(template.cases.map(c=>c.group))],["35A","35B","35C","35D","35E"]);
assert.ok(template.cases.every(c=>c.status==="pending"&&!c.evidence));
const ready={service:"futsal-api",status:"ready",version:"e34a81c03338",migration:"0047"};
assert.deepEqual(parsePhase34Readiness(ready),ready);
for(const value of [null,{}, {...ready,version:"dev"},{...ready,migration:"0046"},{...ready,status:"not_ready"},{...ready,service:"other"}])assert.equal(parsePhase34Readiness(value),null);
assert.deepEqual(Object.keys(phase35Copy.en),Object.keys(phase35Copy["fa-AF"]));
assert.deepEqual(Object.keys(phase35Copy.en),Object.keys(phase35Copy["ps-AF"]));
if(process.argv[2]){
 const report=JSON.parse(readFileSync(process.argv[2],"utf8"));
 assert.equal(report.schema,1);assert.deepEqual(report.cases.map(c=>c.id),ids);
 const d=report.device??{};
 for(const key of Object.keys(template.device))assert.equal(typeof d[key],"string","Missing "+key);
 for(const c of report.cases){
  assert.ok(["pending","pass","fail"].includes(c.status),c.id);
  if(c.status!=="pending"){
   assert.ok(c.observation?.trim()&&c.evidence?.trim(),c.id+" needs observation and evidence");
   assert.ok(Array.isArray(c.languages)&&c.languages.every(l=>["en","fa-AF","ps-AF"].includes(l)),c.id+" invalid languages");
  }
  if(c.status==="pass")assert.ok(["en","fa-AF","ps-AF"].every(l=>c.languages.includes(l)),c.id+" requires three-language acceptance");
 }
 const pass=report.cases.filter(c=>c.status==="pass").length;
 if(pass===15){
  assert.ok(Object.values(d).every(v=>typeof v==="string"&&v.trim()),"Device evidence is incomplete");
  assert.equal(d.runtime,"1.0.0");assert.equal(d.channel,"preview");assert.equal(d.migration,"0047");
  assert.match(d.apiVersion,/^[a-f0-9]{12}$/);assert.match(d.updateId,/^[a-f0-9-]{36}$/i);assert.ok(Number.isFinite(Date.parse(d.testedAt)));
 }
 console.log(JSON.stringify({passed:pass,failed:report.cases.filter(c=>c.status==="fail").length,pending:report.cases.filter(c=>c.status==="pending").length,complete:pass===15}));
 if(pass!==15)process.exitCode=2;
}else console.log("Phase 35 automated evidence format, readiness parser and trilingual diagnostics verified; physical tests remain pending.");
