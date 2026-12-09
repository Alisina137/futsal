# Phase 70 — Full acceptance and release candidate

This phase adds executable release evidence, not an assertion that all device journeys passed. No real customer, production credential, production booking, live payment or notification delivery is used in CI.

## 70A — isolated fixtures
The Phase 70 live acceptance workflow starts disposable PostgreSQL 18, applies the actual migration chain, builds and starts the real API on loopback, and registers normal, owner, manager, player, referee and admin accounts. Roles/entitlements are created only in this disposable test database. Credentials exist only in the ephemeral runner. The browser export uses the non-routable phase70.invalid hostname and forwards that host to the local test API; other external traffic is blocked. No production accounts are provisioned.

## 70B — domain and role acceptance
The real HTTP fixture test exercises all six role logins, owner/admin authorization, revoked sessions, same-key concurrent booking replay, competing reservations and cross-account cancellation/read isolation. The existing release and competition database workflows remain required; they cover the broader competition lifecycle, team membership, subscriptions, privacy, attendance, reports, moderation, billing, analytics and worker/restore checks. Individual domain unit/integration results are not substitutes for an Android UI journey.

## 70C — actual browser and physical Android
Chromium exercises actual compiled web routes with the real disposable API, all six role dashboards, normal-account reservation/network recovery/account-switch flow at 360px in English, Dari and Pashto, and desktop admin at 1280px. Per-case screenshots and timings are synthetic CI evidence, not handset performance measurements. The existing Phase 67 browser fixtures remain an independent visual acceptance gate.

The physical-device checklist is phase70-device-acceptance-template.json. Copy it into a private local report, retain all case IDs, enter actual results, and include sanitized observation/evidence references (no credentials, user data, tokens, or real payments). Run:
```powershell
node scripts/verify-phase70-device-acceptance.mjs .\phase70-device-report.json <expected-API-commit>
```
Use an authorized staging API/account dataset for mutations. The validator rejects an incomplete report and checks runtime 1.0.0, preview channel, OTA ID, API commit and tester/device metadata; it does not independently authenticate screenshots. Do not perform destructive or financial scenarios against live customer records. CI cannot establish physical TalkBack, real keyboard/system bars, native media permission handling, Android push delivery, airplane mode, battery/network performance or device OTA adoption. Measure actual cold start, first useful content, scroll and reconnect on the named handset.

## 70D — acceptance gate
Review and correct failed automated cases, retain original evidence, rerun all checks on the final exact commit, then verify deployed version/readiness. The release candidate is not fully accepted until the physical matrix is signed off on a matching candidate and any blocking findings resolved. No dependency/runtime/schema change or store submission is authorized by Phase 70. The Phase 69 operator limitations remain separate gates; do not report them as resolved by synthetic tests.
