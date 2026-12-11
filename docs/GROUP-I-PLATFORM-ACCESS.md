# Group I — Role-based platform access and web dashboards

## Phase 72 audit (2026-12-11)
Baseline: 4e74b85cd50e4c8d11e35183d07caa8b78ae2ff6. SDW v9.1 supersedes earlier workflow: direct main by default, verified Render releases when affected, existing Neon, compatible EAS preview OTA, no unauthorized native changes or charges. Phase 72 is documentation/audit only; no runtime restrictions are activated.

### Approved platform matrix
| Account/role | Android mobile | Web management |
|---|---|---|
| Normal user (empty roles) | Yes | No |
| PLAYER | Yes | No |
| TEAM_MANAGER | Yes | No |
| REFEREE | Yes | No |
| VENUE_STAFF | Yes | No |
| COMPETITION_ADMIN | Yes | Yes |
| VENUE_OWNER | Yes | Yes |
| PLATFORM_ADMIN | No | Yes |

Filter multi-role permissions to the current session; preserve existing referee exclusivity and account/tenant/assignment/entitlement checks. Never grant Normal User fallback to a platform-admin-only account on mobile. Public privacy/support/deletion pages remain reachable; design a narrowly scoped deletion flow for mobile-only users without granting web management access. Do not change account entitlements or paid subscriptions merely to restrict a client.

### Observed source inventory and gaps
- packages/contracts/src/index.ts: seven explicit roles, normal accounts have no special role; typed login/refresh and user response contracts need compatible platform context.
- apps/api/src/modules/auth/auth.routes.ts: register/login use user-agent only as device label; refresh takes refresh token. AuthService creates/rotates sessions and signs all effective roles. No client authorization currently.
- token.service.ts: HS256 issuer/audience, 15-minute JWT, sid, live account/role/revocation snapshot, 30-day opaque refresh token. Preserve these controls. No platform claim or stored platform in current access snapshot.
- packages/database/src/schema.ts: sessions contains user ID, refresh hash, expiry, revocation, device label and timestamps, not platform. Likely additive migration for session scope in Phase 74; confirm migration chain/Neon target and rehearse compatibility before applying.
- middleware/auth.ts: verifies token once per request, requireRole checks roles; server routes and service-level current-role lookups need scope audit so unfiltered database roles cannot bypass scoped claims. Never equate CORS, headers, user-agent, or public app flags with authenticated client identity. Strong official-client enforcement may require attestation or a server-mediated browser session; evaluate feasibility and separate native approval in Phase 74. Scoped sessions alone cannot prove physical client type against arbitrary HTTP clients.
- AuthProvider.tsx: adopts login/register/refresh and restores stored session; compares /me roles against stored roles and refreshes on change. Scope /me and all account response paths consistently; avoid refresh loops or unfiltered role adoption after profile edits.
- auth-storage.ts: native SecureStore; browser localStorage for ordinary users and sessionStorage for admin. Review browser credential exposure; clear legacy credentials safely at cutover.
- app/index.tsx, login-destination.ts, (app)/_layout.tsx: EXPO_PUBLIC_ADMIN_MODE controls redirects, not security; protected stack currently gates authentication only. /dashboard selects admin first, referee exclusively, then owner/manager/player; no dedicated competition admin or staff dispatcher. dashboard-role.ts persists only player/referee/manager/owner preference. Owner layout checks VENUE_OWNER but remains mobile navigation. Admin screen already has dedicated sidebar and role check. Preserve safe redirect/deep links, avoid unauthorized route mounts.
- Competition management exists in owner/competitions/[competitionId]/manage.tsx; audit assignment-scoped routes and separate Competition Admin entry before exposing desktop management. Do not assume ownership and assigned administration are interchangeable.
- Existing Phase 70 synthetic browser acceptance exercises all six prior role accounts on web; change those tests to approved platform matrix during enforcement, extend fixtures for VENUE_STAFF and COMPETITION_ADMIN, multi-role and two independent venues/competitions. Do not remove negative tests to make CI pass.
- Phase 71 public account-deletion and store/privacy gates remain separate from management access.

