import { z } from 'zod'

export const labels = [
  'Plenty of seats',
  'Some seats available',
  'Very limited seating',
  'Standing room only',
  'Full or extremely crowded',
] as const
export const reportLabels = [
  'Plenty of seats',
  'Some seats available',
  'Very few seats',
  'No seats available',
  'Extremely crowded',
] as const
export const level = z.number().int().min(0).max(4)
export const observation = z.object({
  level,
  at: z.number().int().nonnegative(),
  source: z.enum(['passenger', 'demo', 'verified']),
  upper: level.optional(),
  lower: level.optional(),
  onboard: z.boolean().optional(),
})
export type Observation = z.infer<typeof observation>
export type Occupancy = {
  level: number | null
  source:
    | 'Verified live occupancy'
    | 'Passenger-reported occupancy'
    | 'Estimated occupancy'
    | 'Demonstration data'
    | 'Insufficient data'
  confidence: 'Low' | 'Moderate' | 'High' | 'Unavailable'
  at: number | null
  reason: string
  conflict?: boolean
}
export const expiry = 15 * 60_000
export function predict(input: unknown[], mode: 'demo' | 'live', now = Date.now()): Occupancy {
  const fresh = input
    .flatMap((entry) => {
      const result = observation.safeParse(entry)
      if (!result.success) return []
      const row = result.data
      const age = now - row.at
      if (age < 0 || age >= expiry || (mode === 'demo') !== (row.source === 'demo')) return []
      return [{ ...row, weight: Math.pow(0.5, age / 240_000) }]
    })
    .sort((a, b) => b.at - a.at)
  const newest = fresh[0]
  const unknown: Occupancy = {
    level: null,
    source: mode === 'demo' ? 'Demonstration data' : 'Insufficient data',
    confidence: 'Unavailable',
    at: newest?.at ?? null,
    reason: 'No recent usable observation for this bus.',
  }
  const verified = fresh.find((row) => row.source === 'verified' && now - row.at < 120_000)
  if (verified)
    return {
      level: verified.level,
      source: 'Verified live occupancy',
      confidence: 'High',
      at: verified.at,
      reason: 'Recent verified observation.',
    }
  const reports = fresh.filter((row) => row.source !== 'verified')
  const latest = reports[0]
  if (!latest || now - latest.at > 8 * 60_000) return unknown
  const comparable = reports.filter((row) => row.weight >= latest.weight * 0.45)
  const conflict =
    Math.max(...comparable.map((row) => row.level)) - Math.min(...comparable.map((row) => row.level)) >= 3
  if (conflict) return { ...unknown, conflict: true, reason: 'Recent reports disagree substantially.' }
  const weighted =
    reports.reduce((sum, row) => sum + row.level * row.weight, 0) /
    reports.reduce((sum, row) => sum + row.weight, 0)
  return {
    level: Math.round(weighted),
    source:
      mode === 'demo'
        ? 'Demonstration data'
        : reports.length === 1
          ? 'Passenger-reported occupancy'
          : 'Estimated occupancy',
    confidence: comparable.length >= 2 ? 'Moderate' : 'Low',
    at: latest.at,
    reason: `${reports.length} recent ${mode === 'demo' ? 'sample' : 'passenger'} report${reports.length === 1 ? '' : 's'}. Newer reports carry more weight.`,
  }
}

export type Stop = {
  id: string
  name: string
  lat: number
  lon: number
  routes: string[]
  distance?: number
  letter?: string
}
export type Bus = {
  id: string
  route: string
  destination: string
  destinationId?: string
  eta: number
  vehicle?: string
  direction?: string
  deck?: 1 | 2
  stopId: string
}
export type Preference = 'Balanced' | 'Fastest arrival' | 'Best chance of a seat'
export function minutes(eta: number, now = Date.now()) {
  const value = Math.ceil((eta - now) / 60_000)
  return value <= 1 ? 'Due' : `${value} min`
}
export function recommend<T extends { bus: Bus; occupancy: Occupancy }>(
  choices: T[],
  preference: Preference,
  destination = '',
  route = '',
  now = Date.now(),
): T | undefined {
  const eligible = choices.filter(
    ({ bus }) =>
      bus.eta >= now - 30_000 &&
      (!route || bus.route === route) &&
      (!destination ||
        bus.destinationId === destination ||
        bus.destination.toLowerCase() === destination.toLowerCase()),
  )
  const score = ({ bus, occupancy }: T) => {
    const waiting = Math.max(0, (bus.eta - now) / 60_000)
    if (preference === 'Fastest arrival') return waiting
    const freshness = occupancy.at === null ? 0 : Math.max(0, 1 - (now - occupancy.at) / expiry)
    const evidence = freshness * (occupancy.confidence === 'Low' ? 0.65 : 1)
    const seating = occupancy.level === null ? 2.5 : (1 - evidence) * 2.5 + evidence * occupancy.level
    return waiting * (preference === 'Balanced' ? 1 : 0.3) + 4 * seating
  }
  return eligible.sort((a, b) => score(a) - score(b))[0]
}
