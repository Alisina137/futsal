# Futsal — Render release and Expo EAS updates

## Architecture

- **Render Static Site**: Expo Router web export, `apps/mobile/dist-web` (replaces Netlify).
- **Render Web Service**: Node.js Express API, `apps/api/dist/server.js`.
- **Render PostgreSQL**: `futsal-db`, Singapore. Its free tier is TEMPORARY and expires **2027-01-04**. Do not use this as the long-term production datastore without upgrading/migrating before expiry.
- **Expo EAS Build**: Preview APK for Android testers and production AAB for Google Play.
- **Expo EAS Update**: OTA JavaScript/assets changes on installed compatible builds. No APK reinstall for JS/asset-only changes.

The existing Neon `futsal` database is a **separate database**. This release does not copy or delete its data. To preserve existing users/data, perform an independently verified migration before switching to Render PostgreSQL.

## Before EAS Build (PowerShell)

From `D:\projects\futsal`:

```powershell
git pull --ff-only origin main
pnpm install --no-frozen-lockfile
pnpm --filter @leaguekick/mobile exec expo install --check
pnpm --filter @leaguekick/mobile exec eas-cli --version
```

If `eas-cli` is not found, use `npx eas-cli@latest` in the `apps/mobile` directory instead. For consistent commands:

```powershell
cd D:\projects\futsal\apps\mobile
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest update:configure
```

`eas init` links your Expo account to a real EAS project and saves `expo.extra.eas.projectId`; `eas update:configure` sets `expo.updates.url`. Do not invent an EAS project UUID. The committed config already sets `runtimeVersion.policy=appVersion` and build channels.

In **Expo → project → Environment variables**, set `EXPO_PUBLIC_API_URL` to the real Render API HTTPS URL separately for `preview` and `production`. Ensure no tunnel, LAN or localhost URL is used. These variables are public: **never enter database credentials or auth tokens under EXPO_PUBLIC**.

Install the real preview APK once:

```powershell
npx eas-cli@latest build --platform android --profile preview --non-interactive
```

If Expo asks for initial Android signing credentials, run without `--non-interactive` and complete the one-time account/signing prompts. Install the resulting preview APK on your phone.

## Send OTA code updates (without reinstalling)

After a **JavaScript/styles/translations/images** change is merged into GitHub `main`, pull locally and publish to the **matching channel**:

```powershell
cd D:\projects\futsal
git pull --ff-only origin main
cd apps\mobile
npx eas-cli@latest update --channel preview --environment preview --message "Futsal preview fixes"
```

When ready for tested users:

```powershell
npx eas-cli@latest build --platform android --profile production
npx eas-cli@latest update --channel production --environment production --message "Futsal production fixes"
```

`preview` and `production` channels remain separate. A published OTA update is not an APK and does not affect users of an incompatible runtime. Close/reopen the app to apply a downloaded update (commonly on its next launch). For **native dependency changes, Expo SDK upgrades, Android permissions, signing, package ID, or runtime version changes**, build and install a new binary; OTA cannot replace those native components.

The EAS project is now **linked to @alisina137/leaguekick** (project ID `dd58e582-f44c-499d-b0a4-6ddeef88ba6c`). The Expo CLI could not auto-write `app.config.js`; the project ID and update URL are therefore committed in both `apps/mobile/app.json` and `apps/mobile/app.config.js`. They are non-secret identifiers. **No second `eas init` is required.** The first preview APK still must be built and installed to receive OTA updates. An installed Expo Go client is not the test for production OTA.

The EAS project ID and URL are already committed to GitHub. Commit future updates to the app or lockfile normally. Never commit `.env.local` or account tokens.

## Render backend requirements

Render Futsal API service must build in repository root:

```text
Build: pnpm install --frozen-lockfile && pnpm --filter @leaguekick/api build
Start: node apps/api/dist/server.js
```

Set at least these variables **on Render API service only**, using Render's Environment editor:

