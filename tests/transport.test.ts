import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseArrivals, parseStops, transport } from '../lib/tfl'
import { GET as endpoint } from '../app/api/transport/route'
import { GET as read, POST as submit } from '../app/api/reports/route'
import { GET as analytics } from '../app/analytics/route'
import { allow } from '../lib/http'

const sample = {
  id: '1186504946',
  vehicleId: 'LK15CSY',
  naptanId: '490013766H',
  lineId: '139',
  direction: 'inbound',
  destinationNaptanId: '',
  destinationName: 'Golders Green',
  expectedArrival: '2026-12-02T18:53:44Z',
  modeName: 'bus',
}
const url = (path: string) => new Request('https://example.test' + path)
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
describe('TfL payloads', () => {
  it('extracts actual prediction fields and leaves occupancy absent', () => {
    expect(parseArrivals([sample])[0]).toEqual({
      id: sample.id,
      vehicle: sample.vehicleId,
      stopId: sample.naptanId,
      route: '139',
      direction: 'inbound',
      destination: 'Golders Green',
      destinationId: undefined,
      eta: Date.parse(sample.expectedArrival),
    })
  })
  it('handles missing vehicle and rejects invalid arrays', () => {
    expect(parseArrivals([{ ...sample, vehicleId: null }])[0].vehicle).toBeUndefined()
    expect(() => parseArrivals([{ ...sample, expectedArrival: 'invalid' }])).toThrow()
    expect(() => parseArrivals({ statusCode: 500 })).toThrow()
  })
  it('normalises and orders nearby stops', () => {
    const stop = {
      naptanId: sample.naptanId,
      commonName: 'Charing Cross Station',
      lat: 51.50843,
      lon: -0.12552,
      stopLetter: 'H',
      lines: [{ id: '139' }],
    }
    expect(
      parseStops({
        stopPoints: [
          { ...stop, distance: 200 },
          { ...stop, naptanId: 'closer', distance: 50 },
        ],
      }).map((x) => x.id),
    ).toEqual(['closer', sample.naptanId])
  })
  it('parses single-line route shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          id: '24',
          routeSections: [
            {
              direction: 'outbound',
              originationName: 'Grosvenor Road',
              destinationName: 'Royal Free Hospital',
            },
          ],
        }),
      ),
    )
    expect((await transport({ action: 'route', line: '24' })).data).toMatchObject([
      { id: '24', routeSections: [{ direction: 'outbound' }] },
    ])
  })
})
describe('server routes', () => {
  it('validates transport paths and proxies a cached successful response', async () => {
    vi.stubEnv('APP_MODE', 'auto')
    const fetcher = vi.fn(async () => Response.json([sample]))
    vi.stubGlobal('fetch', fetcher)
    expect((await endpoint(url('/api/transport?action=arrivals&stop=../../test'))).status).toBe(400)
    for (let i = 0; i < 2; i++)
      expect((await endpoint(url('/api/transport?action=arrivals&stop=490013766H'))).status).toBe(200)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('honours upstream throttling and limits requests', async () => {
    vi.stubEnv('APP_MODE', 'auto')
    vi.useFakeTimers()
    const fetcher = vi.fn(async () => Response.json({}, { status: 429, headers: { 'Retry-After': '3' } }))
    vi.stubGlobal('fetch', fetcher)
    expect((await endpoint(url('/api/transport?action=arrivals&stop=throttled'))).status).toBe(503)
    expect((await endpoint(url('/api/transport?action=arrivals&stop=also-throttled'))).status).toBe(503)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(allow('test', 1, 0)).toBe(true)
    expect(allow('test', 1, 100)).toBe(false)
    expect(allow('test', 1, 60_000)).toBe(true)
  })
  it('handles disabled database, invalid reports and cross-origin writes', async () => {
    vi.stubEnv('APP_MODE', 'demo')
    expect(await (await read(url('/api/reports?stop=490013766H'))).json()).toEqual({
      connected: false,
      reports: {},
    })
    const post = (body: string, origin = 'https://example.test') =>
      new Request('https://example.test/api/reports', { method: 'POST', headers: { origin }, body })
    expect((await submit(post('not json'))).status).toBe(400)
    expect((await submit(post('{}', 'https://unrelated.test'))).status).toBe(403)
    expect((await submit(post(JSON.stringify({ stop: '490013766H', bus: 'xyz', level: 2 })))).status).toBe(
      503,
    )
  })
  it('validates the arrival before writing and handles duplicate reports', async () => {
    vi.stubEnv('APP_MODE', 'auto')
    vi.stubEnv('SUPABASE_URL', 'https://db.example.test')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    vi.stubEnv('SESSION_SECRET', 'example-test-secret-for-vitus-tests')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2099-11-02T18:50:00Z'))
    let status = 'ok'
    const live = { ...sample, naptanId: '490013766F', expectedArrival: '2099-11-02T18:53:44Z' }
    const fetcher = vi.fn(async (url: URL) =>
      Response.json(url.hostname === 'api.tfl.gov.uk' ? [live] : status),
    )
    vi.stubGlobal('fetch', fetcher)
    const req = (bus: string) =>
      new Request('https://example.test/api/reports', {
        method: 'POST',
        body: JSON.stringify({ stop: live.naptanId, bus, level: 2 }),
      })
    expect((await submit(req('missing'))).status).toBe(409)
    const accepted = await submit(req(live.id))
    expect(accepted.status).toBe(201)
    expect(accepted.headers.get('set-cookie')).toContain('HttpOnly')
    status = 'duplicate'
    expect((await submit(req(live.id))).status).toBe(409)
    expect(fetcher.mock.calls.some(([url]) => url.pathname.endsWith('/submit_occupancy'))).toBe(true)
  })
  it('requires operator credentials for analytics', async () => {
    vi.stubEnv('ANALYTICS_PASSWORD', '')
    expect((await analytics(url('/analytics'))).status).toBe(404)
    vi.stubEnv('ANALYTICS_PASSWORD', 'example-internal-test-password')
    expect((await analytics(url('/analytics'))).status).toBe(401)
  })
})
