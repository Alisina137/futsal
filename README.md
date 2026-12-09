# Futsal (LeagueKick)

Mobile-first venue booking, venue operations, teams, competitions and community platform for Afghanistan, with English, Dari and Pashto localization.

## Current release state

Phase 70 automated acceptance is merged and deployed. Phase 71 is production and Play Store preparation; no store publication or physical Android acceptance is asserted. See [Phase 70 evidence](docs/PHASE-70-ACCEPTANCE.md), [Phase 71 release gates](docs/PHASE-71-PLAY-RELEASE.md) and the [Group H roadmap](docs/GROUP-H-OPTIMIZATION-AND-RELEASE.md).

## Stack and deployment

- Expo SDK 57 / React Native 0.86, Expo Router; Android application ID `com.leaguekick.app`, runtime `1.0.0`.
- Node.js 24.13.0, pnpm 12.5.1, Express API, Drizzle/PostgreSQL.
- Production API: https://futsal-api-u8qu.onrender.com ; web: https://futsal-web-efbt.onrender.com .
- Production data uses the existing Neon database. Do not switch to or seed another production datastore.
- GitHub main is the release source of truth. Preview EAS Update is independent of backend deploys.

## Development (PowerShell)

```powershell
cd D:\projects\futsal
git pull --ff-only origin main
pnpm install --frozen-lockfile
pnpm verify
```

For a disposable local database configure the root .env using the development environment example and generate distinct server-side development secrets. Never use production data for local seed or acceptance tests. Use `pnpm db:migrate` only against the explicitly intended database; schema unchanged in Phases 70–71 preparation.

```powershell
pnpm dev:api
```

In another terminal:
```powershell
cd D:\projects\futsal
$env:EXPO_PUBLIC_API_URL="http://localhost:4000"
pnpm --filter @leaguekick/mobile exec expo start --web
```

For a physical device, use a reachable LAN/tunnel address in development, or the actual HTTPS Render API for preview releases. Expo bundler tunneling does not tunnel the API. Use `pnpm dev:admin` for the dedicated local admin web launcher. No automatic Netlify deployment is required for routine development. See [web deployment instructions](docs/NETLIFY-DEPLOY.md); current Render web auto-deploy is separately configured at the provider.

## Preview OTA

Only for compatible JavaScript/assets changes, after all verification and backend readiness:
```powershell
cd D:\projects\futsal\apps\mobile
npx eas-cli@28.1.1 update --channel preview --platform android --environment preview --message "Verified preview update"
```
The installed app must use runtime 1.0.0 and preview channel. Do not reinitialize the linked EAS project. Use a new APK only for separately approved native changes or when the installed binary is incompatible. Never publish to production without the exact-candidate release gate.

## Documentation

- [Android release](docs/ANDROID-RELEASE.md)
- [Render and EAS](docs/RENDER-EAS-RELEASE.md)
- [Operations runbook](docs/OPERATIONS-RUNBOOK.md)
- [Privacy draft](docs/PRIVACY-POLICY.md)
- [Store listing draft](docs/store/PLAY-STORE-LISTING.md)
- [Physical device acceptance](docs/phase70-device-acceptance-template.json)

Keep API credentials, database URLs, signing keys, passwords and Expo tokens out of source control and test evidence. Never run synthetic production mutations. 
