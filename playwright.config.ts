import { defineConfig, devices } from '@playwright/test'
const port = 3100
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  projects: [
    { name: 'iPhone Chromium', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    {
      name: '320px Chromium',
      use: { viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command: 'npm run start -- --hostname 127.0.0.1 --port ' + port,
    url: 'http://127.0.0.1:' + port,
    env: { APP_MODE: 'auto' },
    reuseExistingServer: false,
  },
})
