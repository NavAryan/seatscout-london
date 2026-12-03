import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '../app/api/transport/route'
import { cities } from '../lib/cities'
import { demoArrivals, demoStopsByCity } from '../lib/demo'
import { midlandsStops } from '../lib/midlands-stops'
import { transport } from '../lib/tfl'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('finds official Pool Meadow stops in Coventry and keeps Birmingham separate', () => {
  expect(midlandsStops('coventry', { query: 'Pool Meadow' }).some((stop) => stop.id === '43000005001')).toBe(
    true,
  )
  expect(midlandsStops('birmingham', { query: '43000005001' })).toEqual([])
  expect(midlandsStops('birmingham', cities.birmingham.centre)[0].distance).toBeLessThan(300)
})

it('keeps real stop search available without TfWM credentials and labels missing arrivals', async () => {
  vi.stubEnv('APP_MODE', 'auto')
  vi.stubEnv('TFWM_APP_KEY', '')
  const search = await GET(
    new Request('https://example.com/api/transport?action=search&city=birmingham&q=Moor%20Street'),
  )
  expect(search.status).toBe(200)
  const payload = await search.json()
  expect(payload.data.some((stop: { name: string }) => stop.name.includes('Moor St'))).toBe(true)
  const arrivals = await GET(
    new Request('https://example.com/api/transport?action=arrivals&city=coventry&stop=43000005001'),
  )
  expect(arrivals.status).toBe(503)
  expect((await arrivals.json()).error).toContain('TfWM')
})

it('routes West Midlands stop arrivals to the TfWM HTTPS feed when configured', async () => {
  vi.stubEnv('TFWM_APP_ID', 'test-id')
  vi.stubEnv('TFWM_APP_KEY', 'test-key')
  const fetcher = vi.fn(async (_url: URL) => Response.json([]))
  vi.stubGlobal('fetch', fetcher)
  await expect(transport({ action: 'arrivals', stop: '43000005001' })).resolves.toMatchObject({ data: [] })
  const url = fetcher.mock.calls[0][0]
  expect(url.origin).toBe('https://api.tfwm.org.uk')
  expect(url.pathname).toBe('/StopPoint/43000005001/Arrivals')
  expect(url.searchParams.get('app_id')).toBe('test-id')
})

it('keeps demo journeys isolated by city', () => {
  const coventry = demoArrivals(demoStopsByCity.coventry[0], 0)
  const birmingham = demoArrivals(demoStopsByCity.birmingham[0], 0)
  expect(coventry[0].destination).toBe('Walsgrave')
  expect(birmingham[0].destination).toBe('Druids Heath')
  expect(coventry[0].id).not.toBe(birmingham[0].id)
})
