import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const template=JSON.parse(readFileSync(new URL("../docs/phase102-device-performance-template.json",import.meta.url),"utf8"));
assert.equal(template.schema,1);
assert.equal(template.cases.length,10);assert.equal(new Set(template.cases.map(c=>c.id)).size,10);
assert.ok(template.cases.every(c=>c.status==="pending"&&!c.evidence));
const path=process.argv[2];
if(!path){console.log("Phase 102 Android evidence template validated; physical acceptance not claimed.");}
else{
 const report=JSON.parse(readFileSync(path,"utf8"));
 assert.equal(report.schema,1);
 assert.deepEqual(report.cases.map(c=>c.id),template.cases.map(c=>c.id));
 for(const [i,c] of report.cases.entries()){
  assert.equal(c.domain,template.cases[i].domain);assert.equal(c.task,template.cases[i].task);
  assert.ok(["pass","fail","pending"].includes(c.status),c.id);
  if(c.status!=="pending")assert.ok(c.observation?.trim()&&c.evidence?.trim(),c.id);
 }
 const passed=report.cases.filter(c=>c.status==="pass").length;
 const complete=passed===template.cases.length;
 if(complete){
  for(const key of Object.keys(template.device))assert.ok(typeof report.device?.[key]==="string"&&report.device[key].trim(),key);
  assert.equal(report.device.runtime,"1.1.0");assert.equal(report.device.channel,"preview");
  assert.equal(report.device.environment,"authorized-staging");
  assert.ok(Number.isFinite(Date.parse(report.device.testedAt)));
  assert.match(report.device.updateId,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  const expected=process.argv[3],update=process.argv[4];
  assert.ok(expected&&/^[a-f0-9]{40}$/i.test(expected),"Exact expected API commit required");
  assert.match(report.device.apiVersion,/^[a-f0-9]{12,40}$/i);
  assert.ok(expected.startsWith(report.device.apiVersion));
  assert.equal(report.device.updateId,update,"Exact expected OTA update ID required");
  const m=report.measurements;
  for(const key of ["coldOpenMs","warmReturnMs"])assert.ok(Array.isArray(m[key])&&m[key].length>=10&&m[key].every(x=>Number.isFinite(x)&&x>=0),key);
  assert.ok(Number.isFinite(m.scrollJankPercent)&&m.scrollJankPercent>=0&&m.scrollJankPercent<=100);
  assert.ok(Number.isFinite(m.peakMemoryMiB)&&m.peakMemoryMiB>0);
  const median=a=>{const x=[...a].sort((a,b)=>a-b);return x.length%2?x[x.length>>1]:(x[x.length/2-1]+x[x.length/2])/2;};
  console.log(JSON.stringify({coldMedianMs:median(m.coldOpenMs),warmMedianMs:median(m.warmReturnMs),scrollJankPercent:m.scrollJankPercent,peakMemoryMiB:m.peakMemoryMiB}));
 }
 console.log(JSON.stringify({passed,failed:report.cases.filter(c=>c.status==="fail").length,pending:report.cases.filter(c=>c.status==="pending").length,complete,scope:"operator-provided evidence; physical measurement not independently authenticated"}));
 if(!complete)process.exitCode=2;
}
