import directory from './data/west-midlands-stops.json'
import { cities } from './cities'
import type { MidlandsCity } from './cities'
import type { Stop } from './model'

type DirectoryStop = Stop & { area: string; indicator: string }
type Row = [string, string, string, string, number, number]

function normalise(rows: Row[]): DirectoryStop[] {
  return rows.map(([id, name, area, indicator, lat, lon]) => ({
    id,
    name,
    area,
    indicator,
    lat,
    lon,
    routes: [],
  }))
}

const stopsByCity = {
  coventry: normalise(directory.coventry as Row[]),
  birmingham: normalise(directory.birmingham as Row[]),
}

export function midlandsStops(
  city: MidlandsCity,
  criteria: { query: string } | { lat: number; lon: number },
): Stop[] {
  const centre = 'query' in criteria ? cities[city].centre : criteria
  const query = 'query' in criteria ? criteria.query.toLowerCase().trim() : ''
  const latitude = Math.cos((centre.lat * Math.PI) / 180)
  return stopsByCity[city]
    .filter(
      (stop) =>
        !query || `${stop.name} ${stop.area} ${stop.indicator} ${stop.id}`.toLowerCase().includes(query),
    )
    .map(({ area, indicator, ...stop }) => ({
      ...stop,
      name: [stop.name, area && area !== stop.name ? area : '', indicator].filter(Boolean).join(' · '),
      distance: Math.round(111_195 * Math.hypot(stop.lat - centre.lat, (stop.lon - centre.lon) * latitude)),
    }))
    .filter((stop) => query || stop.distance <= 1200)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 20)
    .map((stop) => (query ? { ...stop, distance: undefined } : stop))
}
