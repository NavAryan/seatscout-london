import { z } from 'zod'
import type { Bus, Stop } from './model'
import { isMidlandsStop } from './cities'
import { midlandsFeedConfigured } from './midlands-config'

const stopPoint = z.object({
  naptanId: z.string().optional(),
  id: z.string().optional(),
  commonName: z.string().min(1),
  lat: z.number(),
  lon: z.number(),
  distance: z.number().optional(),
  stopLetter: z.string().optional(),
  lines: z.array(z.object({ id: z.string() })).optional(),
})
const searchPoint = z.object({
  id: z.string(),
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  modes: z.array(z.string()).optional(),
})
export const arrival = z.object({
  id: z.string(),
  lineId: z.string(),
  modeName: z.literal('bus'),
  destinationName: z.string().nullish(),
  towards: z.string().nullish(),
  destinationNaptanId: z.string().nullish(),
  expectedArrival: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  vehicleId: z.string().nullish(),
  direction: z.string().nullish(),
  naptanId: z.string(),
})
const arrivals = z.array(z.unknown())
export const token = z.string().regex(/^[a-z0-9-]{1,40}$/i)
export const request = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('nearby'),
    lat: z.coerce.number().min(49).max(54),
    lon: z.coerce.number().min(-3).max(3),
  }),
  z.object({ action: z.literal('search'), q: z.string().trim().min(2).max(80) }),
  z.object({ action: z.literal('arrivals'), stop: token }),
  z.object({ action: z.literal('route'), line: token }),
  z.object({ action: z.literal('sequence'), line: token, direction: z.enum(['inbound', 'outbound']) }),
  z.object({ action: z.literal('disruption'), line: token }),
])
type Request = z.infer<typeof request>
type Cached = { data: unknown; updatedAt: number; stale: boolean }
const cache = new Map<string, Cached>()
const pending = new Map<string, Promise<Cached>>()
const retryAt = new Map<string, number>()

export function parseArrivals(raw: unknown): Bus[] {
  const list = arrivals.parse(raw)
  const result = list.flatMap((entry) => {
    const parsed = arrival.safeParse(entry)
    if (!parsed.success) return []
    const row = parsed.data
    return [
      {
        id: row.id,
        route: row.lineId,
        destination: row.destinationName || row.towards || 'Destination unavailable',
        destinationId: row.destinationNaptanId || undefined,
        eta: Date.parse(row.expectedArrival),
        vehicle: row.vehicleId || undefined,
        direction: row.direction || undefined,
        stopId: row.naptanId,
      },
    ]
  })
  if (list.length && !result.length) throw new Error('Invalid arrivals payload')
  return result.sort((a, b) => a.eta - b.eta)
}
export function parseStops(raw: unknown): Stop[] {
  return z
    .object({ stopPoints: z.array(stopPoint) })
    .parse(raw)
    .stopPoints.flatMap((row) => {
      const id = row.naptanId || row.id
      return id
        ? [
            {
              id,
              name: row.commonName,
              lat: row.lat,
              lon: row.lon,
              distance: row.distance,
              letter: row.stopLetter,
              routes: row.lines?.map((line) => line.id) ?? [],
            },
          ]
        : []
    })
    .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity))
}
function endpoint(input: Request) {
  switch (input.action) {
    case 'nearby':
      return [
        'StopPoint',
        {
          lat: input.lat.toFixed(4),
          lon: input.lon.toFixed(4),
          stopTypes: 'NaptanPublicBusCoachTram',
          radius: '650',
          useStopPointHierarchy: 'false',
        },
      ] as const
    case 'search':
      return ['StopPoint/Search/' + encodeURIComponent(input.q), { modes: 'bus', maxResults: '12' }] as const
    case 'arrivals':
      return ['StopPoint/' + input.stop + '/Arrivals', {}] as const
    case 'route':
      return ['Line/' + input.line + '/Route', {}] as const
    case 'sequence':
      return ['Line/' + input.line + '/Route/Sequence/' + input.direction, {}] as const
    case 'disruption':
      return ['Line/' + input.line + '/Disruption', {}] as const
  }
}
function parse(input: Request, data: unknown) {
  switch (input.action) {
    case 'nearby':
      return parseStops(data)
    case 'search':
      return z
        .object({ matches: z.array(searchPoint) })
        .parse(data)
        .matches.filter((row) => row.id.startsWith('490') && !row.id.startsWith('490G'))
        .map(({ id, name, lat, lon }) => ({ id, name, lat, lon, routes: [] }))
    case 'arrivals':
      return parseArrivals(data)
    case 'route':
      return [
        z
          .object({
            id: z.string(),
            routeSections: z.array(
              z.object({ direction: z.string(), originationName: z.string(), destinationName: z.string() }),
            ),
          })
          .parse(data),
      ]
    case 'sequence':
      return z
        .object({
          stopPointSequences: z.array(
            z.object({
              stopPoint: z.array(
                z.object({ id: z.string(), name: z.string(), lat: z.number(), lon: z.number() }),
              ),
            }),
          ),
        })
        .parse(data)
        .stopPointSequences.map((row) => row.stopPoint)
    case 'disruption':
      return z.array(z.object({ description: z.string() })).parse(data)
  }
}