### Deployment baseline (provider metadata)
Render static site futsal-web srv-dca5b4ek1f9s738r1t00: https://futsal-web-efbt.onrender.com, main, live dep-dcdp6agae00c73fgpnjg, baseline revision above. Builds Expo web into apps/mobile/dist-web. API futsal-api srv-dca5b1tg1s2s73ak5g80: https://futsal-api-u8qu.onrender.com, main, live dep-dcdp6agae00c73fgpn9g, same revision. Both currently auto-deploy on commit; API health-check path empty in provider metadata. Evaluate verified-CI deployment triggers and readiness path before runtime change, without duplicate deployments. Netlify legacy URL documented; actual status/config not verified; include legacy frontend access/cutover in Phase 76, prevent old web bundle from bypassing backend policy. No provider settings changed by audit.
Neon existing database retained; actual branch/schema/migration state not independently verified in this audit; no migration needed for documentation. EAS project @alisina137/leaguekick, ID dd58e582-f44c-499d-b0a4-6ddeef88ba6c, Android com.leaguekick.app, documented runtime 1.0.0 and preview channel/environment; actual installed update ID and physical device acceptance unverified. No OTA required for docs.

### Roadmap and acceptance
73: shared pure typed access matrix, route/role selection rules and tests for all 8 user types and multi-role accounts. No premature enforcement.
74: scoped authentication/session persistence, refresh and live authorization, safe legacy migration/cutover; test cross-client token replay, role revocation, stale sessions, spoofed platform headers, direct API access, account/profile response paths, tenant isolation. Coordinate enforcement with compatible client rollout in 75–76; do not lock out existing clients during transition.
75: native login, registration, navigation, deep links, role selection and denied admin; preserve allowed mobile journeys, referee exclusivity, runtime.
76: browser management shell, role-aware entry routes, blocked mobile-only roles, direct route guards, public deletion exception, legacy web review, Render verified deploy.
77: owner desktop dashboard and booking/finance/staff/media actions within existing authorization.
78: assignment-scoped competition admin desktop dashboard and fixtures/registration/results/referees. No venue ownership escalation.
79: platform admin web-only enforcement and admin dashboard audit, preserve suspension/revocation.
80: cross-client real persisted journeys, EN/Dari/Pashto RTL, permissions and security/compatibility; isolated fixtures for every role and two tenants.
81: complete exact-candidate release checks, verified Render/Neon/EAS evidence and physical device acceptance as applicable.

Phase 72 evidence: source inspection and provider deployment metadata; no authenticated live role journey or handset test performed. Audit findings are planned work, not claims of exploitation or completed security enforcement. No customer data, secrets, runtime, migrations or provider configuration modified.

## Phase 73 — centralized policy
- Opt-in shared module `@leaguekick/contracts/platform-access` defines the approved matrix, typed platform decisions, abstract workspace identifiers and preferred/default workspace selection. It is deliberately not imported into live auth or routing yet.
- Roles are filtered, never elevated; duplicate grants deduplicate; malformed platform/role contexts fail closed. Only an actually role-less account obtains the baseline normal-user fallback. A mixed admin/owner can use owner privileges on mobile, never admin; an admin-only account cannot fall back to community. Existing referee exclusivity takes precedence even if inconsistent grants appear. On web only approved management workspaces are exposed. Mobile non-referee accounts retain community journeys. Preferred workspace must be present in the computed decision; untrusted route strings are not workspace IDs.
- Tests in packages/contracts/src/platform-access.test.ts exercise 128 subsets of seven roles across both platforms, the normal baseline, all singleton roles, duplicates, invalid input and safe workspace preferences. Existing workspace contract test command and full CI include them automatically.
- Phase 74 must use authoritative roles and trusted session context, and enforce resource permissions independently. This pure helper is not proof of physical client identity. No runtime route/session changes, migrations or EAS publication are required for this phase.

## Phase 77 — venue owner desktop workspace
- Wide web shell and grouped owner-only routes, responsive KPI grid, booking directory, existing authorized calendar, finance, media and referee management. Compact web/native retain existing navigation. Desktop route and confirmation fixes do not change server entitlements. No general venue-staff grant workflow added: existing referee assignments are exposed; broader staff assignment remains distinct from venue ownership.
- Tests: layout/route policy, Chromium compact and 1280px EN/Dari/Pashto, two-owner real disposable PostgreSQL API tenant boundary checks. No production data modified by tests.

## Phase 78 — assigned competition administration
- Database-backed per-competition assignments, owner-managed verified-account grant/revoke; delegated operations use actual actor identity and an assignment-locked repository. No owner impersonation, venue-wide grant, financial management, correction or destructive lifecycle permission. Assignment-derived role is not written to global user_roles. Existing explicit roles can be unassigned. Browser and native workspace share the same authorized endpoint family.

