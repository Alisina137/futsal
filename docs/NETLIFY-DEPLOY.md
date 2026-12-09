# Futsal: Deploy the Expo web app to Netlify

Live site: https://ali137-futsal.netlify.app/

## What the GitHub repository now provides

`netlify.toml` at repository root builds the Expo Router **web** app using
the root pnpm workspace; it publishes `apps/mobile/dist-web`, not the
Android bundle or `apps/mobile` source directory. `expo.web.output` is
`single`, with a Netlify 200 rewrite of nested URLs to `index.html`.

## Netlify site settings

1. Connect the Netlify site to `Alisina137/futsal`, deploying branch
   `main`. Automatic deployments should be disabled by the operator when not needed; deploy manually only at an approved milestone. No provider settings have been changed by this document.
2. In **Project configuration → Build & deploy → Continuous deployment →
   Build settings**, leave **Base directory** empty (repository root).
   If Netlify offers **Package directory**, it may be left empty because
   the root `netlify.toml` provides the command and publish directory.
3. Netlify should read these settings from `netlify.toml`:

   - Build command: `pnpm --filter @leaguekick/mobile exec expo export --platform web --output-dir dist-web`
   - Publish directory: `apps/mobile/dist-web`
   - Node.js: `24.13.0`, pnpm: `12.5.1` (pinned by `package.json`)

4. Under **Environment variables**, set `EXPO_PUBLIC_API_URL` to your
   **permanent public HTTPS URL** of the deployed Futsal Express API,
   for example `https://<your-api-hostname>`. Do **not** set it to
   `http://localhost:4000`, your laptop LAN IP, or an expiring ngrok URL.
   The URL is compiled into the web bundle **at build time**, so trigger
   a fresh Netlify build after changing it.
5. On the API host, set `NODE_ENV=production` and include
   `https://ali137-futsal.netlify.app` in `CORS_ORIGIN`. Store the
   PostgreSQL connections, auth secrets and email-provider credentials
   **only** on the API host; never in Netlify `EXPO_PUBLIC_*` variables.
   Netlify only hosts the static Expo **frontend** here, not the Express API.
6. Go to **Deploys → Trigger deploy → Deploy project without cache** after
   changing the build directory or environment configuration. Check the
   deploy log for a successful export and a publish containing
   `index.html`.
7. Open the site and visit a nested route such as `/login`.
   A 404 means Netlify did not publish the expected build or did not
   apply the SPA rewrite. A login/network error means the web page is
   deployed but the **API URL, API hosting or CORS** must be corrected.

## Local validation

From `D:\projects\futsal` after `pnpm install`:

```powershell
pnpm --filter @leaguekick/mobile exec expo export --platform web --output-dir dist-web
node scripts/verify-netlify-web-deploy.mjs
```

Do not deploy the output of `pnpm build` or the Android/Expo Go bundle.
The Futsal app remains available for Expo Go independently of Netlify.

## If the Netlify URL still shows an error

Open **Netlify → Deploys → latest deploy → Deploy log** and capture the
first error plus **Published deploy** status. Also capture the
browser's exact error message (404, Application Error, blank screen,
Failed to Fetch, etc.). A GitHub build/test success does not prove
the configured Netlify site is connected to the correct repo/branch.
