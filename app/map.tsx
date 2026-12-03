'use client'
import { useEffect, useRef, useState } from 'react'
import type { Stop } from '../lib/model'
type Point = { lat: number; lon: number }
export default function BusMap({
  stops,
  selected,
  pick,
  location,
  path = [],
  fallbackCentre,
}: {
  stops: Stop[]
  selected?: Stop
  pick: (stop: Stop) => void
  location?: Point
  path?: Point[]
  fallbackCentre?: Point
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let disposed = false
    let cleanup: () => void = () => {}
    if (!ref.current) return
    const element = ref.current
    void import('leaflet')
      .then((L) => {
        if (disposed) return
        const centre = selected ?? location ?? stops[0] ?? fallbackCentre ?? { lat: 51.5078, lon: -0.1283 }
        const map = L.map(element, { scrollWheelZoom: false }).setView([centre.lat, centre.lon], 15)
        cleanup = () => map.remove()
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on('tileerror', () => setFailed(true))
          .addTo(map)
        for (const stop of stops) {
          const marker = L.circleMarker([stop.lat, stop.lon], {
            radius: stop.id === selected?.id ? 10 : 7,
            color: '#fff',
            weight: 2,
            fillColor: '#cf343d',
            fillOpacity: 1,
          }).addTo(map)
          const label = document.createElement('span')
          label.textContent = stop.name
          marker.bindTooltip(label).on('click', () => pick(stop))
        }
        if (location)
          L.circleMarker([location.lat, location.lon], {
            radius: 8,
            color: '#fff',
            fillColor: '#2563eb',
            fillOpacity: 1,
          })
            .addTo(map)
            .bindTooltip('Your approximate location')
        if (path.length > 1)
          L.polyline(
            path.map((point) => [point.lat, point.lon]),
            { color: '#cf343d' },
          ).addTo(map)
      })
      .catch(() => setFailed(true))
    return () => {
      disposed = true
      cleanup()
    }
  }, [stops, selected, pick, location, path, fallbackCentre])
  return (
    <>
      <div className="map" ref={ref} aria-label="Map of bus stops" />
      {failed && <p className="muted">Map tiles are unavailable. Choose a stop from the list.</p>}
    </>
  )
}
