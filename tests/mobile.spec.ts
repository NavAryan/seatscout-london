import { expect, test } from '@playwright/test'

test('demo search, mobile navigation, bus details, report and preferences', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition: (_: unknown, error: () => void) => error() },
    })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Find your seat before you travel.' })).toBeVisible()
  await expect(page.getByText('You’re exploring demonstration mode')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText('Location access is unavailable.', { exact: false })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search for a bus stop' }).fill('Trafalgar')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Approaching buses' })).toBeVisible()
  await page
    .getByRole('button', { name: /24 Pimlico/ })
    .first()
    .click()
  await expect(page.getByRole('heading', { name: 'To Pimlico' })).toBeVisible()
  await page.getByRole('button', { name: 'Lower', exact: true }).click()
  await expect(page.getByText('Double-decker layout')).toBeVisible()
  await page.getByRole('button', { name: 'Save route' }).click()
  await page.getByRole('button', { name: 'Report occupancy' }).click()
  await page.getByRole('button', { name: 'Some seats available', exact: true }).click()
  await page.getByRole('button', { name: 'Submit report' }).click()
  await expect(page.getByText('Demo report saved on this device.')).toBeVisible()
  await page.getByRole('button', { name: 'Some seats available', exact: true }).click()
  await page.getByRole('button', { name: 'Submit report' }).click()
  await expect(page.getByText('You already reported this demo bus recently.')).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await nav.getByRole('button', { name: 'Favourites' }).click()
  await expect(page.getByRole('button', { name: 'Route 24', exact: true })).toBeVisible()
  await nav.getByRole('button', { name: 'Profile' }).click()
  await page.getByLabel('Dark mode').check()
  await expect(page.locator('[data-theme="dark"]')).toBeVisible()
  await page.getByLabel('Recommendations').selectOption('Fastest arrival')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await nav.getByRole('button', { name: 'Map' }).click()
  await expect(page.getByRole('heading', { name: 'Bus map' })).toBeVisible()
  await page.reload()
  await expect(page.locator('[data-theme="dark"]')).toBeVisible()
  await expect(page.getByLabel('Recommendation preference')).toHaveValue('Fastest arrival')
})

test('live API failure stays separate and demo is recoverable', async ({ page }) => {
  await page.route('**/api/transport?*', (route) =>
    route.fulfill({ status: 503, json: { error: 'TfL is temporarily unavailable.' } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to live' }).click()
  await expect(page.getByText('TfL is temporarily unavailable.')).toBeVisible()
  await expect(page.getByText('Demo recommendation')).toHaveCount(0)
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByText('Demo recommendation')).toBeVisible()
})

test('live arrivals display unknown seats without occupancy database', async ({ page }) => {
  await page.route('**/api/transport?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const stop = {
      id: '490013766H',
      name: 'Charing Cross Station',
      lat: 51.50843,
      lon: -0.12552,
      routes: ['139'],
    }
    const data =
      params.get('action') === 'arrivals'
        ? [
            {
              id: 'x',
              route: '139',
              destination: 'Golders Green',
              eta: Date.now() + 120_000,
              stopId: stop.id,
              vehicle: 'LK15CSY',
              direction: 'inbound',
            },
          ]
        : [stop]
    return route.fulfill({ json: { data, stale: false, updatedAt: Date.now() } })
  })
  await page.route('**/api/reports?*', (route) => route.fulfill({ json: { connected: false, reports: {} } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to live' }).click()
  await expect(
    page.getByRole('button', { name: /139 Golders Green Seat availability unknown/ }),
  ).toBeVisible()
  await page.getByRole('button', { name: /139 Golders Green Seat availability unknown/ }).click()
  await expect(page.getByRole('button', { name: 'Report occupancy' })).toBeDisabled()
})

test('PWA displays the offline fallback after installation', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible()
})

test('switches cities and browses real West Midlands stops without simulating live arrivals', async ({
  page,
}) => {
  await page.goto('/')
  const picker = page.getByRole('combobox', { name: 'City' })
  await picker.selectOption('coventry')
  await expect(page.getByText('COVENTRY BUS COMPANION')).toBeVisible()
  await expect(page.getByText('Demo recommendation')).toBeVisible()
  await page.getByRole('button', { name: 'Browse real stops' }).click()
  await page.getByRole('textbox', { name: 'Search for a bus stop' }).fill('Pool Meadow')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Pool Meadow Bus Station/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check departures with TfWM' })).toBeVisible()
  await expect(page.getByText('Demo recommendation')).toHaveCount(0)
  await picker.selectOption('birmingham')
  await expect(page.getByText('BIRMINGHAM BUS COMPANION')).toBeVisible()
  await expect(page.getByRole('button', { name: /Pool Meadow Bus Station/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Check departures with TfWM' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
})
