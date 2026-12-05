'use client'

import { useEffect, useMemo, useState } from 'react'
import { Armchair, Bell, Clock3, Heart } from 'lucide-react'
import { compareJourneys, downstream, matchArrival, sampleDownstream } from '../lib/journey'
import type { JourneyOption, StopSequences } from '../lib/journey'
import { labels, minutes, predict } from '../lib/model'
import type { Bus, Observation, Occupancy } from '../lib/model'
import type { City } from '../lib/cities'

type Save = { destination: string; watch: boolean; shortStanding: boolean; lowerDeck: boolean }
const defaults: Save = { destination: '', watch: false, shortStanding: false, lowerDeck: false }
const clock = (at: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }).format(
    at,
  )
async function request<T>(params: Record<string, string>, signal: AbortSignal): Promise<T | undefined> {
  try {
    const response = await fetch('/api/transport?' + new URLSearchParams(params), {
      signal,
      cache: 'no-store',
    })
    if (!response.ok) return
    const result = await response.json()
    if (!result.stale) return result.data
  } catch {
    /* Incomplete paths and arrival estimates are left unavailable. */
  }
}
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
function save<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Private mode may disable storage. */
  }
}
function evidence(value: Occupancy, now: number) {
  if (value.level === null || value.at === null) return 'Seat availability unknown'
  const age = Math.floor((now - value.at) / 60_000)
  return (
    labels[value.level] +
    (value.source === 'Verified live occupancy' ? ' observed' : ' reported or estimated') +
    (age < 1 ? ' just now' : ' · ' + age + ' min ago')
  )
}