## Phase 79 — web-only platform administrator enforcement
- Explicit WEB scope required for all platform administration. Legacy admin login, refresh, access JWT and previously unscoped accounts newly granted admin are rejected; regular legacy mobile accounts retain compatibility. Mixed-role users can sign in with scoped non-admin mobile permissions. Live role, suspension, revocation and persisted session checks remain authoritative. All mounted admin routers also require role and WEB scope. Client workspace, navigation and API transport enforce web runtime. Admin reads are no-store, confirmation cannot reuse an obsolete session token. No migration or native changes. Platform scope is not cryptographic browser/device attestation; a stolen valid WEB bearer token remains a credential risk.

## Phase 80 — cross-platform acceptance
80A: all eight role types and scoped login/refresh; 80B: persisted owner/profile/booking synchronization and independent sessions; 80C: delegated competition lifecycle across both scopes and revocation; 80D: two-tenant isolation, direct API denial, suspension, entitlement expiry and spoofing; 80E: mixed-role downgrade, referee exclusivity and rotation concurrency; 80F: browser restore and EN/Dari/Pashto responsive acceptance; 80G: full regression, deployment and exact production readiness. Android UI/device acceptance, EAS publication evidence and strict legacy cutover remain Phase 81; API scopes are not hardware attestation.

## Phase 81 — final release and Group I closure
- 81A: exact-candidate GitHub/CI, API/web and database readiness verification.
- 81B: opt-in `REQUIRE_SCOPED_SESSIONS` (default false). Strict mode rejects unscoped login, registration, refresh and authenticated JWTs; existing scoped roles, immutable stored scope, logout and public deletion remain unchanged. No database migration or native runtime change is needed for this switch.
- 81C: publish compatible Android preview OTA from the verified main candidate; record actual Android update ID, runtime, channel and installed update adoption. Do not infer adoption from publication.
- 81D: physical Android acceptance for all eight role types, cross-client operations, session transitions, RTL and public recovery/deletion using authorized fixtures. Do not perform destructive production tests.
- 81E: after updated-client adoption and authorized rollout communication, set REQUIRE_SCOPED_SESSIONS=true on the API, verify a new live deployment and repeat scoped/legacy negative tests. Roll back the flag if eligible users cannot sign in. Do not erase sessions or customer data. Legacy sessions cannot be converted by refresh; users sign in again. This scope policy is not device attestation.
- 81F: record exact release evidence, verify Render and Neon after cutover and close Group I only when all applicable gates are genuinely satisfied. Preview is not a Play Store production release; do not submit or switch native runtime without authorization.

Baseline verified before Phase 81 changes: main 5023221656e0e7ac7b0cdd3ecd81df5144b3baad; 6 successful push workflows; Render API dep-dcdtl57f3r2c7393u4ug and web dep-dcdtl57f3r2c7393u580 live on that commit. This is baseline evidence, not Phase 81 candidate evidence. Strict enforcement intentionally remains disabled pending verified Android rollout.

### Phase 81C–D release and operator acceptance evidence (2026-12-11)
- Android preview OTA: commit d349d9475d29fb42b0b9cdbc0b8e02b98cf9c33d, successful Actions run 48785125492; update group d1b8d65e-858c-4418-b243-dc41376a15d3; Android update 01a26525-5f89-73d2-b97a-cd9af02407c0, runtime 1.0.0, preview channel. Exact API readiness passed for d349d9475d29 before publication.
- Operator attestation: all 10 agreed physical Android checks passed (normal user, player, team manager, referee, venue staff, venue owner, competition admin allowed; platform admin denied; English/Dari/Pashto; sign-out/account switching). Operator confirmed the expected installed update ID and API version. This is user-reported evidence, not independently observed device automation. Expanded cross-client, tenant isolation and recovery regression coverage is automated; no destructive production test performed.
- Operator authorized proceeding to strict enforcement and final verification. Pre-cutover database aggregate: two unexpired legacy sessions, one scoped mobile session; no session rows deleted. Legacy clients must update and sign in again. Rollback: set REQUIRE_SCOPED_SESSIONS=false and redeploy if eligible clients cannot authenticate.
- 81E/F acceptance requires successful exact-commit post-cutover smoke workflow, live Render services and Neon schema readiness. Do not mark closed until the workflow succeeds. No additional APK/OTA required for documentation and release-only verification files.
