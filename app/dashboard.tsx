'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Armchair,
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  BusFront,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  FlaskConical,
  Heart,
  House,
  Info,
  LocateFixed,
  Map,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Radio,
  RefreshCw,
  Search,
  UserRound,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import JourneyPlanner from './journey-planner'
import { cities, cityIds, midlandsDepartures } from '../lib/cities'
import type { City } from '../lib/cities'
import { demoArrivals, demoObservations, demoStopsByCity } from '../lib/demo'
import { expiry, labels, minutes, predict, recommend, reportLabels } from '../lib/model'
import type { Bus, Observation, Occupancy, Preference, Stop } from '../lib/model'

const BusMap = dynamic(() => import('./map'), { ssr: false, loading: () => <p>Loading map…</p> })
const tabs = [
  ['Home', House],
  ['Map', Map],
  ['Report', MessageSquarePlus],
  ['Favourites', Heart],
  ['Profile', UserRound],
] as const
type Tab = (typeof tabs)[number][0]
type Mode = 'demo' | 'live'
type Preferences = { recommendation: Preference; dark: boolean; lower: boolean; accessibility: boolean }
type Saved = { key: string; label: string; value: string; kind: 'route' | 'stop' | 'journey'; stop?: Stop }
type Location = { lat: number; lon: number }
type RouteStop = { id: string; name: string; lat: number; lon: number }
type Payload<T> = { data: T; updatedAt: number; stale: boolean }
const defaults: Preferences = { recommendation: 'Balanced', dark: false, lower: false, accessibility: true }
const noPath: RouteStop[] = []
const walking = (stop: Stop) =>
  `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lon}&travelmode=walking`
const clock = (at: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }).format(
    at,
  )
const availability = (occupancy: Occupancy) =>
  occupancy.level === null ? 'Seat availability unknown' : labels[occupancy.level]
const tone = (level: number | null) =>
  level === null ? 'unknown' : level < 2 ? 'good' : level === 2 ? 'limited' : 'busy'
