# SeatScout London

**Find your seat before you travel.** Compare London bus departures and seating evidence, or browse official stops in Coventry and Birmingham. SeatScout is an independent application using Transport for London open data.

[Deployment from iPhone](DEPLOYMENT.md) · [Data sources](DATA_SOURCES.md) · [Test record](TESTING.md) · [Architecture](ARCHITECTURE.md)

## Start locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The default opens the live departure board. Select **Open demo** for sample arrivals, reports and journey comparisons. Live departures work independently of Supabase when TfL accepts the request. Use [the environment template](.env.example) for the optional integrations.

## Build and verify

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run e2e
npm start
```

On Linux, Playwright may require `npx playwright install --with-deps chromium`. To use an installed system Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path.

The app is a PWA in production builds. On iPhone, open the HTTPS app in Safari and choose **Share → Add to Home Screen**. See Profile for Android instructions.
