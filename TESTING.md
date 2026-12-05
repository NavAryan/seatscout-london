# Testing

Executed in the Codex Cloud workspace on 2 December 2026 with Node 24 and system Chromium.

| Check | Result |
| --- | --- |
| `npm ci` | Passed. ESLint 9 emitted a dependency deprecation warning. |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm test` | 18 passed across three files |
| `npm run build` | Passed with Next.js 16 |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run e2e` | 8 passed across iPhone 13 and 320px Chromium profiles |
| Live transport smoke | Six server-side TfL adapter calls returned HTTP 200. See [DATA_SOURCES.md](DATA_SOURCES.md). |

Vitest exercises occupancy sources, weighting, TTL and conflict logic, recommendations, TfL validators and caching, API response errors, throttling, reporting with a mocked HTTP database gateway, and analytics authentication. Embedded PostgreSQL executes the core migration, report RPCs, cross-stop evidence, anonymous denial, analytics aggregation and retention deletion. The Supabase Cron schedule and hosted REST credentials require a configured project.

The Playwright suite tests denied geolocation, demo search, stop arrivals, bus detail and deck switching, report submission and duplicates, favourites, persisted preferences, narrow viewport layout, live errors, live arrivals with unknown seating, and offline fallback. Chromium profiles emulate the viewports. Physical Safari installation, VoiceOver, and Android installation remain unverified.

The initial production build exposed a TypeScript CLI incompatibility under the default tool configuration. The successful build uses TypeScript 5.9 and the Cloud command mode needed for subprocesses and local port binding. The first 320px run exposed a settings row that overflowed into the fixed navigation hit area. The row now wraps at narrow widths and has an overflow assertion.

## 3 December 2026

Coventry and Birmingham expansion verified with lint, type checking, a production build, 22 Vitest checks, and 10 Playwright runs across the iPhone 13 and 320px profiles. Tests cover the real NaPTAN stop search, city isolation, the missing-credentials fallback, and a mocked TfWM request. The authenticated TfWM feed remains unverified.

## 5 December 2026

Lint, type checking and the production build passed. Vitest passed 26 tests, including route branch confirmation, downstream ETA matching, report freshness, verified historical thresholding and duplicate feedback handling. Playwright passed 14 tests on iPhone and 320px profiles, including two-tap reporting, saved comparisons, downstream estimates and opt-in foreground alerts.
