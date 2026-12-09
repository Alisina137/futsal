# Android Pilot Release

## Build profiles

Phase 8 defines three EAS profiles in `apps/mobile/eas.json`:

- `development`: development-client build.
- `preview`: internal-distribution APK for pilot testers.
- `production`: Android App Bundle (AAB) for Google Play.

The canonical Android package remains `com.leaguekick.app`. Do not change it after distribution without treating that as a separate application.

## Before the first EAS build

From the repository root:

```powershell
pnpm install
pnpm verify
npx eas-cli@28.1.1 login
cd apps\mobile
npx eas-cli@28.1.1 project:info
```

The EAS project is already linked to @alisina137/leaguekick. Verify association using project:info; do not reinitialize or regenerate signing credentials.

Configure the preview/production `EXPO_PUBLIC_API_URL` as an HTTPS endpoint reachable by the device. Never place API secrets, database credentials, JWT secrets, or admin credentials in `EXPO_PUBLIC_*` values.

## Internal APK

```powershell
cd D:\projects\futsal\apps\mobile
npx eas-cli@28.1.1 build --platform android --profile preview
```

Install that APK on at least one small Android phone and one representative larger Android device before pilot expansion.

## Play AAB

Only after the owner approves an AAB build and the applicable Phase 71 pre-build gates in docs/PHASE-71-PLAY-RELEASE.md are satisfied:

```powershell
cd D:\projects\futsal\apps\mobile
npx eas-cli@28.1.1 build --platform android --profile production
```

The production profile uses remote auto-incremented build numbers. Keep the user-facing semantic version in `app.json` deliberate.

## Store assets

Committed assets:

- `apps/mobile/assets/icon.png`
- `apps/mobile/assets/adaptive-icon.png`
- `apps/mobile/assets/store/feature-graphic.png`
- listing copy in `docs/store/PLAY-STORE-LISTING.md`

Store screenshots must be captured from the real verified pilot build. Do not use fabricated screenshots as evidence of the shipping UI. Capture Dari and/or Pashto RTL screens plus the most important booking/owner/competition flows.

Before public Play submission, the operator must supply and publish:

- final support email;
- publicly reachable privacy-policy URL;
- real store screenshots;
- Play Console data-safety answers based on the deployed services;
- signing/Play Console account configuration.

## Pilot update rule

A successful build alone is not release signoff. Verify Phase 70 device acceptance and the exact-candidate Phase 71 evidence manifest. Inspect the signed AAB for API 36+, 16 KB support, permissions and signing; do not submit until all launch gates pass.
