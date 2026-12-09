# Google Play Data safety — operator review worksheet (not submitted)

Reviewed implementation and policy 2026-12-09. This is a conservative inventory, not completed Play Console answers. Review actual providers, configuration, optional versus required fields, off-device transmission, ephemeral processing, processors and any sharing exclusions under the current [Data safety instructions](https://support.google.com/googleplay/android-developer/answer/10787469). Do not mark a category absent merely because a field is optional.

| Potential data category | Implementation / purpose | Operator verification needed |
|---|---|---|
| Personal info | Username/display name, optional phone, verified email, role, city, optional age/profile/bio; identity and support | Required/optional, private vs public fields and deletion |
| Location | Nearby venue discovery uses permission; saved coordinates optional | Approximate/precise collection, device-only vs transmitted, retention and maps SDK |
| Photos and other user content | Profile/venue/team images, posts, reviews, competition assets, support text, reports | Actual media storage, processors, access and retention; gallery/camera permissions |
| Financial / purchase history | Venue bookings, paid role/venue/extra-team entitlement and manual receipt references | Whether identifiers count as purchase history/financial info; Play billing compliance separate |
| App activity | Follows, likes, posts, team membership, fixtures, attendance, scores, activity and support history | Collection purposes, public visibility, account attribution and retention |
| Device identifiers | Expo push token and session/device metadata | FCM/Expo data disclosures and opt-in behavior |
| Diagnostics | Route/status/latency/request correlation, local crash counters and audit events | Actual hosting logs, IP processing, telemetry destinations, retention |
| Security credentials | Password verification, salted hash and session tokens; no plaintext password storage | TLS on every production connection, credential retention/revocation, provider access |

Review Neon/PostgreSQL, Render, Expo Updates/push, FCM, Google Maps, email provider, media storage and any deployed SDK/service configuration. Confirm which data is collected, shared, required or optional, and for each category purposes such as app functionality, security/fraud prevention and account management. No advertising integration is identified in reviewed repository, but verify actual shipped artifact and providers. Do not infer advertising or data-sale status from SDK names alone.

Account deletion: public web route /account-deletion and in-app Profile → Privacy and data. Both enter the verified request workflow; actual fulfillment, retained records and deletion timeframes require operator approval and evidence. Public support contact must be functional even when sign-in is unavailable. Do not answer the deletion badge affirmatively until actual procedure is verified. Draft policy is docs/PRIVACY-POLICY.md. Data safety final approval belongs to the verified developer account.
