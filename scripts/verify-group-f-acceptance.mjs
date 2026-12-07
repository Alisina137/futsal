import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const template=JSON.parse(readFileSync(new URL("../docs/group-f-acceptance-template.json",import.meta.url),"utf8"));
const ids=Array.from({length:15},(_,i)=>"F55-"+String(i+1).padStart(2,"0"));
const locales=["en","fa-AF","ps-AF"];
assert.deepEqual(template.cases.map(c=>c.id),ids);
assert.deepEqual([...new Set(template.cases.map(c=>c.group))],["55A","55B","55C","55D","55E"]);
assert.ok(template.cases.every(c=>c.status==="pending"&&!c.evidence));
if(process.argv[2]){
  const report=JSON.parse(readFileSync(process.argv[2],"utf8"));
  assert.equal(report.schema,1);assert.deepEqual(report.cases.map(c=>c.id),ids);
  for(const [i,c] of report.cases.entries()){
    assert.equal(c.group,template.cases[i].group);assert.equal(c.task,template.cases[i].task);
    assert.ok(["pass","fail","pending"].includes(c.status),c.id);
    if(c.status!=="pending"){
      assert.ok(c.observation?.trim()&&c.evidence?.trim(),c.id+" requires evidence");
      assert.ok(Array.isArray(c.languages)&&c.languages.every(l=>locales.includes(l)),c.id+" language invalid");
    }
    if(c.status==="pass")assert.ok(locales.every(l=>c.languages.includes(l)),c.id+" requires all three languages");
  }
  const passed=report.cases.filter(c=>c.status==="pass").length;
  if(passed===ids.length){
    const d=report.device??{};
    for(const key of Object.keys(template.device))assert.ok(typeof d[key]==="string"&&d[key].trim(),"Missing "+key);
    assert.equal(d.runtime,"1.0.0");assert.equal(d.channel,"preview");
    assert.match(d.apiVersion,/^[a-f0-9]{12,40}$/i);
    assert.match(d.updateId,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i);
    assert.ok(Number.isFinite(Date.parse(d.testedAt)));
  }
  console.log(JSON.stringify({passed,failed:report.cases.filter(c=>c.status==="fail").length,pending:report.cases.filter(c=>c.status==="pending").length,complete:passed===ids.length}));
  if(passed!==ids.length)process.exitCode=2;
}else console.log("Group F acceptance template validated. Physical acceptance is NOT asserted.");
