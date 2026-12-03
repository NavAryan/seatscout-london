import type { Bus, Observation, Stop } from './model'
import type { City } from './cities'

export const demoStops: Stop[] = [
  {
    id: 'demo-charing',
    name: 'Charing Cross Station',
    lat: 51.5081,
    lon: -0.1244,
    routes: ['24', '29', '176'],
    distance: 120,
    letter: 'H',
  },
  {
    id: 'demo-trafalgar',
    name: 'Trafalgar Square',
    lat: 51.5078,
    lon: -0.1283,
    routes: ['24', '29', '88'],
    distance: 280,
    letter: 'T',
  },
  {
    id: 'demo-whitehall',
    name: 'Whitehall / Horse Guards',
    lat: 51.5049,
    lon: -0.1268,
    routes: ['24', '88'],
    distance: 410,
    letter: 'P',
  },
  {
    id: 'demo-strand',
    name: 'Strand / Southampton Street',
    lat: 51.5106,
    lon: -0.1216,
    routes: ['176', '139'],
    distance: 630,
    letter: 'S',
  },
]
const examples = [
  { route: '24', destination: 'Pimlico', delay: 2, deck: 2, value: 0 },
  { route: '29', destination: 'Wood Green', delay: 5, deck: 2, value: 2 },
  { route: '176', destination: 'Penge', delay: 8, deck: 1, value: 3 },
  { route: '24', destination: 'Pimlico', delay: 11, deck: 2, value: 1 },
  { route: '88', destination: 'Clapham Common', delay: 13, deck: 2, value: 4 },
  { route: '139', destination: 'Waterloo', delay: 15, deck: 1, value: null },
] as const
const regionalExamples = {
  coventry: [
    { route: '8', destination: 'Walsgrave', delay: 3, deck: 2, value: 0 },
    { route: '12X', destination: 'University of Warwick', delay: 6, deck: 2, value: 2 },
    { route: '9', destination: 'University Hospital', delay: 9, deck: 1, value: 3 },
    { route: '8', destination: 'Walsgrave', delay: 12, deck: 2, value: 1 },
  ],
  birmingham: [
    { route: '50', destination: 'Druids Heath', delay: 3, deck: 2, value: 0 },
    { route: '61', destination: 'Frankley', delay: 6, deck: 2, value: 2 },
    { route: '97', destination: 'Chelmsley Wood', delay: 9, deck: 1, value: 3 },
    { route: '50', destination: 'Druids Heath', delay: 12, deck: 2, value: 1 },
  ],
} as const

export const demoStopsByCity: Record<City, Stop[]> = {
  london: demoStops,
  coventry: [
    {
      id: 'demo-coventry-meadow',
      name: 'Pool Meadow Bus Station',
      lat: 52.4107,
      lon: -1.5071,
      routes: ['8', '12X', '9'],
      distance: 120,
    },
    {
      id: 'demo-coventry-cross',
      name: 'Cross Cheaping',
      lat: 52.4087,
      lon: -1.5104,
      routes: ['8', '9'],
      distance: 210,
    },
  ],
  birmingham: [
    {
      id: 'demo-birmingham-moor',
      name: 'Moor Street Queensway',
      lat: 52.4792,
      lon: -1.8924,
      routes: ['50', '61', '97'],
      distance: 130,
    },
    {
      id: 'demo-birmingham-new',
      name: 'New Street Station',
      lat: 52.4782,
      lon: -1.8991,
      routes: ['50', '61'],
      distance: 240,
    },
  ],
}

function examplesForStop(stopId: string) {
  if (stopId.startsWith('demo-coventry-')) return regionalExamples.coventry
  if (stopId.startsWith('demo-birmingham-')) return regionalExamples.birmingham
  return examples
}

export function demoArrivals(stop: Stop, now: number): Bus[] {
  return examplesForStop(stop.id).flatMap((example, index) =>
    stop.routes.includes(example.route)
      ? [
          {
            id: `${stop.id}-${index}`,
            route: example.route,
            destination: example.destination,
            eta: now + example.delay * 60_000,
            vehicle: `Sample ${index + 1}`,
            direction: 'outbound',
            deck: example.deck,
            stopId: stop.id,
          },
        ]
      : [],
  )
}
export function demoObservations(bus: Bus, now: number): Observation[] {
  const index = Number(bus.id.split('-').at(-1))
  const value = examplesForStop(bus.stopId)[index]?.value
  return value == null
    ? []
    : [
        { level: value, at: now - 90_000, source: 'demo' },
        { level: value, at: now - 180_000, source: 'demo' },
      ]
}
