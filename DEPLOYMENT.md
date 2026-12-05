# Deploy from an iPhone

1. Create or select a GitHub repository in Safari and make it available to Codex. Ask Codex to push the local `main` branch to that repository. This workspace currently has no remote.
2. In Safari, sign in to Vercel, choose **Add New → Project**, connect GitHub if prompted and import the repository. Select the Next.js preset and Node.js 24.x. Leave the repository root and build defaults in place. Deploy. The default mode is credential-free demo with a live switch. [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github)
3. For production transport, add `TFL_APP_KEY` in **Project Settings → Environment Variables**. Set `APP_MODE=live` to open on live transport, or use `auto` to open on the demo and offer live. `demo` disables live requests. Scope secrets to the environments you intend to use. Redeploy after changing variables. [Vercel environment variables](https://vercel.com/docs/environment-variables)
4. To enable reporting, create a Supabase project. Use its SQL Editor to run `supabase/migrations/202612020001_core.sql`. Enable Supabase Cron, then run `202612020002_retention.sql` and confirm the schedule. Copy SQL from GitHub in Safari, or request the desktop website if the editor is cramped. [Supabase Cron](https://supabase.com/docs/guides/cron)
5. In Vercel, add `SUPABASE_URL`, the server-only `SUPABASE_SECRET_KEY`, and a strong random `SESSION_SECRET`. Existing projects can use the legacy `SUPABASE_SERVICE_ROLE_KEY` instead. Redeploy. For the optional internal dashboard, set a random `ANALYTICS_PASSWORD` of at least 20 characters and open `/analytics` with username `operator`. [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)
6. Open the Vercel HTTPS link, switch to live, choose a stop and check arrival timestamps. After configuring Supabase, submit a genuine passenger observation and confirm it appears, confirm that a duplicate is rejected, and check the retention schedule. Install with Safari **Share → Add to Home Screen**.

For continuous integration, allow GitHub Actions on the repository. The included workflow installs Chromium, builds the app and runs mobile browser checks without provider credentials.

## West Midlands

Coventry and Birmingham stop search works without credentials. To enable in-app TfWM arrivals, register at the [TfWM developer portal](https://api-portal.tfwm.org.uk/), add `TFWM_APP_ID` and `TFWM_APP_KEY` as server-only variables, redeploy, and smoke-test each city before relying on the live feed. These credentials are separate from TfL. Compare a real stop-arrival response with the adapter before advertising live arrivals.

## Journey pilot

Apply `supabase/migrations/202612050001_journey_evidence.sql` before releasing journey feedback or historical seating patterns. Existing live reporting continues if the new RPCs are unavailable. The password-protected analytics view shows pilot replies by city across all routes. Alerts are opt-in and shown on the saved journey board while SeatScout is open.

Use a verified corridor and invite riders to tap **I’ve finished this journey** and respond. No historical claim appears without verified paired observations. Connecting an operator source needs a separate agreement and an authenticated ingestion adapter.
