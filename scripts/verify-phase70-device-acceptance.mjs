import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const template=JSON.parse(readFileSync(new URL("../docs/phase70-device-acceptance-template.json",import.meta.url),"utf8"));
const languages=["en","fa-AF","ps-AF"];
assert.equal(template.schema,1);
assert.equal(template.cases.length,20);
assert.equal(new Set(template.cases.map(c=>c.id)).size,20);
assert.ok(template.cases.every(c=>c.status==="pending"&&!c.evidence));
const reportPath=process.argv[2];
if(!reportPath){
 console.log("Phase 70 physical-device matrix validated; no physical-device acceptance claimed.");
}else{
 const report=JSON.parse(readFileSync(reportPath,"utf8"));
 assert.equal(report.schema,1);
 assert.deepEqual(report.cases.map(c=>c.id),template.cases.map(c=>c.id));
 for(const [i,c] of report.cases.entries()){
  assert.equal(c.domain,template.cases[i].domain);assert.equal(c.task,template.cases[i].task);
  assert.ok(["pass","fail","pending"].includes(c.status),c.id);
  assert.ok(Array.isArray(c.languages)&&c.languages.every(l=>languages.includes(l)),c.id);
  if(c.status!=="pending")assert.ok(c.observation?.trim()&&c.evidence?.trim(),c.id+" requires observations and evidence");
  if(c.status==="pass")assert.ok(c.languages.length>0,c.id+" requires at least one language");
  if(c.status==="pass"&&["70-D15","70-D16"].includes(c.id))assert.ok(languages.every(l=>c.languages.includes(l)),c.id+" requires all locales");
 }
 const passed=report.cases.filter(c=>c.status==="pass").length;
 const complete=passed===template.cases.length;
 if(complete){
  for(const key of Object.keys(template.device))assert.ok(typeof report.device?.[key]==="string"&&report.device[key].trim(),"Missing "+key);
  assert.equal(report.device.runtime,JSON.parse(readFileSync(new URL("../apps/mobile/app.json",import.meta.url),"utf8")).expo.version);assert.equal(report.device.channel,"preview");
  assert.match(report.device.updateId,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.match(report.device.apiVersion,/^[a-f0-9]{12,40}$/i);
  assert.ok(Number.isFinite(Date.parse(report.device.testedAt)));
  assert.equal(report.device.environment,"authorized-staging");
  const expected=process.argv[3];
  assert.ok(expected&&/^[a-f0-9]{12,40}$/i.test(expected),"Exact expected API commit required");
  assert.ok(expected.startsWith(report.device.apiVersion),"Device report uses a different API version");
 }
 console.log(JSON.stringify({passed,failed:report.cases.filter(c=>c.status==="fail").length,pending:report.cases.filter(c=>c.status==="pending").length,complete,scope:"operator-supplied evidence; validator does not independently authenticate screenshots"}));
 if(!complete)process.exitCode=2;
}