export default function JourneyPlanner({
  city,
  stopId,
  mode,
  buses,
  occupancies,
  reports,
  stale,
  now,
}: {
  city: City
  stopId: string
  mode: 'demo' | 'live'
  buses: Bus[]
  occupancies: Record<string, Occupancy>
  reports: Record<string, Observation[]>
  stale: boolean
  now: number
}) {
  const key = 'sc:journey:' + city + ':' + mode + ':' + stopId
  const [stored, setStored] = useState<Save>(() => read(key, defaults))
  const [expanded, setExpanded] = useState(Boolean(stored.destination))
  const [selected, setSelected] = useState(stored.destination)
  const [prefs, setPrefs] = useState(stored)
  const [completed, setCompleted] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [sendingFeedback, setSendingFeedback] = useState(false)
  const [pattern, setPattern] = useState<{ key: string; stop: string; samples: number }>()
  const [paths, setPaths] = useState<Record<string, StopSequences>>({})
  const [destinationArrivals, setDestinationArrivals] = useState<{ stop: string; buses: Bus[] }>()
  const [loading, setLoading] = useState(false)
  const routes = JSON.stringify(
    [
      ...new Set(
        buses
          .slice(0, 18)
          .flatMap((bus) =>
            bus.direction === 'inbound' || bus.direction === 'outbound'
              ? [bus.route + ':' + bus.direction]
              : [],
          ),
      ),
    ]
      .sort()
      .slice(0, 8),
  )
  useEffect(() => {
    if ((!expanded && !stored.watch) || stale || mode !== 'live') return
    const controller = new AbortController()
    const keys: string[] = JSON.parse(routes)
    const timer = setTimeout(() => setLoading(true), 0)
    void Promise.all(
      keys.map(async (key) => {
        const [line, direction] = key.split(':')
        return [
          key,
          await request<StopSequences>({ action: 'sequence', city, line, direction }, controller.signal),
        ] as const
      }),
    ).then((entries) => {
      if (controller.signal.aborted) return
      setPaths(Object.fromEntries(entries.flatMap(([key, value]) => (value ? [[key, value]] : []))))
      setLoading(false)
      clearTimeout(timer)
    })
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [expanded, stale, mode, routes, city, stored.watch])
  const bucket = Math.floor(now / 30_000)
  useEffect(() => {
    if (!expanded || !selected || stale || mode !== 'live') return
    const controller = new AbortController()
    void request<Bus[]>({ action: 'arrivals', city, stop: selected }, controller.signal).then((buses) => {
      if (!controller.signal.aborted)
        setDestinationArrivals({
          stop: selected,
          buses: (buses ?? []).filter((bus) => bus.stopId === selected),
        })
    })
    return () => controller.abort()
  }, [expanded, selected, city, stale, mode, bucket])

  const journeys = useMemo(
    () =>
      buses.map((bus) => ({
        bus,
        downstream:
          mode === 'demo'
            ? sampleDownstream(bus)
            : downstream(bus, paths[bus.route + ':' + bus.direction] ?? []),
      })),
    [buses, mode, paths],
  )
  const stops = [
    ...new Map(journeys.flatMap((journey) => journey.downstream).map((stop) => [stop.id, stop])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name))
  const options: JourneyOption[] = journeys.flatMap(({ bus, downstream }) => {
    const index = downstream.findIndex((stop) => stop.id === selected)
    if (index < 0 || stale) return []
    const occupancy = prefs.lowerDeck
      ? predict(
          (reports[bus.id] ?? []).flatMap((report) =>
            report.lower === undefined ? [] : [{ ...report, level: report.lower }],
          ),
          mode,
          now,
        )
      : occupancies[bus.id]
    return [
      {
        bus,
        occupancy,
        stops: downstream[index].hops ?? index + 1,
        arrival:
          mode === 'demo'
            ? bus.eta + (downstream[index].hops ?? index + 1) * 4 * 60_000
            : destinationArrivals?.stop === selected
              ? matchArrival(bus, destinationArrivals.buses)
              : undefined,
      },
    ]
  })
  const { next, alternative } = compareJourneys(options, now)
  const compare = [next, alternative ?? options.find((option) => option.bus.id !== next?.bus.id)].filter(
    (option): option is JourneyOption => Boolean(option),
  )
  const watch =
    mode === 'live' &&
    stored.watch &&
    stored.destination === selected &&
    next &&
    next.occupancy.level !== null &&
    next.occupancy.level >= 2 &&
    alternative
  const path = journeys.find((journey) => journey.bus.id === next?.bus.id)?.downstream ?? []
  const direction = next?.bus.direction
  const route = next?.bus.route
  const intermediate = path
    .slice(
      0,
      Math.max(
        0,
        path.findIndex((stop) => stop.id === selected),
      ),
    )
    .slice(0, 6)
  const intermediateIds = intermediate.map((stop) => stop.id).join(',')
  const patternKey = [stopId, route, direction, selected, intermediateIds].join('|')
  useEffect(() => {
    if (
      mode !== 'live' ||
      !expanded ||
      stale ||
      !selected ||
      !route ||
      !direction ||
      !intermediateIds ||
      prefs.lowerDeck
    )
      return
    const controller = new AbortController()
    const ids = intermediateIds.split(',')
    const params = new URLSearchParams({ board: stopId, route, direction })
    ids.forEach((id) => params.append('stop', id))
    void fetch('/api/journey?' + params, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok || controller.signal.aborted) return
        const data = (await response.json()) as { patterns: { stop: string; samples: number }[] }
        const match = ids.flatMap((id) => data.patterns.filter((row) => row.stop === id))[0]
        if (!controller.signal.aborted) setPattern(match ? { key: patternKey, ...match } : undefined)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [
    mode,
    expanded,
    stale,
    selected,
    route,
    direction,
    intermediateIds,
    stopId,
    patternKey,
    prefs.lowerDeck,
  ])
  const improvement =
    !stale && !prefs.lowerDeck && pattern?.key === patternKey
      ? intermediate.find((stop) => stop.id === pattern.stop)
      : undefined
  function remember(watch: boolean) {
    const value = { ...prefs, destination: selected, watch }
    setStored(value)
    save(key, value)
  }
  async function recordFeedback(value: string) {
    if (sendingFeedback) return
    if (mode === 'demo') {
      const feedbackKey = 'sc:journey-feedback'
      const previous = read<{ choice: string; mode: string }[]>(feedbackKey, [])
      save(feedbackKey, [...previous.slice(-29), { choice: value, mode }])
      setFeedback('Demo feedback saved on this device.')
      return
    }
    setSendingFeedback(true)
    try {
      const response = await fetch('/api/journey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, changed: value === 'Yes' }),
      })
      if (!response.ok) throw new Error('Feedback could not be sent. Please try again.')
      setFeedback(
        (await response.json()).recorded
          ? 'Thanks for your anonymous feedback.'
          : 'You’ve already answered for this city today.',
      )
    } catch {
      setFeedback('Feedback could not be sent. Please try again.')
    } finally {
      setSendingFeedback(false)
    }
  }
  return (
    <section className="journey-panel" aria-label="Journey comparison">
      <button className="text-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Armchair size={17} /> {expanded ? 'Hide journey planner' : 'Plan a journey'}
      </button>
      {watch && (
        <p className="notice" role="status">
          Crowding alert: recent evidence suggests limited seating on the next bus. Route{' '}
          {alternative.bus.route} serves your chosen stop and has better recent seating evidence.
        </p>
      )}
      {expanded && (
        <>
          <label className="journey-destination">
            Where are you getting off?
            <select
              value={selected}
              onChange={(event) => {
                setSelected(event.target.value)
                setFeedback('')
                setCompleted(false)
              }}
            >
              <option value="">Choose a downstream stop</option>
              {selected && !stops.some((stop) => stop.id === selected) && (
                <option value={selected}>Saved stop unavailable</option>
              )}
              {stops.map((stop) => (
                <option key={stop.id} value={stop.id}>
                  {stop.name}
                </option>
              ))}
            </select>
          </label>
          {loading && <p role="status">Checking routes…</p>}
          {!loading && !stops.length && (
            <p className="muted">No downstream stops are confirmed for these departures.</p>
          )}
          <div className="journey-options">
            <label>
              <input
                type="checkbox"
                checked={prefs.lowerDeck}
                onChange={(event) => setPrefs({ ...prefs, lowerDeck: event.target.checked })}
              />{' '}
              Lower-deck reports only
            </label>
            <label>
              <input
                type="checkbox"
                checked={prefs.shortStanding}
                onChange={(event) => setPrefs({ ...prefs, shortStanding: event.target.checked })}
              />{' '}
              I can stand for up to three stops
            </label>
          </div>
          {selected && (
            <div className="journey-actions">
              <button
                className="chip"
                onClick={() => remember(stored.watch && stored.destination === selected)}
              >
                <Heart size={16} />{' '}
                {stored.destination === selected ? 'Update saved journey' : 'Save journey'}
              </button>
              {mode === 'live' && (
                <button
                  className="chip"
                  aria-pressed={stored.watch && stored.destination === selected}
                  onClick={() => remember(!(stored.watch && stored.destination === selected))}
                >
                  <Bell size={16} />{' '}
                  {stored.watch && stored.destination === selected
                    ? 'Turn off crowding alerts'
                    : 'Alert me while open'}
                </button>
              )}
            </div>
          )}
          {selected && !loading && !compare.length && (
            <p className="muted">No current bus is confirmed for this journey.</p>
          )}
          {compare.length > 0 && (
            <div className="journey-comparison">
              {compare.map((option, index) => (
                <article key={option.bus.id}>
                  <strong>
                    {index === 0
                      ? 'Next departure'
                      : alternative
                        ? 'More seating reported'
                        : 'Another departure'}
                  </strong>
                  <p>
                    Route {option.bus.route} · boards in{' '}
                    {minutes(option.bus.eta, now).toLowerCase() === 'due'
                      ? 'under a minute'
                      : minutes(option.bus.eta, now)}
                  </p>
                  <p>
                    <Clock3 size={15} />{' '}
                    {option.arrival ? 'Arrive around ' + clock(option.arrival) : 'Arrival time unavailable'} ·{' '}
                    {option.stops} {option.stops === 1 ? 'stop' : 'stops'}
                  </p>
                  <p>
                    <Armchair size={15} /> {prefs.lowerDeck ? 'Lower deck: ' : ''}
                    {evidence(option.occupancy, now)}
                  </p>
                  {prefs.shortStanding && option.stops <= 3 && <small>Within your standing tolerance.</small>}
                </article>
              ))}
            </div>
          )}
          {selected && compare.length > 0 && (
            <>
              {improvement && pattern && (
                <p className="notice">
                  Seating has usually improved by {improvement.name} for this route and direction, based on{' '}
                  {pattern.samples} recent verified trips. This is a historical pattern.
                </p>
              )}
              <small className="muted">
                {mode === 'demo'
                  ? 'Sample journey times and evidence.'
                  : improvement
                    ? 'Seating can change en route.'
                    : 'Downstream seating is unknown without usable observations.'}
              </small>
            </>
          )}
          {selected && !completed && (
            <button className="text-button" onClick={() => setCompleted(true)}>
              I’ve finished this journey
            </button>
          )}
          {selected && completed && (
            <div className="journey-feedback">
              <p>Did SeatScout change which bus you took?</p>
              {feedback && <small role="status">{feedback}</small>}
              {(!feedback || feedback.startsWith('Feedback could not')) &&
                ['Yes', 'No'].map((answer) => (
                  <button
                    className="chip"
                    key={answer}
                    disabled={sendingFeedback}
                    onClick={() => void recordFeedback(answer)}
                  >
                    {answer}
                  </button>
                ))}
              {mode === 'live' && <small className="muted">Your answer is sent anonymously.</small>}
            </div>
          )}
        </>
      )}
    </section>
  )
}
