import assert from "node:assert/strict";
const args=process.argv.slice(2);
const groupE=args.includes("--group-e");
const groupF=args.includes("--group-f");
const phase58=args.includes("--phase-58");
const phase59=args.includes("--phase-59");
const phase60=args.includes("--phase-60");
const expected=args.find(v=>v.startsWith("--commit="))?.slice(9);
if(expected&&!/^[a-f0-9]{12,40}$/i.test(expected))throw Error("Use the expected Git commit SHA.");
const base=new URL(args.find(value=>!value.startsWith("--"))??"https://futsal-api-u8qu.onrender.com");
if(base.protocol!=="https:" || base.username || base.password) throw new Error("Use a public HTTPS API URL without credentials.");
let version;
for(const [path,status] of [["/health","ok"],["/ready","ready"],...(groupE?[["/release/group-e","ready"]]:[]),...(groupF?[["/release/group-f","ready"]]:[]),...(phase58?[["/release/phase-58","ready"]]:[]),...(phase59?[["/release/phase-59","ready"]]:[]),...(phase60?[["/release/phase-60","ready"]]:[])]){
  const started=Date.now();
  const response=await fetch(new URL(path,base),{signal:AbortSignal.timeout(75_000),headers:{Accept:"application/json"},cache:"no-store"});
  const data=await response.json().catch(()=>null);
  console.log(JSON.stringify({endpoint:path,http:response.status,service:data?.service,status:data?.status,version:data?.version,elapsedMs:Date.now()-started}));
  assert.ok(response.ok && data?.service==="futsal-api" && data?.status===status, path+" failed");
  assert.ok(typeof data.version==="string"&&data.version.trim(),"Missing deployed version");
  if(version===undefined)version=data.version;
  assert.equal(data.version,version,"Endpoints report different deployed versions");
  if(expected)assert.ok(expected.startsWith(data.version)&&data.version.length>=12,"Deployed version differs from requested commit");
  if(path==="/release/phase-60")assert.equal(data?.phase,60,"Phase 60 deployment gate mismatch");
  if(path==="/release/phase-59")assert.equal(data?.phase,59,"Phase 59 deployment gate mismatch");
  if(path==="/release/phase-58")assert.equal(data?.phase,58,"Phase 58 deployment gate mismatch");
  if(path==="/release/group-f")assert.equal(data?.phase,55,"Group F deployment gate mismatch");
  if(path==="/release/group-e")assert.equal(data?.phase,45,"Group E deployment gate mismatch");
}
