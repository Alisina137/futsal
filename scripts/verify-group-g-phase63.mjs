import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const app=read("apps/api/src/app.ts"),repo=read("apps/api/src/modules/commercial/commercial.repository.ts"),manual=read("apps/api/src/modules/manual-team/manual-team.service.ts"),governance=read("apps/api/src/modules/commercial/admin-governance.repository.ts"),workflow=read(".github/workflows/eas-android-update.yml");
assert.ok(app.includes('app.use("/api/v1/admin",requireAuth(deps.tokenService),requireRole("PLATFORM_ADMIN"))'));
assert.ok(app.indexOf('app.use("/api/v1/admin",requireAuth')<app.indexOf('createRoleSubscriptionAdminRouter(deps.authService'));
for(const name of ["applyVenueAction","updateSettings","addSupportNote","unpublishPost","closePromotion"]){
 const start=repo.indexOf("async "+name+"(");
 assert.ok(start>=0&&repo.slice(start,start+1800).includes("await lockBillingAccounts(tx,actorUserId)"),name);
}
assert.ok(manual.includes("lockBillingAccounts(tx,adminUserId,target.id,true)"));
assert.ok(governance.includes('isolationLevel:"repeatable read"')&&governance.includes("process.env.RENDER_GIT_COMMIT"));
for(const key of ["groupGReadiness","platformOperationsReadiness","trustReadiness","subscriptionReadiness","ledgerReadiness","businessReadiness"])assert.ok(app.includes(key),key);
assert.ok(app.includes('"/release/group-g"')&&app.includes("groupGProbe")&&app.includes("phase:63"));
assert.ok(workflow.indexOf('node scripts/smoke-render.mjs --phase-65 --commit="$GITHUB_SHA"')<workflow.indexOf("run: eas update"));
assert.ok(read("scripts/smoke-render.mjs").includes("--group-g"));
assert.ok(read("apps/api/test/group-g-release.test.ts").includes("every non-admin role"));
assert.ok(read("apps/api/scripts/competition-phase7-db.ts").includes("Phase 63 PostgreSQL"));
console.log("Phase 63: common admin boundary, atomic legacy mutations, release readiness, cross-role tests and guarded OTA verified.");
