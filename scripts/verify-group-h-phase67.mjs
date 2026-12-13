import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {canUseInlineField,billingWide,analyticsColumns,businessMetricGroups,subscriptionStatusKey} from "../apps/mobile/src/lib/phase67-layout.ts";
import {translate,isRtlLanguage} from "../packages/localization/src/index.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
for(const width of [240,280,299])assert.equal(canUseInlineField(width,1),false);
assert.equal(canUseInlineField(300,1),true);assert.equal(canUseInlineField(340,1.5),false);assert.equal(canUseInlineField(600,2),true);
for(const width of [240,320,390,600,679])assert.equal(billingWide(width,1),false);
assert.equal(billingWide(680,1),true);assert.equal(billingWide(980,1.5),false);
assert.deepEqual([280,520,840,1280].map(w=>analyticsColumns(w,1)),[1,2,3,3]);
assert.deepEqual([320,520,840,1280].map(w=>analyticsColumns(w,2)),[1,1,1,2]);
const expected=["newUsers","newVerifiedUsers","engagedUsers","newBookings","confirmedBookings","cancelledBookings","pendingBookings","onlineBookings","posts","likes","comments","follows","reviews","recordedRevenueAfn","voidedReceiptsAfn","venueRevenueAfn","roleRevenueAfn","extraTeamRevenueAfn"];
assert.deepEqual(Object.values(businessMetricGroups).flat().sort(),expected.sort());
assert.equal(subscriptionStatusKey("constructor"),"phase67.unknownStatus");
for(const status of ["ALL","PENDING","ACTIVE","TRIAL","EXPIRED","CANCELLED","NOT_STARTED","NONE","UNKNOWN"]){
 const key=subscriptionStatusKey(status);
 for(const lang of ["en","fa-AF","ps-AF"])assert.ok(translate(lang,key)&&translate(lang,key)!==key);
}
const locale=read("packages/localization/src/index.ts");
const keys=[...new Set([...locale.matchAll(/"(phase67\.[^"]+)":/g)].map(m=>m[1]))];
assert.ok(keys.length>=20);
for(const key of keys){assert.equal(locale.split('"'+key+'"').length-1,3,key);for(const language of ["en","fa-AF","ps-AF"])assert.ok(translate(language,key,{page:2,pages:5,months:2,amount:600,hours:72}));}
assert.equal(isRtlLanguage("en"),false);assert.equal(isRtlLanguage("fa-AF"),true);assert.equal(isRtlLanguage("ps-AF"),true);
const billing=read("apps/mobile/src/components/admin/AdminBillingSection.tsx"),extra=read("apps/mobile/src/components/admin/TeamSlotsAdminSection.tsx"),button=read("apps/mobile/src/components/ui/Button.tsx"),field=read("apps/mobile/src/components/ui/TextField.tsx"),modal=read("apps/mobile/src/components/admin/AdminConfirmModal.tsx"),analytics=read("apps/mobile/src/components/admin/AdminBusinessAnalyticsSection.tsx"),root=read("apps/mobile/app/_layout.tsx"),protectedLayout=read("apps/mobile/app/(app)/_layout.tsx"),header=read("apps/mobile/src/components/ui/AppHeader.tsx");
assert.ok(billing.includes("billingWide(")&&billing.includes('flexDirection:wide?dir:"column"')&&billing.includes("subscriptionStatusKey")&&billing.includes("refreshVersion"));
assert.ok(!billing.includes("minWidth:240")&&!billing.includes("minWidth:200"));
assert.ok(extra.includes("subscriptionStatusKey(slot.status)")&&extra.includes('t("tmBilling.paymentRequired")')&&!extra.includes('"Payment reference required"'));
assert.ok(button.includes("onFocus=")&&button.includes("accessibilityState=")&&button.includes("selected?: boolean"));
assert.ok(field.includes("canUseInlineField(fieldWidth||width,fontScale)")&&field.includes("allowFontScaling"));
assert.ok(modal.includes("ScrollView")&&modal.includes("SafeAreaView")&&modal.includes("accessibilityViewIsModal")&&modal.includes('animationType={reduced?"none":"fade"}'));
assert.ok(!modal.includes("style={styles.sheet} accessible"));
assert.ok(analytics.includes("businessMetricGroups[group].map")&&analytics.includes("useMemo(()=>adminNumberFormatter(language,1)")&&read("apps/mobile/src/components/admin/admin-analytics-display.ts").includes("new Intl.NumberFormat"));
assert.ok(root.includes("if(!fontsReady||!ready)")&&root.includes("fonts and locale ready"));
assert.ok(protectedLayout.indexOf('if(status==="hydrating"')<protectedLayout.indexOf("return <Stack"));
assert.ok(header.includes("style={[styles.header,compact&&styles.compactHeader]}")&&header.includes("style={styles.drawerHeader}")&&header.includes("accessibilityViewIsModal"));
assert.ok(read("apps/mobile/app/(app)/admin/index.tsx").includes("width >= 980*Math.max(1,fontScale)"));
console.log("Phase 67: responsive breakpoints, all 18 metrics, typed translations, accessibility and hydration safeguards verified.");
