import { describe, expect, it } from 'vitest'
import { expiry, minutes, predict, recommend } from '../lib/model'
import type { Bus, Observation } from '../lib/model'
const now = 1_800_000_000_000
const row = (level: number, age = 0, source: Observation['source'] = 'passenger') => ({
  level,
  at: now - age,
  source,
})
const bus = (id: string, wait: number, destination = 'Pimlico'): Bus => ({
  id,
  eta: now + wait * 60000,
  route: '24',
  destination,
  stopId: 'stop',
})
describe('occupancy', () => {
  it('handles each category and labels single passenger evidence', () => {
    for (let level = 0; level < 5; level++)
      expect(predict([row(level)], 'live', now)).toMatchObject({
        level,
        source: 'Passenger-reported occupancy',
        confidence: 'Low',
      })
  })
  it('rejects invalid, future and expired reports', () => {
    expect(predict([row(1, expiry), row(2, -1), row(9)], 'live', now)).toMatchObject({
      level: null,
      source: 'Insufficient data',
      confidence: 'Unavailable',
    })
    expect(predict([row(1, 9 * 60_000)], 'live', now).level).toBeNull()
  })
  it('weights the latest evidence and returns a qualifying estimate', () => {
    expect(predict([row(0), row(2, 6 * 60_000)], 'live', now)).toMatchObject({
      level: 1,
      source: 'Estimated occupancy',
      confidence: 'Low',
    })
    expect(predict([row(1), row(1, 100)], 'live', now).confidence).toBe('Moderate')
  })
  it('rejects substantial conflicts', () => {
    expect(predict([row(0), row(4, 1000)], 'live', now)).toMatchObject({
      level: null,
      conflict: true,
      source: 'Insufficient data',
    })
  })
  it('isolates demonstration observations and prefers verified recent data', () => {
    expect(predict([row(0, 0, 'demo')], 'live', now).level).toBeNull()
    expect(predict([row(0), row(3, 0, 'demo')], 'demo', now)).toMatchObject({
      level: 3,
      source: 'Demonstration data',
    })
    expect(predict([row(0), row(4, 0, 'verified')], 'live', now)).toMatchObject({
      level: 4,
      source: 'Verified live occupancy',
      confidence: 'High',
    })
  })
})
describe('arrivals and recommendation', () => {
  it('formats the rounded countdown', () => {
    expect(minutes(now, now)).toBe('Due')
    expect(minutes(now + 60_001, now)).toBe('2 min')
  })
  it('honours timing, seating, route and destination compatibility', () => {
    const candidate = (id: string, wait: number, value: number, destination?: string) => ({
      bus: bus(id, wait, destination),
      occupancy: predict([row(value), row(value)], 'live', now),
    })
    const choices = [
      candidate('fast', 2, 4),
      candidate('more-seats', 7, 0),
      candidate('unrelated', 1, 0, 'Victoria'),
    ]
    expect(recommend(choices, 'Fastest arrival', 'Pimlico', '24', now)?.bus.id).toBe('fast')
    expect(recommend(choices, 'Best chance of a seat', 'Pimlico', '24', now)?.bus.id).toBe('more-seats')
    expect(recommend(choices, 'Balanced', 'Pimlico', '29', now)).toBeUndefined()
  })
})