- `NODE_ENV=production`
- `API_PORT=10000` (or allow Render's configured `PORT`; API code must bind consistently)
- `DATABASE_URL`: Render database internal Postgres URL (not the read-only public frontend)
- `DATABASE_DIRECT_URL`: Render database connection URL for Drizzle migration
- `CORS_ORIGIN`: Render static site HTTPS origin, not wildcard
- `ACCESS_TOKEN_SECRET`: cryptographically generated, random, 48+ characters
- `PASSWORD_RESET_SECRET`: **different** random secret, 48+ characters
- `PASSWORD_RESET_DEV_MODE=false`
- `RESEND_API_KEY`: real Resend email API key (server-side secret)
- `EMAIL_FROM`: verified sending address, e.g. `Futsal <verify@yourdomain.com>`
- `TRUST_PROXY_HOPS=1` when the app is behind one trusted Render proxy

For direct Resend integration, leave the legacy webhook settings empty. Resend's HTTPS API is called directly from the backend. Verify your sending domain in Resend before sending mail to real users.

The production validation fails safely when the required secret, CORS, or email settings are missing; do not weaken validation. Never publish credentials in GitHub or chat. The backend health route is `/health` and database readiness is `/ready` (verify route names against the current source before external smoke testing).

**Database setup** must run on a verified, intended Render database before using the app. From a secure administrator shell with Render database direct URL configured, run `pnpm db:migrate`, then verify `/ready`. Avoid seed/test-account scripts against production.

## Web frontend on Render

Build command: `pnpm install --frozen-lockfile && pnpm --filter @leaguekick/mobile exec expo export --platform web --output-dir dist-web`

Publish path: `apps/mobile/dist-web`

Build environment: `EXPO_PUBLIC_API_URL=https://<actual-render-api-hostname>`.

For Expo Router web deep links, set Render Static Site rewrite `/*` → `/index.html` with status 200. The deployment UI may require adding this rule in **Redirects/Rewrites**, or a Render Blueprint can provision it.

Changes to Render's `EXPO_PUBLIC_API_URL` require a **new web deploy**. EAS mobile OTA must be separately published; pushing GitHub code does not automatically update installed Android builds.

## Outstanding release gate

- Verify the Render backend can connect to the **intended** migrated database.
- Configure Resend API key, verified sender and secure production secrets.
- Verify live login/signup and role journeys using a non-privileged account.
- Install a newly built preview APK and verify one EAS Update applies after closing/reopening.
- Test permissions/navigation and app recovery on a real Android device.

## Created Render resources — action required on the existing services

These resources were created through the connected Render account:
- API: https://dashboard.render.com/web/srv-dca5b1tg1s2s73ak5g80 — `https://futsal-api-u8qu.onrender.com`
- Static web: https://dashboard.render.com/static/srv-dca5b4ek1f9s738r1t00 — `https://futsal-web-efbt.onrender.com`
- Database: https://dashboard.render.com/d/dpg-dca5a959el5s7388t4s0-a — database name `futsal_db_ys46`

**The first builds failed.** Render's Linux environment has a read-only `/usr/bin/pnpm`. Running `corepack enable` in a build command causes `EROFS: read-only file system, unlink '/usr/bin/pnpm'`. Render already installs pnpm based on the lockfile; **remove `corepack enable &&` from both services' Build Commands** in Render Dashboard Settings. We cannot change those existing services' build-command settings through the connected Render controls.

For API, set:
```text
pnpm install --frozen-lockfile && pnpm --filter @leaguekick/api build
```

For static site, set:
```text
pnpm install --frozen-lockfile && pnpm --filter @leaguekick/mobile exec expo export --platform web --output-dir dist-web
```

The lockfile was repaired by GitHub Actions in commit `3a6cdc946`. The Render services already have `NODE_VERSION=24.13.0`, the static site has `EXPO_PUBLIC_API_URL=https://futsal-api-u8qu.onrender.com`, and the API has `CORS_ORIGIN=https://futsal-web-efbt.onrender.com`. After changing the build commands, initiate a new deploy from `main`. The API additionally requires its production DB connection and secrets.

The static site also needs a **Render rewrite** in Settings → Redirects/Rewrites: source `/*`, destination `/index.html`, action `Rewrite`.

## GitHub Actions — OTA automation after one-time Expo initialization

`.github/workflows/eas-android-update.yml` will publish to **preview automatically** after JavaScript, assets or shared-package updates on `main`, and can manually publish to `production` through workflow dispatch. It intentionally skips publishing until **both** conditions hold:

1. `apps/mobile/app.json` contains the real Expo `extra.eas.projectId` and matching `updates.url`, produced by `eas init` and `eas update:configure` (commit this non-secret config).
2. GitHub Actions repository secret `EXPO_TOKEN` is set to a token generated in your **Expo account** at https://expo.dev/settings/access-tokens. Set it under GitHub repository → Settings → Secrets and variables → Actions.

Release a new binary once after initialization. Later OTA updates use the same preview/production channel and compatible runtime. Publishing production remains a deliberate manual workflow action.

## Existing Netlify site

This deployment does **not** use Netlify. To prevent GitHub pushes from consuming any remaining Netlify credits, disable the old site's automatic Git deploys in the **Netlify dashboard**; a GitHub code commit or deleting `netlify.toml` alone does not disconnect an existing Netlify integration.

## Resend direct email integration

1. Create/login: https://resend.com/. Verify your sender domain under https://resend.com/domains (add the required DNS records where your domain is hosted).
2. Generate an API key with email sending permission at https://resend.com/api-keys.
3. In Render **futsal-api → Environment**, set `RESEND_API_KEY` to your private Resend API key; set `EMAIL_FROM` to `Futsal <verify@your-verified-domain.com>`. Do not add credentials to web, mobile, GitHub code or EXPO_PUBLIC variables.
4. `EMAIL_AUTH_WEBHOOK_URL` and `EMAIL_AUTH_WEBHOOK_TOKEN` are now optional legacy fallback variables. You do NOT need a webhook endpoint or to use `https://api.resend.com/emails` as a webhook URL.
5. Deploy the API and verify that `/health` and `/ready` succeed. On a test account, request a verification code and a password reset. Confirm emails reach the inbox and code entry works, then check Resend's send logs if necessary. Never expose codes in logs.

The Resend API requires `from`, `to`, `subject` and `text`; the server sends these with `Authorization: Bearer` to its HTTPS API. Failed sends return the app's existing safe delivery failure responses. `RESEND_API_KEY` is exclusively server-side and must never be copied into an EAS variable prefixed with `EXPO_PUBLIC_`.

## Linked EAS project — local synchronization after dynamic config fix

When the CLI created your project it edited your **local** `apps/mobile/app.json` before failing to update `app.config.js`. The repository now contains the **same project ID** and both static/dynamic update URL configs. Preserve the local file before pulling to avoid a dirty-worktree conflict:

```powershell
cd D:\projects\futsal
git status --short
git stash push -m "Preserve Expo EAS init app.json before sync" -- apps/mobile/app.json
git pull --ff-only origin main
node scripts/verify-eas-update-config.mjs
cd apps\mobile
npx expo config --type public --json
```

The stash is deliberately retained as a backup; do not pop it blindly because GitHub now contains the same `extra.eas.projectId` generated by `eas init`. Verify any other pending local changes with `git status --short` first. The new `apps/mobile/app.config.js` preserves Google Maps credentials and now merges the EAS `extra.eas.projectId` and `updates.url` fields. The resolved configuration must show project ID `dd58e582-f44c-499d-b0a4-6ddeef88ba6c` and URL `https://u.expo.dev/dd58e582-f44c-499d-b0a4-6ddeef88ba6c`.

No need to run `eas init` again. Configure the nonsecret `EXPO_PUBLIC_API_URL=https://futsal-api-u8qu.onrender.com` in your Expo project's **preview** and **production** environments, then run `npx eas-cli@latest build --platform android --profile preview` from `apps/mobile` (interactive signing on first run). For future automatic **preview** OTA updates, create an Expo access token and set it as the GitHub repository Actions secret `EXPO_TOKEN`. Do not add Resend or database secrets to Expo.

## Alternative: GitHub-hosted Android APK upload (for ECONNRESET on Windows)

If the cloud keystore was created successfully but `eas build --platform android --profile preview` fails while uploading the source archive to `storage.googleapis.com` with `write ECONNRESET`, this is an upload-network failure, not evidence of an app compilation bug. Expo has stored the Android signing credentials, so you do **not** need to regenerate a keystore.

First retry the same build using a different network/phone hotspot, ideally without a problematic proxy or VPN. The archive is only a few MB, and upload must reach `storage.googleapis.com` over HTTPS (port 443). `Test-NetConnection storage.googleapis.com -Port 443` can confirm TCP connectivity, although it does not prove larger HTTPS uploads will succeed.

For a more reliable alternative, the repository contains a **manual-only** GitHub workflow: `.github/workflows/eas-android-preview-build.yml`. It sends the source from a GitHub-hosted Linux runner to Expo Build rather than uploading from your own Windows network:

1. Create an Expo access token at https://expo.dev/settings/access-tokens (must have access to `@alisina137/leaguekick`).
2. At https://github.com/Alisina137/futsal/settings/secrets/actions add the repository secret **`EXPO_TOKEN`** (do not paste it in chat or source code). The same secret enables the existing EAS OTA preview workflow.
3. Go to https://github.com/Alisina137/futsal/actions/workflows/eas-android-preview-build.yml, select **Run workflow**, branch **main**, then run it.
4. When the GitHub Action shows success, that only means the EAS build request was accepted; the build may still be running at https://expo.dev/accounts/alisina137/projects/leaguekick/builds. Open the successful **preview Android APK** build and install the APK on your phone.

The build workflow is intentionally manual to avoid unnecessary builds or charges. It uses the existing remote signing keystore, existing preview EAS environment variables, existing `apps/mobile/eas.json` profile and `apps/mobile/app.config.js` project link. It requires the `EXPO_TOKEN` secret before first use. The Expo website's separate *Build from GitHub* feature has additional prerequisites and is not required for this GitHub Actions workaround.

## Slow initial connection on a Free Render instance

The Render API is on a **free** web-service plan. Render spins the instance down after about 15 minutes with no requests, and the next request can take roughly a minute to wake it. This is expected infrastructure latency, not proof that the phone has lost internet.

The installed mobile app previously used three 5-second health probes with a 12-second failure grace, displaying a misleading **Server unavailable** banner after roughly 20 seconds. The mobile monitor now:
- Distinguishes **initial unresolved connection** from a confirmed outage.
- Shows an informational **Connecting to Futsal** notice after 8 seconds of unresolved online startup.
- Allows 75 seconds of confirmed initial failed-probe history before reporting a real first-connection outage.
- Preserves the 12-second detection grace for failures after the API was already confirmed reachable.
- Automatically clears the notice when the API responds; it does not invent a disconnect/reconnect notification for the first successful probe.
- Keeps real device-internet offline warnings immediate.

This corrects the misleading banner, **not** the actual cold-start delay; login and live data may still wait for the Render Free server to boot. To remove the sleep/wake delay reliably, upgrade the existing Render API service to a paid always-on plan in its Dashboard (do not create a second API). Do not add aggressive keepalive pings or expose secrets.

The changes are JS/translations only, so an existing compatible **preview APK** can receive them over EAS Update. Verify that GitHub Actions **Futsal Android EAS OTA Update** published successfully after this commit. If it skipped because `EXPO_TOKEN` is missing, publish manually from `apps/mobile`: `npx eas-cli@latest update --channel preview --environment preview --message "Fix startup connectivity notice"`. Reopen the app after the update is downloaded, then test both warm and cold server startup.

## Group A Phase 11 — production checks

Render's free API sleeps. The Render PostgreSQL instance expires 2027-01-04 18:17 UTC. No plan upgrade, credential change, migration or data transfer was performed automatically. The external DB allowlist is empty; do not open it broadly. Use a securely authorized admin environment to run the read-only `pnpm db:check` with the explicit `FUTSAL_DB_CHECK_URL` for the intended database. It checks migration timestamps and SHA-256 hashes against all 45 committed migrations (latest 0044_referee_settings_availability), not just a successful connection. Any mismatch requires review before migrations; never rewrite the journal. No fallback to a local .env. Use `pnpm check:render` for a one-shot HTTPS liveness/readiness test. Production readiness now verifies core tables, and the Render commit is exposed as the release version if APP_VERSION is unset. Backup script checks archive readability and writes a SHA-256 checksum; test restore to isolated DB is still required. In Render Settings set API Health Check Path to /ready only after verifying the migrated database. Keep a funded/long-lived database and always-on plan before a public release. Do not seed production.

## Group A Phase 12 — group release policy (supersedes automatic per-push OTA instructions above)

All phase changes remain separate commits on main and CI runs for every push. **Android OTA is manual at group checkpoints**, not on every commit. Use https://github.com/Alisina137/futsal/actions/workflows/eas-android-update.yml, select main + preview + group release message, and Run workflow. This now performs frozen install, EAS config validation and full pnpm verify for the exact checked-out SHA before publishing. Missing EXPO_TOKEN fails explicitly instead of reporting a successful skipped release. The CLI is pinned to the successfully used 28.1.1; production requires typed PRODUCTION confirmation and real acceptance evidence. Do not update production on a preview-only test. Verify the published update group and the installed APK runtime/channel in Expo. Use Expo dashboard rollback/republish controls for the last known good compatible update. No native rebuild for JS/assets-only updates. Existing Render automatic deploy remains enabled; to enforce group-only infrastructure releases, change Auto-Deploy to Off in Render dashboard for both services and manually deploy the approved commit after review. This setting was not modified via connector. Avoid paid plan changes without approval.

## Group A Phase 13 — communication operations

Embedded push dispatch remains enabled by default. Each batch claims at most five jobs and settlement requires the claimed attempt; abandoned final-attempt leases become FAILED (uncertain), not indefinitely PENDING. Push SENT means Expo accepted a gateway ticket, not confirmed handset receipt. A standalone worker is built by the API build and can be started using `node apps/api/dist/push-worker.js` in a separately authorized continuously available service with DATABASE_URL and optional EXPO_ACCESS_TOKEN. Switch to PUSH_DISPATCH_MODE=external only after verifying that worker. No paid worker was created. Actual push receipt polling/persistence, FCM credentials and device delivery verification remain outstanding. Resend requires a provider ID and logs safe outcome/status metadata without addresses, codes or API keys. No automatic resend of ambiguous emails. Verify real delivery via Resend and a controlled user account. Sandbox sender remains restricted; domain verification is necessary for unrestricted production email. No new database migration or native dependency.

## Phase 22B migration gate
Render currently auto-deploys main. Migration 0045 adds only booking_series and booking_series_entries, so existing single bookings continue to work before the migration. Recurring APIs return SERIES_NOT_READY (503) until both tables exist. Apply migration 0045 to the actual Render API database from an authorized admin shell; do not assume the separate Neon database is the target. Run the read-only migration-history check before and after, then publish the consolidated OTA only after series endpoints pass smoke tests. There are now 46 migrations (latest 0045_recurring_bookings).

## Phase 23 — explicit Group C deployment gate
The fixed-target Render migration runner is activated only with `FUTSAL_GROUP_C_MIGRATION=apply-0045` on the existing production API service. It verifies the configured and connected Render database/role, matches the complete ordered migration history through 0044 or 0045 by timestamp and SHA-256, locks the journal, and applies only the exact additive 0045 SQL in a single transaction. No existing application records are changed. An unexpected target, journal, schema or SQL error rolls back and leaves normal API startup available; do not bypass the gate. The flag should be set to off after success. The read-only /release/group-c gate verifies the exact target and journal plus required tables/indexes; it returns no private data. A one-time, explicit main-branch marker .github/release-requests/group-c-preview.json authorizes Android preview only after database/backend verification. The workflow checks that only the marker was added to the verified commit, verifies the exact release, validates the EAS preview API environment and live release gate immediately before publishing. Existing manual group workflow remains unchanged; ordinary commits do not trigger OTA. Physical Android acceptance remains separate.

The first production attempt stopped safely on GROUP_C_TARGET_MISMATCH, before applying any SQL. The connected Neon Futsal project production branch (neondb) was inspected read-only: 45 journal entries through 0044, no recurring tables. The exact existing Neon endpoint is now recognized as a second explicitly identified target. The runner only migrates the database already configured in the live backend; it never changes DATABASE_URL, switches providers or copies data. It validates hostname, database, role and full journal before any DDL and records only the provider and migration outcome. Neither an arbitrary Neon hostname nor a different database on the same endpoint is allowed.

The second attempt connected to the configured target but correctly stopped on GROUP_C_HISTORY_MISMATCH. Independently compared every one of the 45 Neon journal hashes to committed SQL: 0000–0005 match exact bytes; 0006–0044 match exactly the same SQL converted to CRLF. No genuine SQL difference was found. The runner and read-only db:check now recognize only the deterministic CRLF alternative for these verified legacy migrations. New migration 0045 requires its exact file hash. Neither old journal rows nor migration SQL files are modified.
