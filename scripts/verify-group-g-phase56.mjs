import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const root=read("apps/mobile/app/(app)/admin/index.tsx");
const billing=read("apps/mobile/src/components/admin/AdminBillingSection.tsx");
const dash=read("apps/mobile/src/components/admin/AdminDashboardSection.tsx");
const analytics=read("apps/mobile/src/components/admin/AdminAnalyticsSection.tsx");
const side=read("apps/mobile/src/components/admin/AdminSidebar.tsx");
const db=read("apps/api/src/modules/commercial/admin-analytics.repository.ts");
for(const marker of ['session?.user.id','<AdminWorkspace key=','actionLock.current','setUsers([])','setPayments([]);setPaymentVenueId("")','<Fragment key={manualRefresh}','scrollRef.current?.scrollTo','setPending(null);setConfirmError(null);setReason("")'])assert.ok(root.includes(marker),marker);
// Role and venue pages now belong to the subscription section, not the workspace.
assert.ok(billing.includes("setRoles([])")&&billing.includes("setVenueRows([])")&&billing.includes("ctrl.abort()")&&billing.includes("[token,q,status,rolePage,revision,refreshVersion]")&&billing.includes("[token,q,status,venuePage,revision,refreshVersion]"));
assert.ok(dash.includes('count:a.pendingBookings,section:"reservations"'));
assert.ok(dash.includes("data.generatedAt")&&dash.includes('width<420')&&dash.includes('isRTL?"row-reverse":"row"'));
for(const source of [dash,analytics])assert.ok(source.includes('if(!data)return <View')&&source.includes('<AdminPeriodPicker value={days} onChange={onDays}/>'));
assert.ok(side.includes("if(id===activeGroup)return"));
assert.ok(db.includes('this.db.transaction(async tx=>')&&db.includes('isolationLevel:"repeatable read",accessMode:"read only"'));
assert.ok(!db.includes("this.db.select")&&!db.includes("Promise.all"));
console.log("Group G Phase 56: account scope, refresh, action guards, RTL, queues and snapshot wiring verified.");
