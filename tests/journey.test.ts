import { expect, it } from 'vitest'
import { compareJourneys, downstream, matchArrival } from '../lib/journey'
import type { Bus, Occupancy } from '../lib/model'

const bus: Bus = {
  id: '1',
  stopId: 'a',
  route: '12',
  destination: 'End',
  direction: 'outbound',
  eta: 120_000,
  vehicle: 'v',
}
const a = { id: 'a', name: 'Board' }
const b = { id: 'b', name: 'Another stop' }
const c = { id: 'c', name: 'End' }
const d = { id: 'd', name: 'Different terminus' }

it('confirms downstream stops on the branch, excludes upstream and terminal overruns', () => {
  expect(
    downstream(bus, [
      [d, a, b, c, d],
      [a, d],
    ]),
  ).toEqual([
    { ...b, hops: 1 },
    { ...c, hops: 2 },
  ])
  expect(
    downstream({ ...bus, destination: 'Unknown' }, [
      [a, b, c],
      [a, d, c],
    ]),
  ).toEqual([{ ...c, hops: 2 }])
})

it('only matches unambiguous downstream arrival predictions for the same vehicle, route, and direction', () => {
  const next = { ...bus, stopId: 'b', eta: 300_000 }
  expect(matchArrival(bus, [next])).toBe(300_000)
  expect(matchArrival(bus, [next, { ...next, eta: 400_000 }])).toBeUndefined()
  expect(matchArrival(bus, [{ ...next, vehicle: 'another' }])).toBeUndefined()
})

it('only suggests a later option with better fresh evidence on both buses', () => {
  const now = 1_000_000
  const fresh: Occupancy = {
    level: 3,
    at: now - 30_000,
    confidence: 'Low',
    source: 'Passenger-reported occupancy',
    reason: '',
  }
  const next = { bus: { ...bus, eta: now + 60_000 }, occupancy: fresh, stops: 3 }
  const later = {
    ...next,
    bus: { ...next.bus, id: '2', eta: now + 120_000 },
    occupancy: { ...fresh, level: 1 },
  }
  expect(compareJourneys([next, later], now).alternative).toBe(later)
  expect(
    compareJourneys([next, { ...later, occupancy: { ...later.occupancy, at: now - 360_000 } }], now)
      .alternative,
  ).toBeUndefined()
})