export async function transport(
  input: Request,
  westMidlands = input.action === 'arrivals' && isMidlandsStop(input.stop),
): Promise<Cached> {
  if (westMidlands && !midlandsFeedConfigured()) throw new Error('TfWM credentials are not configured')
  if (input.action === 'arrivals' && westMidlands !== isMidlandsStop(input.stop))
    throw new Error('Stop has the wrong provider')
  const [path, params] = endpoint(input)
  const url = new URL(path, westMidlands ? 'https://api.tfwm.org.uk/' : 'https://api.tfl.gov.uk/')
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const cacheKey = url.href
  const old = cache.get(cacheKey)
  const age = Date.now() - (old?.updatedAt ?? 0)
  const arrivalQuery = input.action === 'arrivals'
  if (old && age < (arrivalQuery ? 15_000 : 120_000)) return old
  const ongoing = pending.get(cacheKey)
  if (ongoing) return ongoing
  if (westMidlands) {
    url.searchParams.set('app_id', process.env.TFWM_APP_ID!)
    url.searchParams.set('app_key', process.env.TFWM_APP_KEY!)
    url.searchParams.set('formatter', 'json')
  } else if (process.env.TFL_APP_KEY) url.searchParams.set('app_key', process.env.TFL_APP_KEY)
  const task = (async () => {
    for (let attempt = 0; attempt < 2 && Date.now() >= (retryAt.get(url.host) ?? 0); attempt++) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(3500),
          cache: 'no-store',
          redirect: 'error',
          headers: { Accept: 'application/json' },
        })
        if (response.ok) {
          const value = { data: parse(input, await response.json()), updatedAt: Date.now(), stale: false }
          if (cache.size >= 400) cache.delete(cache.keys().next().value!)
          cache.set(cacheKey, value)
          return value
        }
        if (response.status === 429) {
          const header = response.headers.get('retry-after') ?? ''
          const wait = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
          retryAt.set(
            url.host,
            Date.now() + Math.min(300_000, Math.max(1000, Number.isFinite(wait) ? wait : 30_000)),
          )
          break
        }
        if (response.status < 500) break
      } catch {
        /* A timed-out or invalid response may be transient. */
      }
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 220))
    }
    if (old && age < (arrivalQuery ? 120_000 : 900_000)) return { ...old, stale: true }
    throw new Error(westMidlands ? 'TfWM data unavailable' : 'TfL data unavailable')
  })()
  pending.set(cacheKey, task)
  try {
    return await task
  } finally {
    pending.delete(cacheKey)
  }
}
