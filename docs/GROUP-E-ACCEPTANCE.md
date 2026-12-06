# Group E final acceptance — Phase 45
## Release evidence
- Branch: main after approved Phase 45 PR.
- Automated evidence: Release Readiness, QA Competition Database Smoke, manager/player/referee regression workflows and Phase 36–45 disposable PostgreSQL assertions. Check their actual results for the merged commit.
- Production: Render must deploy the merged commit; `pnpm check:render --group-e` must pass /health, /ready and /release/group-e (phase 45, matching version).
- Android: publish one preview OTA to the existing compatible runtime. Do not build a new APK unless native/runtime configuration changes. Do not manually deploy Netlify during interim development.
- Never use real customer accounts, real payment references, or production data for destructive testing. Use dedicated QA identities and test records; use a disposable database for permission and expiry changes.
## Physical acceptance matrix
All entries are PENDING until actually observed. Repeat UI cases in English, Dari and Pashto including RTL and small screen/safe-area checks. Record device/OS, OTA update ID, test role, date, expected/actual result, screenshot or log reference, pass/fail and any blocker.
| ID | Role | Procedure and expected result |
|---|---|---|
| E45-01 | Basic user | Open Teams: Quick Access first; province-only filter, name-only search, pagination, scopes and stable followed state. Switch account; no prior personalized results. |
| E45-02 | Public viewer | Open team/player pages; correct posts, fixtures and verified statistics; private identities and group invite links absent. Refresh after privacy change. |
| E45-03 | Verified basic user | Request to join, cancel, request again; disabled join policy and duplicate requests handled without double membership. |
| E45-04 | Manager/player | Send invitation by email; accept or decline; expired, revoked or stale invitation cannot change role. |
| E45-05 | Manager | Add/edit guest and registered squad, test duplicate jersey, set captain, remove member; former member loses private roster. |
| E45-06 | Manager | Switch owned teams; verify profile, logo, contact, membership, subscription and permissions; old account/team draft not leaked. |
| E45-07 | Manager | Test active/expired license on isolated QA data; unauthorized write denied; renewal UI remains available. |
| E45-08 | Manager/organizer | Register team, save eligible roster, select five starters/subs/captain, remove ineligible selection; verify cutoff and locked fixtures. |
| E45-09 | Manager/player | Calendar day/week/month and Gregorian/Solar Hijri; spanning event visible; overlapping event rejected; adjacent slot allowed. |
| E45-10 | Manager/player | RSVP, change activity notes (preserve responses), change time/location (reset), reject stale response, started events read-only. |
| E45-11 | Manager/player | Publish/edit/unpublish post and image; announcement visible only to current member; verify notifications and reconnect. |
| E45-12 | Two managers | Send challenge, reject reverse duplicate, accept/decline/cancel; expired request replaced; past event not cancellable. |
| E45-13 | Player | Overview, My Teams, Activity, Career, Settings; next fixture is accepted/published/nonterminal; historical stats retained after leaving. |
| E45-14 | Player | Save preferences, choose default team, leave; invalid default rejected; private award cannot be shared. |
| E45-15 | Referee/other role | Referee/player exclusivity, no manager or private access to unrelated team; logout/login clears previous account data. |
| E45-16 | All roles | Test slow network, reconnect, retry, empty states, duplicate taps, cancellation, loading, text scaling, back navigation, RTL and Android safe areas. |
| E45-17 | QA operator | Run production read-only smoke and compare version with deployed commit; confirm OTA is applied and restart app twice. |
## Known boundaries
Organizer rescheduling may introduce activity conflicts after creation; notifications are best effort. Existing historical records remain intact. Publicly published team content follows the existing public policy even for private rosters. Older clients without versioned RSVP fields remain backward-compatible; use the current OTA for stale-response protection. Automated verification is not physical Android acceptance.
## Sign-off
Automated: record actual CI results and commit. Production: record Render deployment and smoke output. Device acceptance: record E45-01–17 results; no blanket pass before evidence.
