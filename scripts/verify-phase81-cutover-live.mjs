import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
const base="https://futsal-api-u8qu.onrender.com";
const expected=process.env.GITHUB_SHA;
assert.match(expected??"",/^[a-f0-9]{40}$/);
const identifier="phase81_"+randomBytes(12).toString("hex");
const password="Probe!"+randomBytes(18).toString("hex");
const refreshToken=randomBytes(48).toString("base64url");
async function check(path,body,status,code,origin){
 const headers={"content-type":"application/json",accept:"application/json",...(origin?{origin}: {})};
 const response=await fetch(base+path,{method:"POST",headers,body:JSON.stringify(body),signal:AbortSignal.timeout(30000),cache:"no-store"});
 const data=await response.json();
 const actual=data?.error?.code??data?.code;
 console.log(JSON.stringify({path,scope:body.clientPlatform??"LEGACY",http:response.status,code:actual}));
 assert.equal(response.status,status,path);
 assert.equal(actual,code,path);
}
const login="/api/v1/auth/login",refresh="/api/v1/auth/refresh";
// Intentionally invalid credentials; no registration or successful writes in production.
await check(login,{identifier,password},401,"SESSION_PLATFORM_MISMATCH");
await check(refresh,{refreshToken},401,"SESSION_PLATFORM_MISMATCH");
for(const clientPlatform of ["MOBILE","WEB"]){
 await check(login,{identifier,password,clientPlatform},401,"INVALID_CREDENTIALS");
 await check(refresh,{refreshToken,clientPlatform},401,"INVALID_REFRESH_TOKEN");
}
await check(login,{identifier,password,clientPlatform:"MOBILE"},403,"WEB_SCOPE_REQUIRED","https://futsal-web-efbt.onrender.com");
const ready=await fetch(base+"/ready",{signal:AbortSignal.timeout(30000),cache:"no-store"});
const state=await ready.json();
assert.equal(ready.status,200);assert.equal(state.status,"ready");assert.equal(state.service,"futsal-api");
assert.ok(typeof state.version==="string"&&state.version.length>=12&&expected.startsWith(state.version));
console.log("Phase 81 production strict-scope smoke passed; scoped invalid credentials rejected normally, legacy requests denied, exact API readiness confirmed.");