async function fetchData<T>(params: Record<string, string>, signal?: AbortSignal): Promise<Payload<T>> {
  const response = await fetch('/api/transport?' + new URLSearchParams(params), { signal, cache: 'no-store' })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'Transport data is unavailable.')
  return body
}
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('sc:' + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem('sc:' + key, JSON.stringify(value))
  } catch {
    /* Storage may be disabled. */
  }
}
function Badge({ occupancy }: { occupancy: Occupancy }) {
  return (
    <span className={'badge ' + tone(occupancy.level)}>
      <Armchair size={15} />
      {availability(occupancy)}
    </span>
  )
}
type VerifiedSeatMap = {
  source: 'verified'
  upper?: Record<number, 'available' | 'occupied'>
  lower?: Record<number, 'available' | 'occupied'>
}
function Deck({ bus, lower, verified }: { bus: Bus; lower: boolean; verified?: VerifiedSeatMap }) {
  const [deck, setDeck] = useState(lower ? 'Lower' : 'Upper')
  if (!bus.deck) return <p className="muted">Vehicle layout is unavailable.</p>
  const positions = bus.deck === 2 && deck === 'Upper' ? verified?.upper : verified?.lower
  return (
    <div className="deck">
      <div className="section-line">
        <strong>{bus.deck === 2 ? 'Double-decker' : 'Single-decker'} layout</strong>
        {bus.deck === 2 && (
          <div className="segmented">
            {['Upper', 'Lower'].map((item) => (
              <button key={item} aria-pressed={deck === item} onClick={() => setDeck(item)}>
                {item}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted">
        {verified ? 'Verified seat positions.' : 'Demonstration schematic · individual seat status unknown.'}{' '}
        P indicates priority seating.
      </p>
      <div className="seat-grid" aria-label={bus.deck === 2 ? deck + ' deck' : 'Single deck'}>
        {Array.from({ length: bus.deck === 2 && deck === 'Upper' ? 24 : 16 }, (_, i) => {
          const priority = i < 2 && (deck === 'Lower' || bus.deck === 1)
          const status = positions?.[i] ?? 'unknown'
          const label = (priority ? 'Priority seat' : 'Seat') + ' · ' + status
          return (
            <span title={label} aria-label={label} className={'seat-' + status} key={i}>
              {priority ? 'P ' : ''}
              {status === 'available' ? '✓' : status === 'occupied' ? '×' : priority ? '' : '?'}
            </span>
          )
        })}
      </div>
    </div>
  )
}
export default function Dashboard({
  initialMode,
  midlandsLive,
}: {
  initialMode: Mode
  midlandsLive: boolean
}) {
  const [city, setCity] = useState<City>('london')
  const [selectedMode, setSelectedMode] = useState(initialMode)
  return (
    <CityDashboard
      key={city}
      city={city}
      onCityChange={setCity}
      initialMode={selectedMode}
      onModeChange={setSelectedMode}
      midlandsLive={midlandsLive}
    />
  )
}

function CityDashboard({
  city,
  onCityChange,
  initialMode,
  onModeChange,
  midlandsLive,
}: {
  city: City
  onCityChange: (city: City) => void
  initialMode: Mode
  onModeChange: (mode: Mode) => void
  midlandsLive: boolean
}) {
  const { centre, name: cityName, provider } = cities[city]
  const regionalOffline = city !== 'london' && !midlandsLive
  const demoStops = demoStopsByCity[city]
  const storageSuffix = city === 'london' ? '' : ':' + city
  const [mode, setMode] = useState<Mode>(initialMode)
  const [tab, setTab] = useState<Tab>('Home')
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState('')
  const [searchVersion, setSearchVersion] = useState(0)
  const [recent, setRecent] = useState<string[]>([])
  const [prefs, setPrefs] = useState(defaults)
  const [favourites, setFavourites] = useState<Saved[]>([])
  const [stops, setStops] = useState<Stop[]>(initialMode === 'demo' ? demoStops : [])
  const [stop, setStop] = useState<Stop | undefined>(initialMode === 'demo' ? demoStops[0] : undefined)
  const [location, setLocation] = useState<Location>()
  const [locationError, setLocationError] = useState('')
  const [live, setLive] = useState<Payload<Bus[]>>()
  const [lastDemo, setLastDemo] = useState(0)
  const [now, setNow] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [online, setOnline] = useState(true)
  const [connected, setConnected] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reports, setReports] = useState<Record<string, Observation[]>>({})
  const [localReports, setLocalReports] = useState<Record<string, Observation[]>>({})
  const [detail, setDetail] = useState<Bus>()
  const [quickReport, setQuickReport] = useState<Bus>()
  const quickDialog = useRef<HTMLDialogElement>(null)
  const reportBusy = useRef(false)
  const [reportBus, setReportBus] = useState('')
  const [reportLevel, setReportLevel] = useState<number>()
  const [reportStatus, setReportStatus] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [onboard, setOnboard] = useState(false)
  const [upper, setUpper] = useState('')
  const [lower, setLower] = useState('')
  const [filter, setFilter] = useState('')
  const [routeFilter, setRouteFilter] = useState('')
  const [sequence, setSequence] = useState<RouteStop[]>([])
  const [description, setDescription] = useState('')
  const [disruptions, setDisruptions] = useState<string[]>([])
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    const dialog = quickDialog.current
    if (quickReport && dialog && !dialog.open) dialog.showModal()
  }, [quickReport])

  useEffect(() => {
    const initial = setTimeout(() => {
      const time = Date.now()
      setNow(time)
      setLastDemo(time)
      setRecent(load('recent' + storageSuffix, []))
      setPrefs(load('prefs', defaults))
      setFavourites(load('favourites' + storageSuffix, []))
      setLocalReports(load('reports', {}))
      setOnline(navigator.onLine)
    }, 0)
    const status = () => setOnline(navigator.onLine)
    const tick = setInterval(() => setNow(Date.now()), 10_000)
    window.addEventListener('online', status)
    window.addEventListener('offline', status)
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production')
      void navigator.serviceWorker.register('/sw.js').catch(() => {})
    return () => {
      clearTimeout(initial)
      clearInterval(tick)
      window.removeEventListener('online', status)
      window.removeEventListener('offline', status)
    }
  }, [storageSuffix])
  useEffect(() => {
    if (mode !== 'live') return
    const ctl = new AbortController()
    const waiting = setTimeout(() => {
      setLoading(true)
      setError('')
    }, 0)
    const coordinates = location ?? centre
    const params: Record<string, string> = searched
      ? { action: 'search', q: searched, city }
      : { action: 'nearby', lat: String(coordinates.lat), lon: String(coordinates.lon), city }
    void fetchData<Stop[]>(params, ctl.signal)
      .then(({ data, stale }) => {
        if (ctl.signal.aborted) return
        const saved =
          !searched && !location ? load<Stop | undefined>('last-stop:live:' + city, undefined) : undefined
        const nearby = saved && !data.some((item) => item.id === saved.id) ? [saved, ...data] : data
        setStops(nearby)
        if (searched && nearby[0]) save('last-stop:live:' + city, nearby[0])
        setStop((previous) => nearby.find((item) => item.id === previous?.id) ?? saved ?? nearby[0])
        if (stale) setError('Stop results are cached.')
      })
      .catch((reason: Error) => {
        if (!ctl.signal.aborted) setError(reason.message)
      })
      .finally(() => {
        clearTimeout(waiting)
        if (!ctl.signal.aborted) setLoading(false)
      })
    return () => {
      clearTimeout(waiting)
      ctl.abort()
    }
  }, [mode, searched, location, searchVersion, centre, city])
  const stopId = stop?.id
  useEffect(() => {
    if (mode !== 'live' || !stopId || regionalOffline) return
    const ctl = new AbortController()
    let running = false
    const reload = async () => {
      if (running) return
      running = true
      setLoading(true)
      setError('')
      try {
        const data = await fetchData<Bus[]>({ action: 'arrivals', stop: stopId, city }, ctl.signal)
        if (ctl.signal.aborted) return
        setLive(data)
        const cached = load<Record<string, Payload<Bus[]>>>('arrival-cache', {})
        const latest = Object.entries({ ...cached, [stopId]: data })
          .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
          .slice(0, 8)
        save('arrival-cache', Object.fromEntries(latest))
      } catch (reason) {
        if (!ctl.signal.aborted) {
          setLive((previous) =>
            previous
              ? { ...previous, stale: true }
              : load<Record<string, Payload<Bus[]>>>('arrival-cache', {})[stopId],
          )
          setError(reason instanceof Error ? reason.message : 'Transport data is unavailable.')
        }
      }
      try {
        const response = await fetch('/api/reports?' + new URLSearchParams({ stop: stopId }), {
          signal: ctl.signal,
          cache: 'no-store',
        })
        const data = await response.json()
        if (!ctl.signal.aborted) {
          setConnected(data.connected === true)
          setReporting(data.reporting === true)
          setReports(data.reports ?? {})
        }
      } catch {
        if (!ctl.signal.aborted) {
          setConnected(false)
          setReporting(false)
          setReports({})
        }
      }
      if (!ctl.signal.aborted) setLoading(false)
      running = false
    }
    void reload()
    const timer = setInterval(() => void reload(), 30_000)
    return () => {
      clearInterval(timer)
      ctl.abort()
    }
  }, [mode, stopId, refresh, city, regionalOffline])
  useEffect(() => {
    if (mode !== 'live' || !detail) return
    const ctl = new AbortController()
    const bus = detail
    const params = { line: bus.route, city }
    void fetchData<
      { routeSections: { direction: string; originationName: string; destinationName: string }[] }[]
    >({ action: 'route', ...params }, ctl.signal)
      .then((result) => {
        const section = result.data[0]?.routeSections.find((item) => item.direction === bus.direction)
        if (section) setDescription(section.originationName + ' to ' + section.destinationName)
      })
      .catch(() => {})
    void fetchData<{ description: string }[]>({ action: 'disruption', ...params }, ctl.signal)
      .then((result) => setDisruptions(result.data.map((item) => item.description)))
      .catch(() => {})
    if (bus.direction === 'inbound' || bus.direction === 'outbound')
      void fetchData<RouteStop[][]>({ action: 'sequence', ...params, direction: bus.direction }, ctl.signal)
        .then((result) => {
          const matching =
            result.data.find(
              (chain) =>
                chain.some((item) => item.id === bus.stopId) &&
                (!bus.destinationId || chain.some((item) => item.id === bus.destinationId)),
            ) ?? result.data.find((chain) => chain.some((item) => item.id === bus.stopId))
          if (matching) {
            const remainder = matching.slice(matching.findIndex((item) => item.id === bus.stopId) + 1)
            const destination = remainder.findIndex((item) => item.id === bus.destinationId)
            setSequence(destination < 0 ? remainder : remainder.slice(0, destination + 1))
          }
        })
        .catch(() => {})
    return () => ctl.abort()
  }, [detail, mode, city])

  const pick = useCallback(
    (next: Stop) => {
      setStop(next)
      save('last-stop:' + mode + ':' + city, next)
      setDetail(undefined)
      if (next.id === stopId) return
      setLive(undefined)
      setReporting(false)
      setReports({})
      setReportBus('')
      setFilter('')
      setRouteFilter('')
    },
    [stopId, mode, city],
  )
  function navigate(next: Tab) {
    setTab(next)
    setDetail(undefined)
    setReportStatus('')
    setReportLevel(undefined)
    window.scrollTo(0, 0)
  }
  function switchMode(next: Mode) {
    setMode(next)
    onModeChange(next)
    setSearched('')
    setQuery('')
    setError('')
    setConnected(false)
    setReporting(false)
    setLive(undefined)
    setReports({})
    setDetail(undefined)
    setReportBus('')
    setFilter('')
    setRouteFilter('')
    setStops(next === 'demo' ? demoStops : [])
    setStop(next === 'demo' ? demoStops[0] : undefined)
    setLastDemo(Date.now())
  }
  function search(value: string) {
    const term = value.trim()
    if (term.length < 2) return
    setQuery(term)
    setSearched(term)
    if (mode === 'live') {
      setSearchVersion((value) => value + 1)
      setLive(undefined)
      setReports({})
      setError('')
      setLoading(true)
      setStops([])
      setStop(undefined)
    }
    const history = [term, ...recent.filter((item) => item !== term)].slice(0, 5)
    setRecent(history)
    save('recent' + storageSuffix, history)
    if (mode === 'demo') {
      const matches = demoStops.filter((item) =>
        `${item.name} ${item.id} ${item.routes.join(' ')}`.toLowerCase().includes(term.toLowerCase()),
      )
      setStops(matches)
      if (matches[0]) pick(matches[0])
      else setStop(undefined)
    }
  }
  function locate() {
    setLocationError('')
    if (!navigator.geolocation) {
      setLocationError('Location is unavailable. Search for a stop instead.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          lat: Number(position.coords.latitude.toFixed(3)),
          lon: Number(position.coords.longitude.toFixed(3)),
        }
        if (Math.hypot(point.lat - centre.lat, (point.lon - centre.lon) * 0.62) > 0.16) {
          setLocationError(
            'Your location is outside ' + cityName + '. Choose your city or search for a stop.',
          )
          return
        }
        setLocation(point)
        setSearched('')
        setQuery('')
        if (mode === 'demo') {
          setStops(demoStops)
          pick(demoStops[0])
        }
      },
      () => setLocationError('Location access is unavailable. You can search for a stop instead.'),
      { enableHighAccuracy: false, timeout: 7500, maximumAge: 60_000 },
    )
  }
  function updatePrefs(next: Preferences) {
    setPrefs(next)
    save('prefs', next)
  }
  function toggleFavourite(item: Saved) {
    const list = favourites.some((entry) => entry.key === item.key)
      ? favourites.filter((entry) => entry.key !== item.key)
      : [...favourites, item]
    setFavourites(list)
    save('favourites' + storageSuffix, list)
  }
  function openDetail(bus: Bus) {
    setSequence([])
    setDescription('')
    setDisruptions([])
    setDetail(bus)
    window.scrollTo(0, 0)
  }
  const stale =
    mode === 'live' &&
    (!online ||
      Boolean(live?.stale) ||
      Boolean(live && now - live.updatedAt > 45_000) ||
      Boolean(error && live))
  const buses =
    mode === 'demo' && stop && lastDemo
      ? demoArrivals(stop, Math.max(lastDemo, now))
      : (live?.data.filter((bus) => bus.stopId === stopId && (stale || bus.eta >= now - 35_000)) ?? [])
  const occupancy = (bus: Bus) => {
    if (mode === 'demo')
      return predict([...(localReports[bus.id] ?? []), ...demoObservations(bus, now)], mode, now)
    return predict(stale ? [] : (reports[bus.id] ?? []), mode, now)
  }
  const choices = buses.map((bus) => ({ bus, occupancy: occupancy(bus) }))
  const suggested =
    stale || (mode === 'live' && (!filter || !routeFilter))
      ? undefined
      : recommend(choices, prefs.recommendation, filter, routeFilter, now)
  const first = choices.find(
    ({ bus }) => (!filter || bus.destination === filter) && (!routeFilter || bus.route === routeFilter),
  )
  const destinations = [...new Set(buses.map((bus) => bus.destination))]
  const routes = [...new Set(buses.map((bus) => bus.route))]
  const reportTarget = buses.find((bus) => bus.id === reportBus) ?? buses[0]
  function submitReport(event: React.FormEvent) {
    event.preventDefault()
    if (!reportTarget || reportLevel === undefined) return
    void saveReport(reportTarget, reportLevel, {
      upper: upper === '' ? undefined : Number(upper),
      lower: lower === '' ? undefined : Number(lower),
      onboard,
    })
  }
  async function saveReport(
    target: Bus,
    level: number,
    extras: Partial<Pick<Observation, 'upper' | 'lower' | 'onboard'>> = {},
  ) {
    if (reportBusy.current || (mode === 'live' && (!reporting || stale))) return
    reportBusy.current = true
    setSubmitting(true)
    setReportStatus('')
    try {
      if (mode === 'demo') {
        const timestamp = new Date().getTime()
        if ((localReports[target.id] ?? []).some((item) => timestamp - item.at < 5 * 60_000)) {
          setReportStatus('You already reported this demo bus recently.')
          return
        }
        const active = Object.fromEntries(
          Object.entries(localReports)
            .map(([key, value]) => [key, value.filter((item) => timestamp - item.at < expiry)])
            .filter(([, value]) => value.length),
        )
        const next = {
          ...active,
          [target.id]: [{ level, at: timestamp, source: 'demo' as const, ...extras }],
        }
        setLocalReports(next)
        setNow(timestamp)
        save('reports', next)
      } else {
        const response = await fetch('/api/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stop: target.stopId,
            bus: target.id,
            level,
            ...extras,
          }),
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Could not save this report.')
        setRefresh((value) => value + 1)
      }
      setReportStatus(
        mode === 'demo' ? 'Demo report saved on this device.' : 'Thanks. Your report was submitted.',
      )
      setReportLevel(undefined)
      if (quickDialog.current?.open) quickDialog.current.close()
    } catch (reason) {
      setReportStatus(reason instanceof Error ? reason.message : 'Could not submit report.')
    } finally {
      reportBusy.current = false
      setSubmitting(false)
    }
  }
  function refreshNow() {
    const time = Date.now()
    setNow(time)
    setLastDemo(time)
    setRefresh((value) => value + 1)
    if (mode === 'live' && !stopId) setSearchVersion((value) => value + 1)
  }
  function renderBus(bus: Bus, index = 0, quick = false) {
    const result = occupancy(bus)
    return (
      <article className="departure-card" key={bus.id}>
        <button className="arrival" onClick={() => openDetail(bus)}>
          <span className="route-number">{bus.route}</span>
          <span className="arrival-main">
            <strong>{bus.destination}</strong>
            <Badge occupancy={result} />
            <small>
              {result.source} ·{' '}
              {result.confidence === 'Unavailable'
                ? 'Confidence unavailable'
                : result.confidence + ' confidence'}
              {result.at !== null ? ' · ' + clock(result.at) : ''}
            </small>
          </span>
          <span className="arrival-time">
            <strong>{stale ? 'Cached' : minutes(bus.eta, now)}</strong>
            <small>{stale ? clock(bus.eta) : bus.vehicle || 'Estimated arrival'}</small>
          </span>
          <ChevronRight className="arrival-chevron" size={18} />
          {index === 0 && <span className="sr">First listed arrival</span>}
        </button>
        {quick && (mode === 'demo' || (reporting && !stale)) && (
          <button
            className="text-button quick-report"
            onClick={() => {
              setReportStatus('')
              setQuickReport(bus)
            }}
          >
            <MessageSquarePlus size={15} /> Report crowding{' '}
            <span className="sr">
              on {bus.route} to {bus.destination}
            </span>
          </button>
        )}
      </article>
    )
  }
  function renderStops() {
    return (
      <div className="panel stops-panel" id="nearby-stops">
        <div className="section-line">
          <div>
            <span className="eyebrow">
              <MapPin size={14} /> YOUR AREA
            </span>
            <h2>{searched ? 'Search results' : 'Nearby stops'}</h2>
          </div>
          <button className="icon-button" onClick={() => navigate('Map')} aria-label="View map">
            <Map size={20} />
          </button>
        </div>
        <div className="stop-list">
          {stops.length === 0 && (
            <p className="muted">
              {loading ? 'Finding bus stops…' : 'No stops found. Try a different search.'}
            </p>
          )}
          {stops.slice(0, 12).map((item) => (
            <button
              className={'stop-row ' + (item.id === stopId ? 'chosen' : '')}
              key={item.id}
              aria-pressed={item.id === stopId}
              onClick={() => pick(item)}
            >
              <span className="stop-letter">{item.letter || <MapPin size={16} />}</span>
              <span>
                <strong>{item.name}</strong>
                <small>
                  {item.distance !== undefined ? Math.round(item.distance) + ' m away · ' + item.id : item.id}
                </small>
                <span className="mini-routes">
                  {item.routes.slice(0, 8).map((route) => (
                    <span key={route}>{route}</span>
                  ))}
                </span>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        {stop && (
          <a className="walk" href={walking(stop)} target="_blank" rel="noreferrer">
            <Navigation size={16} /> Walking directions <ArrowUpRight size={15} />
          </a>
        )}
      </div>
    )
  }
  return (
    <div className="app" data-theme={prefs.dark ? 'dark' : 'light'}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <button className="brand" onClick={() => navigate('Home')}>
            <span className="brand-icon">
              <BusFront size={24} />
            </span>
            <span>SeatScout</span>
          </button>
          <div className="header-right">
            <select
              className="city-picker"
              aria-label="City"
              value={city}
              onChange={(event) => onCityChange(event.target.value as City)}
            >
              {cityIds.map((id) => (
                <option value={id} key={id}>
                  {cities[id].name}
                </option>
              ))}
            </select>
            <span className={'status ' + (mode === 'demo' ? 'demo-status' : 'live-status')}>
              <i />
              {!online
                ? 'Offline'
                : mode === 'demo'
                  ? 'Demo mode'
                  : stale
                    ? 'Cached transport'
                    : error
                      ? provider + ' unavailable'
                      : live
                        ? provider + ' transport'
                        : regionalOffline
                          ? 'Stop directory'
                          : provider + ' mode'}
            </span>
            <button className="avatar" aria-label="Open profile" onClick={() => navigate('Profile')}>
              <UserRound size={18} />
            </button>
          </div>
        </div>
      </header>
      <dialog
        ref={quickDialog}
        className="quick-dialog"
        aria-labelledby="quick-title"
        onClose={() => setQuickReport(undefined)}
      >
        {quickReport && (
          <>
            <h2 id="quick-title">Report crowding</h2>
            <p>
              Route {quickReport.route} to {quickReport.destination}
              {mode === 'demo' ? ' · Demo' : ''}
            </p>
            <div className="quick-choices">
              {reportLabels.map((label, level) => (
                <button
                  key={label}
                  className="report-choice"
                  disabled={submitting}
                  onClick={() => void saveReport(quickReport, level)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p role="status">{reportStatus}</p>
            <button className="chip" onClick={() => quickDialog.current?.close()}>
              Cancel
            </button>
          </>
        )}
      </dialog>
      <main id="main" className="main" ref={main}>
        {tab === 'Home' && !detail && (
          <>
            <section className="board-header">
              <div className="board-heading">
                <h1>Departures</h1>
                <span className="board-city">
                  <MapPin size={15} /> {cityName.toUpperCase()} BUS COMPANION
                </span>
              </div>
              <div className="board-search">
                <form
                  className="search"
                  onSubmit={(event) => {
                    event.preventDefault()
                    search(query)
                  }}
                >
                  <Search size={20} />
                  <input
                    aria-label="Search for a bus stop"
                    placeholder="Search for a bus stop or area"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    minLength={2}
                    maxLength={80}
                    required
                  />
                  <button type="submit" aria-label="Search">
                    <ArrowRight size={20} />
                  </button>
                </form>
                <div className="board-location">
                  <button onClick={locate}>
                    <LocateFixed size={16} /> Use my location
                  </button>
                  <span>
                    {location
                      ? mode === 'demo'
                        ? 'Location enabled · sample stops'
                        : 'Approximate location enabled'
                      : mode === 'demo'
                        ? 'Central ' + cityName + ' · Demo area'
                        : 'Central ' + cityName + ' · Default area'}
                  </span>
                </div>
                {locationError && (
                  <p className="notice" role="status">
                    {locationError}
                  </p>
                )}
              </div>
            </section>
            <div className="data-banner">
              <span className="data-icon">
                {mode === 'demo' ? <FlaskConical size={19} /> : <Radio size={19} />}
              </span>
              <div>
                <strong>
                  {mode === 'demo'
                    ? 'You’re exploring demonstration mode'
                    : regionalOffline
                      ? 'Real stops · Live arrivals unavailable in SeatScout'
                      : provider +
                        (connected
                          ? ' arrivals · Occupancy database connected'
                          : ' arrivals · Occupancy database unavailable')}
                </strong>
                <p>
                  {mode === 'demo'
                    ? 'Sample arrivals and seating reports are used throughout this view.'
                    : regionalOffline
                      ? 'Browse real stops here and check departure times with TfWM.'
                      : stale
                        ? 'Cached data is labelled below. Refresh to check for current arrivals.'
                        : provider + ' provides transport data. Seating is based on available observations.'}
                </p>
              </div>
              <button className="text-button" onClick={() => switchMode(mode === 'demo' ? 'live' : 'demo')}>
                {mode === 'demo' ? (regionalOffline ? 'Browse real stops' : 'Switch to live') : 'Open demo'}{' '}
                <ArrowRight size={16} />
              </button>
            </div>
            {(!online || error) && (
              <p role="status" className="notice">
                {!online ? 'You’re offline. Any saved arrivals are historical. ' : ''}
                {error}
              </p>
            )}
            <div className="dashboard-grid departure-grid">
              <section className="panel departures">
                <div className="section-line">
                  <div>
                    <span className="eyebrow">
                      <Radio size={14} />{' '}
                      {mode === 'demo'
                        ? 'DEMO DEPARTURES'
                        : regionalOffline
                          ? 'STOP INFORMATION'
                          : provider.toUpperCase() + ' DEPARTURES'}
                    </span>
                    <h2>Approaching buses</h2>
                    <p className="muted at-stop">
                      {stop?.name ?? 'Choose a stop'}
                      {live && mode === 'live' ? ' · Updated ' + clock(live.updatedAt) : ''}
                    </p>
                    <a className="text-button" href="#nearby-stops">
                      Change stop
                    </a>
                  </div>
                  <button aria-label="Refresh arrivals" className="icon-button" onClick={refreshNow}>
                    <RefreshCw size={19} />
                  </button>
                </div>
                {now > 0 && stopId && !regionalOffline && (buses.length > 0 || !stale) && (
                  <JourneyPlanner
                    key={mode + ':' + stopId}
                    city={city}
                    mode={mode}
                    stopId={stopId}
                    buses={buses}
                    occupancies={Object.fromEntries(
                      choices.map((choice) => [choice.bus.id, choice.occupancy]),
                    )}
                    reports={mode === 'demo' ? localReports : reports}
                    stale={stale}
                    now={now}
                  />
                )}
                <details className="board-filters">
                  <summary>Filter departures</summary>
                  <div className="filters">
                    <label>
                      <span className="sr">Destination</span>
                      <select
                        aria-label="Destination"
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                      >
                        <option value="">Any destination</option>
                        {[...new Set([...destinations, ...(filter ? [filter] : [])])].map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="sr">Recommendation preference</span>
                      <select
                        aria-label="Recommendation preference"
                        value={prefs.recommendation}
                        onChange={(event) =>
                          updatePrefs({ ...prefs, recommendation: event.target.value as Preference })
                        }
                      >
                        <option>Balanced</option>
                        <option>Fastest arrival</option>
                        <option>Best chance of a seat</option>
                      </select>
                    </label>
                    <label>
                      <span className="sr">Route</span>
                      <select
                        aria-label="Route"
                        value={routeFilter}
                        onChange={(event) => setRouteFilter(event.target.value)}
                      >
                        <option value="">Any route</option>
                        {[...new Set([...routes, ...(routeFilter ? [routeFilter] : [])])].map((route) => (
                          <option value={route} key={route}>
                            Route {route}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </details>
                {suggested && (
                  <div className="recommendation">
                    <span className="recommend-icon">
                      <Compass size={21} />
                    </span>
                    <div>
                      <strong>{mode === 'demo' ? 'Demo recommendation' : 'Suggested bus'}</strong>
                      <p>
                        Route {suggested.bus.route} to {suggested.bus.destination} ·{' '}
                        {minutes(suggested.bus.eta, now)}. {availability(suggested.occupancy)}.
                        {first && first.bus.id !== suggested.bus.id
                          ? ' The first compatible bus is ' + minutes(first.bus.eta, now).toLowerCase() + '.'
                          : ''}
                      </p>
                      <small>Availability can change before you board.</small>
                    </div>
                  </div>
                )}
                {!quickReport && reportStatus && <p role="status">{reportStatus}</p>}
                <div aria-busy={loading} className="arrival-list">
                  {buses
                    .filter(
                      (bus) =>
                        (!filter || bus.destination === filter) &&
                        (!routeFilter || bus.route === routeFilter),
                    )
                    .map((bus, index) => renderBus(bus, index, true))}
                  {loading && buses.length === 0 && (
                    <p role="status" className="muted">
                      Loading arrivals…
                    </p>
                  )}
                  {!loading &&
                    buses.length === 0 &&
                    (regionalOffline && mode === 'live' ? (
                      <a className="text-button" href={midlandsDepartures} target="_blank" rel="noreferrer">
                        Check departures with TfWM <ArrowUpRight size={16} />
                      </a>
                    ) : (
                      <p className="muted">No arrivals are available for this stop.</p>
                    ))}
                </div>
              </section>
              <div>
                {renderStops()}
                {favourites.length > 0 && (
                  <div className="panel small-panel">
                    <h2>Favourites</h2>
                    {favourites.slice(0, 4).map((item) => (
                      <button key={item.key} className="chip" onClick={() => navigate('Favourites')}>
                        <Heart size={14} />
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {recent.length > 0 && (
              <div className="recent">
                <Clock3 size={15} />
                <span>Recent searches</span>
                {recent.map((item) => (
                  <button key={item} onClick={() => search(item)}>
                    {item}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {detail && (
          <section className="panel subpage">
            <button className="text-button" onClick={() => setDetail(undefined)}>
              <ChevronLeft size={18} /> Back to buses
            </button>
            <div className="detail-title">
              <span className="route-number">{detail.route}</span>
              <div>
                <h1>To {detail.destination}</h1>
                <p className="muted">
                  {stale ? 'Cached arrival at ' + clock(detail.eta) : minutes(detail.eta, now)} ·{' '}
                  {detail.vehicle ?? 'Vehicle ID unavailable'} · {detail.direction ?? 'Direction unavailable'}
                </p>
              </div>
            </div>
            <div className="detail-grid">
              <div>
                <h2>Seat availability</h2>
                <Badge occupancy={occupancy(detail)} />
                <p>{occupancy(detail).reason}</p>
                <p className="muted">
                  {occupancy(detail).source} · Confidence {occupancy(detail).confidence.toLowerCase()}
                  {occupancy(detail).at !== null ? ' · Updated ' + clock(occupancy(detail).at!) : ''}
                </p>
                <Deck key={detail.id} bus={detail} lower={prefs.lower} />
                <button
                  className="primary"
                  disabled={mode === 'live' && (!reporting || stale)}
                  onClick={() => {
                    setReportBus(detail.id)
                    navigate('Report')
                  }}
                >
                  <MessageSquarePlus size={18} /> Report occupancy
                </button>
              </div>
              <div>
                <h2>Route and upcoming stops</h2>
                <p>{description || 'Route ' + detail.route + ' towards ' + detail.destination}</p>
                {disruptions.map((text) => (
                  <p className="notice" key={text}>
                    {text}
                  </p>
                ))}
                {sequence.length > 0 ? (
                  <ol>
                    {sequence.slice(0, 8).map((item, i) => (
                      <li key={item.id + i}>{item.name}</li>
                    ))}
                  </ol>
                ) : mode === 'demo' ? (
                  <p className="muted">Sample journey terminates at {detail.destination}.</p>
                ) : (
                  <p className="muted">Upcoming stops are unavailable for this arrival.</p>
                )}
                {sequence.length > 0 && (
                  <>
                    <p className="muted">Map connects upcoming stops in sequence.</p>
                    <BusMap
                      stops={stop ? [stop] : []}
                      selected={stop}
                      pick={pick}
                      path={stop ? [stop, ...sequence] : sequence}
                    />
                  </>
                )}
                <h2>Recent reports</h2>
                {(mode === 'demo'
                  ? [...(localReports[detail.id] ?? []), ...demoObservations(detail, now)]
                  : stale
                    ? []
                    : (reports[detail.id] ?? [])
                )
                  .filter((item) => now - item.at < expiry)
                  .slice(0, 5)
                  .map((item, i) => (
                    <p key={i} className="report-history">
                      {reportLabels[item.level]} · {clock(item.at)}
                      {item.lower !== undefined ? ' · Lower deck: ' + reportLabels[item.lower] : ''}
                      {item.upper !== undefined ? ' · Upper deck: ' + reportLabels[item.upper] : ''}
                    </p>
                  ))}
                <h2>Other route {detail.route} buses</h2>
                {buses.filter(
                  (bus) =>
                    bus.route === detail.route &&
                    bus.destination === detail.destination &&
                    bus.id !== detail.id,
                ).length ? (
                  buses
                    .filter(
                      (bus) =>
                        bus.route === detail.route &&
                        bus.destination === detail.destination &&
                        bus.id !== detail.id,
                    )
                    .map((bus, index) => renderBus(bus, index))
                ) : (
                  <p className="muted">No matching alternative departures.</p>
                )}
              </div>
            </div>
            <div className="actions">
              <button
                className="chip"
                onClick={() =>
                  toggleFavourite({
                    key: 'route:' + detail.route,
                    kind: 'route',
                    value: detail.route,
                    label: 'Route ' + detail.route,
                  })
                }
              >
                <Heart size={17} />
                {favourites.some((item) => item.key === 'route:' + detail.route)
                  ? 'Remove route'
                  : 'Save route'}
              </button>
              <button
                className="chip"
                onClick={() =>
                  toggleFavourite({
                    key: 'journey:' + detail.stopId + ':' + detail.route + ':' + detail.destination,
                    kind: 'journey',
                    value: JSON.stringify({
                      stop: stop?.name,
                      route: detail.route,
                      destination: detail.destination,
                    }),
                    label: detail.route + ' to ' + detail.destination,
                    stop,
                  })
                }
              >
                <Heart size={17} />{' '}
                {favourites.some(
                  (item) =>
                    item.key === 'journey:' + detail.stopId + ':' + detail.route + ':' + detail.destination,
                )
                  ? 'Remove journey'
                  : 'Save journey'}
              </button>
            </div>
          </section>
        )}
        {tab === 'Map' && !detail && (
          <section className="subpage">
            <h1>Bus map</h1>
            <p className="muted">
              {mode === 'demo'
                ? 'Demonstration stops in central ' + cityName + '.'
                : 'Nearby bus stops and selected departure information.'}
            </p>
            <div className="dashboard-grid">
              {renderStops()}
              <div className="panel">
                <BusMap
                  stops={stops}
                  selected={stop}
                  pick={pick}
                  location={location}
                  path={noPath}
                  fallbackCentre={centre}
                />
                <h2>{stop?.name ?? 'Select a stop'}</h2>
                {buses.slice(0, 4).map((bus, index) => renderBus(bus, index))}
              </div>
            </div>
          </section>
        )}
        {tab === 'Report' && (
          <section className="panel subpage narrow">
            <span className="eyebrow">
              <MessageSquarePlus size={15} /> PASSENGER REPORT
            </span>
            <h1>How busy is your bus?</h1>
            <p className="muted">
              {mode === 'demo'
                ? 'Demo reports are saved only on this device.'
                : 'Your anonymous report helps other passengers plan their journey.'}
            </p>
            <form className="report-form" onSubmit={submitReport}>
              <label htmlFor="bus-select">Select your bus</label>
              <select
                id="bus-select"
                value={reportTarget?.id ?? ''}
                onChange={(event) => {
                  setReportBus(event.target.value)
                  setReportStatus('')
                }}
              >
                {!buses.length && <option value="">No approaching buses</option>}
                {buses.map((bus) => (
                  <option key={bus.id} value={bus.id}>
                    {bus.route} to {bus.destination} · {stale ? 'Cached' : minutes(bus.eta, now)}
                  </option>
                ))}
              </select>
              <fieldset>
                <legend>How many seats are available?</legend>
                {reportLabels.map((label, index) => (
                  <button
                    type="button"
                    key={label}
                    className={'report-choice ' + (reportLevel === index ? 'selected' : '')}
                    aria-pressed={reportLevel === index}
                    onClick={() => setReportLevel(index)}
                  >
                    <Armchair size={18} />
                    {label}
                  </button>
                ))}
              </fieldset>
              <details>
                <summary>Optional deck information</summary>
                <label>
                  Upper deck
                  <select value={upper} onChange={(event) => setUpper(event.target.value)}>
                    <option value="">Unreported</option>
                    {reportLabels.map((label, index) => (
                      <option key={label} value={index}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Lower deck
                  <select value={lower} onChange={(event) => setLower(event.target.value)}>
                    <option value="">Unreported</option>
                    {reportLabels.map((label, index) => (
                      <option key={label} value={index}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={onboard}
                    onChange={(event) => setOnboard(event.target.checked)}
                  />{' '}
                  I’m onboard
                </label>
              </details>
              {mode === 'live' && (!reporting || stale) && (
                <p className="notice">
                  Live reporting requires current arrivals and a configured reporting service.
                </p>
              )}
              <button
                className="primary"
                disabled={
                  !reportTarget ||
                  reportLevel === undefined ||
                  submitting ||
                  (mode === 'live' && (!reporting || stale))
                }
              >
                {submitting ? 'Submitting…' : 'Submit report'} <ArrowRight size={17} />
              </button>
              <p role="status">{reportStatus}</p>
            </form>
          </section>
        )}
        {tab === 'Favourites' && (
          <section className="panel subpage narrow">
            <h1>Favourites</h1>
            <p className="muted">Keep your regular routes, stops and journeys close.</p>
            {stop && (
              <button
                className="primary"
                onClick={() =>
                  toggleFavourite({
                    key: 'stop:' + stop.id,
                    kind: 'stop',
                    value: stop.name,
                    label: stop.name,
                    stop,
                  })
                }
              >
                <Heart size={17} />
                {favourites.some((item) => item.key === 'stop:' + stop.id)
                  ? 'Remove current stop'
                  : 'Save current stop'}
              </button>
            )}
            {favourites.length === 0 ? (
              <p className="notice">Open a bus to save a route or journey, or save your current stop.</p>
            ) : (
              <ul className="saved-list">
                {favourites.map((item) => (
                  <li key={item.key}>
                    <button
                      className="text-button"
                      onClick={() => {
                        navigate('Home')
                        if (item.kind === 'stop') {
                          if (item.stop && item.stop.id.startsWith('demo-') === (mode === 'demo')) {
                            setStops([item.stop])
                            pick(item.stop)
                          } else search(item.value)
                        }
                        if (item.kind === 'route') {
                          setFilter('')
                          setRouteFilter(item.value)
                        }
                        if (item.kind === 'journey') {
                          const trip = JSON.parse(item.value) as {
                            stop?: string
                            route: string
                            destination: string
                          }
                          if (item.stop && item.stop.id.startsWith('demo-') === (mode === 'demo')) {
                            setStops([item.stop])
                            pick(item.stop)
                          } else if (trip.stop) search(trip.stop)
                          setRouteFilter(trip.route)
                          setFilter(trip.destination)
                        }
                      }}
                    >
                      <Heart size={17} />
                      {item.label}
                    </button>
                    <button
                      className="chip"
                      aria-label={'Remove ' + item.label}
                      onClick={() => toggleFavourite(item)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {tab === 'Profile' && (
          <section className="panel subpage narrow">
            <h1>Profile & preferences</h1>
            <p className="muted">Guest profile · saved on this device.</p>
            <div className="settings">
              <label>
                <ArrowDownUp size={18} /> Recommendations
                <select
                  value={prefs.recommendation}
                  onChange={(event) =>
                    updatePrefs({ ...prefs, recommendation: event.target.value as Preference })
                  }
                >
                  <option>Balanced</option>
                  <option>Fastest arrival</option>
                  <option>Best chance of a seat</option>
                </select>
              </label>
              <label>
                Dark mode
                <input
                  type="checkbox"
                  checked={prefs.dark}
                  onChange={(event) => updatePrefs({ ...prefs, dark: event.target.checked })}
                />
              </label>
              <label>
                Show lower deck first
                <input
                  type="checkbox"
                  checked={prefs.lower}
                  onChange={(event) => updatePrefs({ ...prefs, lower: event.target.checked })}
                />
              </label>
              <label>
                Show accessibility information
                <input
                  type="checkbox"
                  checked={prefs.accessibility}
                  onChange={(event) => updatePrefs({ ...prefs, accessibility: event.target.checked })}
                />
              </label>
              {prefs.accessibility && (
                <p className="muted">
                  Priority seats are marked in demo layouts. Consult {provider} for current vehicle and stop
                  accessibility.
                </p>
              )}
              <button className="chip" onClick={location ? () => setLocation(undefined) : locate}>
                <LocateFixed size={17} />
                {location ? 'Forget approximate location' : 'Use approximate location'}
              </button>
              {locationError && <p role="status">{locationError}</p>}
              <button className="chip" onClick={() => switchMode(mode === 'demo' ? 'live' : 'demo')}>
                {mode === 'demo' ? (regionalOffline ? 'Browse real stops' : 'Switch to live') : 'Open demo'}
              </button>
              <button
                className="chip"
                onClick={() => {
                  for (const key of Object.keys(localStorage))
                    if (key.startsWith('sc:')) localStorage.removeItem(key)
                  setFavourites([])
                  setPrefs(defaults)
                  setLocalReports({})
                  setRecent([])
                  setLocation(undefined)
                  setReportStatus('Local data cleared.')
                }}
              >
                Clear local data
              </button>
              <p role="status">{reportStatus}</p>
            </div>
            <h2>Install SeatScout</h2>
            <p>On iPhone, open in Safari, tap Share, choose Add to Home Screen, then tap Add.</p>
            <p>On Android, open the browser menu and choose Install app or Add to Home screen.</p>
            <p>
              <a href="/privacy">Privacy notice</a> · <a href="/terms">Terms of use</a>
            </p>
          </section>
        )}
        <footer className="footer">
          <Info size={15} />{' '}
          {city === 'london'
            ? 'Transport data provided by Transport for London.'
            : 'Bus stop data from the Department for Transport (NaPTAN), under the Open Government Licence.'}{' '}
          SeatScout is independent.
          <span>Times shown in London time.</span>
        </footer>
      </main>
      <nav className="bottom-nav" aria-label="Main navigation">
        <div>
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              aria-current={tab === name ? 'page' : undefined}
              className={tab === name ? 'active' : ''}
              onClick={() => navigate(name)}
            >
              <Icon size={21} />
              <span>{name}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
