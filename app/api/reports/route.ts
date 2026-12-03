import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { databaseConfigured, rpc } from '../../../lib/db'
import { allow, clientKey } from '../../../lib/http'
import { capture } from '../../../lib/telemetry'
import { level, observation, predict } from '../../../lib/model'
import { token, transport } from '../../../lib/tfl'
import { isMidlandsStop } from '../../../lib/cities'
import type { Bus } from '../../../lib/model'

const write = z.object({
  stop: token,
  bus: z.string().min(1).max(180),
  level,
  upper: level.optional(),
  lower: level.optional(),
  onboard: z.boolean().optional(),
})
const records = z.record(z.string(), z.array(observation))
const reportVehicle = (stop: string, vehicle?: string) =>
  vehicle && isMidlandsStop(stop) ? 'tfwm:' + vehicle : vehicle
const canReport = () => Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32)
export async function GET(req: Request) {
  if (!databaseConfigured() || process.env.APP_MODE === 'demo')
    return Response.json({ connected: false, reports: {} })
  const stop = token.safeParse(new URL(req.url).searchParams.get('stop'))
  if (!stop.success)
    return Response.json({ connected: false, reports: {}, error: 'Invalid stop.' }, { status: 400 })
  if (!allow('read:' + clientKey(req), 90))
    return Response.json({ connected: false, reports: {} }, { status: 429 })
  try {
    const result = await transport({ action: 'arrivals', stop: stop.data })
    const targets = (result.data as Bus[])
      .slice(0, 60)
      .filter((bus) => bus.stopId === stop.data)
      .map(({ id, route, vehicle, direction, stopId }) => ({
        id,
        route,
        vehicle: reportVehicle(stopId, vehicle),
        direction,
      }))
    const reports = records.parse(await rpc('recent_occupancy', { target_stop: stop.data, targets }))
    if (!result.stale)
      capture(
        targets.map((bus) => ({
          route: bus.route,
          covered: predict(reports[bus.id] ?? [], 'live').level !== null,
        })),
      )
    return Response.json(
      { connected: true, reporting: canReport(), reports },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch {
    return Response.json({ connected: false, reports: {} }, { status: 503 })
  }
}
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host
  if (origin && origin !== 'https://' + host && origin !== 'http://' + host)
    return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  if (!allow('write:' + clientKey(req), 25))
    return Response.json({ error: 'Too many reports. Try again shortly.' }, { status: 429 })
  let body: unknown
  try {
    const reader = req.body?.getReader()
    const decoder = new TextDecoder()
    let raw = '',
      bytes = 0
    if (reader)
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 2048) {
          await reader.cancel()
          return Response.json({ error: 'Request too large.' }, { status: 413 })
        }
        raw += decoder.decode(value, { stream: true })
      }
    body = JSON.parse(raw + decoder.decode())
  } catch {
    return Response.json({ error: 'Invalid JSON.' }, { status: 400 })
  }
  const input = write.safeParse(body)
  if (!input.success) return Response.json({ error: 'Invalid occupancy report.' }, { status: 400 })
  const secret = process.env.SESSION_SECRET
  if (!databaseConfigured() || !secret || !canReport() || process.env.APP_MODE === 'demo')
    return Response.json({ error: 'Live reporting is unavailable.' }, { status: 503 })
  try {
    const result = await transport({ action: 'arrivals', stop: input.data.stop })
    const bus = (result.data as Bus[]).find(
      (candidate) =>
        candidate.id === input.data.bus &&
        candidate.stopId === input.data.stop &&
        candidate.eta >= Date.now() - 30_000,
    )
    if (!bus || result.stale)
      return Response.json(
        { error: 'This bus is no longer confirmed at this stop. Refresh the arrivals.' },
        { status: 409 },
      )
    const cookie = req.headers
      .get('cookie')
      ?.match(/(?:^|;\s*)sc_session=([a-f0-9-]{36})\.([a-f0-9]{64})(?:;|$)/)
    const sign = (value: string) => createHmac('sha256', secret).update(value).digest('hex')
    const session =
      cookie && timingSafeEqual(Buffer.from(sign(cookie[1]), 'hex'), Buffer.from(cookie[2], 'hex'))
        ? cookie[1]
        : randomUUID()
    const status = await rpc('submit_occupancy', {
      actor: sign(session),
      traffic_key: sign(clientKey(req)),
      route_key: bus.route,
      stop_key: bus.stopId,
      arrival_key: bus.id,
      vehicle_key: reportVehicle(bus.stopId, bus.vehicle) ?? null,
      direction_key: bus.direction ?? null,
      seat_level: input.data.level,
      upper_level: input.data.upper ?? null,
      lower_level: input.data.lower ?? null,
      is_onboard: input.data.onboard ?? null,
    })
    const response =
      status === 'ok'
        ? NextResponse.json({ ok: true }, { status: 201 })
        : NextResponse.json(
            {
              error:
                status === 'duplicate'
                  ? 'You already reported this bus recently.'
                  : 'Too many reports. Try again later.',
            },
            { status: status === 'duplicate' ? 409 : 429 },
          )
    response.cookies.set('sc_session', session + '.' + sign(session), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 86400,
      path: '/',
    })
    return response
  } catch {
    return Response.json({ error: 'Could not save this report. Please try again.' }, { status: 503 })
  }
}
