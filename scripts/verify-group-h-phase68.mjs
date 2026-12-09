import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {apiQueryParams} from "../apps/mobile/src/lib/api-query.ts";
import {adminPageCount,adminPageState} from "../apps/mobile/src/lib/admin-pagination.ts";
import {adminNumberFormatter} from "../apps/mobile/src/components/admin/admin-analytics-display.ts";
import {validCriticalResponse,isSafeRead} from "../apps/mobile/src/lib/api-response-policy.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

test("API filter encoding preserves legacy omission rules and values",()=>{
  const input={q:"کابل + A&B",page:2,enabled:false,zero:0,none:null,blank:"",spaces:"  ",missing:undefined};
  const expected=new URLSearchParams();
  for(const [key,value] of Object.entries(input))if(value!==undefined)expected.set(key,String(value));
  assert.equal(apiQueryParams(input).toString(),expected.toString());
  const nonblank=new URLSearchParams();
  for(const [key,value] of Object.entries(input))if(value!==undefined&&value!==null&&String(value).trim()!=="")nonblank.set(key,String(value));
  assert.equal(apiQueryParams(input,true).toString(),nonblank.toString());
  assert.equal(apiQueryParams(input).get("q"),input.q);
  assert.equal(apiQueryParams(input,true).get("enabled"),"false");
  assert.equal(apiQueryParams(input,true).get("zero"),"0");
  assert.equal(apiQueryParams(input,true).has("blank"),false);
});
test("subscription pagination preserves empty, first, middle, last and busy states",()=>{
  assert.equal(adminPageCount(0,20),1);
  assert.deepEqual(adminPageState(1,0,20),{pages:1,previousDisabled:true,nextDisabled:true});
  assert.deepEqual(adminPageState(1,41,20),{pages:3,previousDisabled:true,nextDisabled:false});
  assert.deepEqual(adminPageState(2,41,20),{pages:3,previousDisabled:false,nextDisabled:false});
  assert.deepEqual(adminPageState(3,41,20),{pages:3,previousDisabled:false,nextDisabled:true});
  assert.deepEqual(adminPageState(2,41,20,true),{pages:3,previousDisabled:true,nextDisabled:true});
  assert.equal(adminPageCount(40,20),2);
});
test("shared helpers are wired into the actual production call sites",()=>{
  const billing=read("apps/mobile/src/components/admin/AdminBillingSection.tsx");
  const slots=read("apps/mobile/src/components/admin/TeamSlotsAdminSection.tsx");
  const root=read("apps/mobile/app/(app)/admin/index.tsx");
  const api=read("apps/mobile/src/lib/api.ts");
  assert.match(billing,/SubscriptionsSectionProps/);
  assert.doesNotMatch(billing,/\}: any\)/);
  assert.doesNotMatch(root,/roleSubscriptions=\{|setRoleSubscriptions\(/);
  assert.equal((billing.match(/<SubscriptionPagination /g)??[]).length,2);
  assert.match(slots,/<SubscriptionPagination /);
  assert.ok((api.match(/apiQueryParams\(filters/g)??[]).length>=7);
  assert.match(api,/path\.startsWith\("\/api\/v1\/admin\/"\)/);
  assert.match(read("apps/mobile/src/components/admin/AdminBillingPhase5Section.tsx"),/action:AdminAction/);
});

test("shared analytics formatting matches original locale and precision",()=>{
 for(const lang of ["en","fa-AF","ps-AF"])for(const digits of [undefined,0,1]){
  const previous=new Intl.NumberFormat(lang==="en"?"en-US":lang,digits===undefined?undefined:{maximumFractionDigits:digits});
  const current=adminNumberFormatter(lang,digits);
  for(const value of [0,1,1234.56,-1234.56,1000000])assert.equal(current.format(value),previous.format(value));
 }
});

test("critical response checks reject invalid auth, booking and admin payloads",()=>{
  for(const [path,method] of [
    ["/api/v1/auth/register","POST"],["/api/v1/auth/login","POST"],["/api/v1/auth/refresh","POST"],
    ["/api/v1/users/me","GET"],["/api/v1/admin/analytics?days=30","GET"],
    ["/api/v1/admin/billing/report?from=2026-01-01","GET"],["/api/v1/venues/test/availability?day=2026-12-09","GET"],
    ["/api/v1/bookings","POST"]]){
      for(const body of [null,{},[],{user:null},{booking:null},"html"])assert.equal(validCriticalResponse(path,body,method),false,path);
  }
  assert.equal(validCriticalResponse("/api/v1/bookings",{},"GET"),true);
  assert.equal(validCriticalResponse("/api/v1/public/test",{},"GET"),true);
  assert.equal(isSafeRead({}),true);
  for(const method of ["GET","HEAD","get","head"])assert.equal(isSafeRead({method}),true);
  for(const method of ["POST","PUT","PATCH","DELETE"])assert.equal(isSafeRead({method}),false);
});
