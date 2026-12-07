import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {translate} from "../packages/localization/src/index.ts";
import {subscriptionStatusKey,billingPageCount,billingColumns} from "../apps/mobile/src/components/admin/admin-subscription-display.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const locale=read("packages/localization/src/index.ts");
const keys=["allStatuses","searchSubscriptions","searchTeamSubscriptions","select","renew","expires","previous","next","unlimited","reviewHint","chooseVenue","trial","notStarted","manualPayment","unknownStatus","growth","bookings","engagement","revenue","hydrating","page","cancelSelection","duration","trialDuration","paymentTotal","selection","noVenues"];
for(const key of keys)assert.equal(locale.split('"phase67.'+key+'"').length-1,3,key);
for(const lang of ["en","fa-AF","ps-AF"]){
 for(const status of ["ALL","PENDING","ACTIVE","EXPIRED","CANCELLED","TRIAL","NOT_STARTED","NONE","RECORDED","VOIDED","future-status","__proto__"]){
  const key=subscriptionStatusKey(status),label=translate(lang,key);
  assert.equal(typeof label,"string");assert.ok(label.length);assert.notEqual(label,status);
 }
 const page=translate(lang,"phase67.page",{page:2,pages:4});assert.ok(page.includes("2")&&page.includes("4")&&!page.includes("{"));
 const payment=translate(lang,"phase67.paymentTotal",{amount:1234});assert.ok(payment.includes("1234")&&!payment.includes("{"));
}
for(const [total,pages] of [[0,1],[1,1],[20,1],[21,2],[40,2],[41,3]])assert.equal(billingPageCount(total),pages);
for(const w of [0,280,320,360,390,639])assert.equal(billingColumns(w,1),1);
assert.equal(billingColumns(640,1),2);assert.equal(billingColumns(1200,1.3),2);assert.equal(billingColumns(1400,1.5),1);
const billing=read("apps/mobile/src/components/admin/AdminBillingSection.tsx"),slots=read("apps/mobile/src/components/admin/TeamSlotsAdminSection.tsx"),ledger=read("apps/mobile/src/components/admin/AdminBillingPhase5Section.tsx"),business=read("apps/mobile/src/components/admin/AdminBusinessAnalyticsSection.tsx"),admin=read("apps/mobile/app/(app)/admin/index.tsx");
assert.ok(!billing.includes("minWidth:240")&&!billing.includes("minWidth:200"));
for(const source of [billing,slots]){
 assert.ok(source.includes("AdminSubscriptionStatus")&&source.includes("AdminSubscriptionPagination")&&source.includes("subscriptionStatusKey(v)"));
 assert.ok(!source.includes('v==="ALL"?copy.all:v'));
}
assert.ok(!slots.includes("Payment reference required"));
assert.ok(!ledger.includes("minWidth:210")&&ledger.includes('flexDirection:"column",alignItems:"stretch"'));
for(const group of ["growth","bookings","engagement","revenue"])assert.ok(business.includes('key:"'+group+'"'));
assert.ok(business.includes("billingColumns(contentWidth,fontScale)")&&business.includes("useMemo(()=>new Intl.NumberFormat"));
assert.ok(admin.includes("paddingBottom:insets.bottom")&&admin.includes("fontScale<=1.3"));
for(const path of ["apps/mobile/app/index.tsx","apps/mobile/app/(app)/_layout.tsx","apps/mobile/app/(auth)/_layout.tsx"])assert.ok(read(path).includes('status==="hydrating"||!ready')&&read(path).includes("<AccountHydrationScreen/>"));
assert.ok(read("apps/mobile/app/_layout.tsx").includes("<AuthProvider>{fontsLoaded||fontError?"));
const modal=read("apps/mobile/src/components/admin/AdminConfirmModal.tsx");
assert.ok(modal.includes("accessibilityViewIsModal")&&modal.includes("height-insets.top-insets.bottom")&&modal.includes("<ScrollView"));
assert.ok(read("apps/mobile/src/components/ui/TextField.tsx").includes("fontScale<=1.3"));
assert.ok(read("apps/mobile/src/components/ui/Button.tsx").includes("selected===undefined"));
assert.ok(read("apps/mobile/src/components/ui/PublicTopNavigation.tsx").includes("fontScale>1.3?undefined:2"));
console.log("Phase 67: 27 translated keys, status fallbacks, pagination boundaries, measured-width and large-font layout rules, hydration, keyboard and accessibility wiring passed.");
