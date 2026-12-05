import type { Bus, Occupancy } from './model'

export type JourneyStop = { id: string; name: string; hops?: number }
export type JourneyOption = { bus: Bus; occupancy: Occupancy; arrival?: number; stops: number }
export type StopSequences = JourneyStop[][]

export function downstream(bus: Bus, sequences: StopSequences): JourneyStop[] {
  const name = (value: string) => value.trim().toLowerCase()
  const parts = sequences.flatMap((chain) => {
    const board = chain.findIndex((stop) => stop.id === bus.stopId)
    if (board < 0) return []
    const after = chain.slice(board + 1)
    const end = after.findIndex((stop) =>
      bus.destinationId ? stop.id === bus.destinationId : name(stop.name) === name(bus.destination),
    )
    return [{ after: end < 0 ? after : after.slice(0, end + 1), matches: end >= 0 }]
  })
  // When the terminus cannot identify the branch, only show stops common to every candidate.
  const matched = parts.filter((part) => part.matches)
  const candidates = matched.length ? matched : parts
  return (candidates[0]?.after ?? []).flatMap((stop) => {
    const positions = candidates.map(({ after }) => after.findIndex((candidate) => candidate.id === stop.id))
    return positions.some((position) => position < 0) ? [] : [{ ...stop, hops: Math.max(...positions) + 1 }]
  })
}

export function matchArrival(bus: Bus, arrivals: Bus[]): number | undefined {
  if (!bus.vehicle || !bus.direction) return undefined
  const matches = arrivals.filter(
    (arrival) =>
      arrival.vehicle === bus.vehicle &&
      arrival.direction === bus.direction &&
      arrival.route === bus.route &&
      arrival.eta > bus.eta &&
      arrival.eta - bus.eta <= 120 * 60_000,
  )
  return matches.length === 1 ? matches[0].eta : undefined
}

export function compareJourneys(options: JourneyOption[], now: number) {
  const current = options
    .filter((option) => option.bus.eta >= now - 30_000)
    .sort((a, b) => a.bus.eta - b.bus.eta)
  const next = current[0]
  if (!next) return {}
  const known = ({ occupancy }: JourneyOption) =>
    occupancy.level !== null &&
    occupancy.at !== null &&
    occupancy.at <= now &&
    now - occupancy.at <= 5 * 60_000
  const alternative = known(next)
    ? current.find(
        (option) =>
          option.bus.eta > next.bus.eta && known(option) && option.occupancy.level! < next.occupancy.level!,
      )
    : undefined
  return { next, alternative }
}

export function sampleDownstream(bus: Bus): JourneyStop[] {
  const terminal = {
    id: 'sample:' + bus.destination,
    name: bus.destination,
    hops: bus.route === '24' ? 2 : 1,
  }
  if (bus.route === '24') return [{ id: 'sample:Westminster', name: 'Westminster', hops: 1 }, terminal]
  return [terminal]
}
