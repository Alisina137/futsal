# Phase 71 — Production and Google Play launch preparation

Policy review: 2026-12-09. Verify official policy again before submission. Phase 70 automated acceptance merged at 6940ebc95466bf33b194f41a42f061a6f9da3320; seven PR and five main workflows plus production readiness succeeded. Physical-device report remains outstanding. Start preparation without declaring public launch authorized.

## 71A — Google Play policy and blockers

- [Target API policy](https://support.google.com/googleplay/android-developer/answer/11926878): new Android phone apps and updates must target API 36 from 2026-08-31. [Expo SDK reference](https://docs.expo.dev/versions/v57.0.0/) indicates SDK 57 targets API 36; verify the actual signed AAB manifest. [16 KB page support](https://support.google.com/googleplay/android-developer/answer/17492799) requires binary/native library inspection and device test, not a JavaScript export.
- [Registration locations](https://support.google.com/googleplay/android-developer/answer/9306917): Afghanistan is marked supported for developer registration, NOT merchant registration on review date. Account creation, identity/payment instrument and actual Console eligibility remain operator tasks. No false address or country workaround.
- [Payments](https://support.google.com/googleplay/android-developer/answer/9858738): actual court rental is a physical service. Digital role subscriptions (venue owner 1,000 AFN, team manager 300 AFN, extra-team slots) currently use manual payment references to unlock app features. Treat these as a blocking billing-policy review, not an exemption merely because venues are physical. Do not direct Play users to off-Play purchases of digital features. Obtain operator decision and documented eligible billing/distribution model before release. No billing implementation, price, entitlement or payment records modified here.
- [New personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465): if created after 2023-11-13, at least 12 opted-in closed testers continuously for 14 days, followed by production access application. No claim of actual closed test.
- [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111): functional external request URL and in-app request; associated data must actually be deleted except justified retained records. The new public route is /account-deletion on the deployed web app; it routes to existing password-confirmed privacy workflow. Public support contact and approved fulfillment/retention process still required.
- [UGC policy](https://support.google.com/googleplay/android-developer/answer/9876937): terms acceptance before posting, content/user reporting, blocking and ongoing moderation. Existing reports/admin support do not prove blocking or consent compliance; audit/fill these gaps before store distribution.
- [App review](https://support.google.com/googleplay/android-developer/answer/9859455): disclose restricted features and supply authorized reviewer credentials without sharing live admin credentials. Complete Data safety, ads, audience, content rating and permissions forms using actual deployment.

## 71B — EAS and Android identity

Existing linked project @alisina137/leaguekick, ID dd58e582-f44c-499d-b0a4-6ddeef88ba6c. Package com.leaguekick.app, runtime appVersion 1.0.0. Preview APK/channel/environment preview; production AAB/channel/environment production, remote auto-increment. No native dependency, permission, runtime, keystore or config changes. Verify actual signing and artifact: Play App Signing enrollment and upload key, SHA256 certificate restriction for Maps, appropriate FCM config, actual merged manifest, 64-bit and 16 KB ELF/ZIP alignment, API 36+. Verify preview and production EXPO_PUBLIC_API_URL independently; support email is public, secrets are not. Do not regenerate existing signing key or expose credentials. No AAB build until owner authorizes native/build cost.

## 71C — listing and privacy

Review docs/store/PLAY-STORE-LISTING.md, docs/PRIVACY-POLICY.md, docs/store/DATA-SAFETY-REVIEW.md. The drafts are not final approved policies. Capture real verified build screenshots, remove test passwords, private records and tokens. Publish reviewed privacy policy at a public non-PDF URL, and verify deletion entry from a logged-out browser, login return, privacy route, request with test account, and operator fulfillment. Set monitored EXPO_PUBLIC_SUPPORT_EMAIL in web/preview/production only after owner approval. Verify public contact can process requests from users who cannot log in. No existing customer deletion.

## 71D — release decision and monitoring

Use docs/store/phase71-release-evidence-template.json as a private evidence checklist. All ten gates must pass with sanitized evidence references for the exact candidate. Validate local evidence with:
```powershell
node --experimental-strip-types scripts/verify-phase71-release.mjs .\phase71-release-evidence.json <40-character-candidate-commit>
```
Production OTA workflow requires explicit PRODUCTION confirmation plus sanitized exact-candidate evidence JSON; this validates structure and owner assertions, not authenticity of operator evidence. Preview remains unchanged. Do not put secret values, user identifiers, or sensitive documents in workflow inputs. Actual production AAB, submission, closed testing and rollout require explicit owner action/approval.

Production Render web auto-deploy is enabled (observed 2026-12-09); Netlify actual account setting unverified. Preserve both current services; disable automatic Netlify deployments only through authorized account configuration. Do not assume always-on capacity: free Render service, Neon history retention and Phase 69 operational gaps need operator review before public expansion. Follow operations runbook and record rollback/incident ownership. No purchases, paid capacity, live deletion, store submission or native runtime change authorized.
