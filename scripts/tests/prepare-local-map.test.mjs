import {test} from "node:test";
import assert from "node:assert/strict";
import {prepareFileArchive,localPmtilesUrl} from "../../apps/mobile/src/lib/prepare-local-map.ts";
const target="file:///private/maps/bundled-kabul-hash.pmtiles",source="asset://kabul.pmtiles",expected={bytes:100,md5:"hash"};
function fake(initial={},options={}){
 const files=new Map(Object.entries(initial)),events=[];
 const io={info:async uri=>files.has(uri)?{exists:true,...files.get(uri)}:{exists:false},
 copy:async(from,to)=>{events.push(["copy",from,to]);if(options.copyFails)throw Error("copy failed");files.set(to,options.badCopy?{bytes:100,size:100,md5:"bad"}:{size:100,md5:"hash"});},
 move:async(from,to)=>{events.push(["move",from,to]);files.set(to,files.get(from));files.delete(from);},
 remove:async uri=>{files.delete(uri);},mkdir:async()=>{},free:async()=>options.noSpace?0:10000000};
 return {files,io,events};
}
test("bundled map copied to verified regular file before renderer can use it",async()=>{
 const f=fake();assert.equal(await prepareFileArchive(f.io,target,expected,source),target);
 assert.deepEqual(f.events,[["copy",source,target+".copying"],["move",target+".copying",target]]);
 assert.equal(localPmtilesUrl(target),"pmtiles://"+target);assert.ok(!f.files.has(target+".copying"));
 assert.throws(()=>localPmtilesUrl(source),/Unsafe/);
});
test("verified copy reused without another copy or download",async()=>{
 const f=fake({[target]:{size:100,md5:"hash"}});assert.equal(await prepareFileArchive(f.io,target,expected,source),target);assert.deepEqual(f.events,[]);
});
test("copy failure, insufficient storage and corrupt copy never reach native renderer",async()=>{
 for(const o of [{copyFails:true},{noSpace:true},{badCopy:true}]){
  const f=fake({},o);await assert.rejects(prepareFileArchive(f.io,target,expected,source));assert.ok(!f.files.has(target+".copying"));assert.ok(!f.files.has(target));
 }
});
test("downloaded file integrity required; asset scheme rejected",async()=>{
 const f=fake({[target]:{size:100,md5:"wrong"}});await assert.rejects(prepareFileArchive(f.io,target,expected),/missing or corrupt/);await assert.rejects(prepareFileArchive(f.io,source,expected),/absolute file/);
});
