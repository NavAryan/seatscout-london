import { allow, clientKey } from '../../../lib/http'
import { capture } from '../../../lib/telemetry'
import { z } from 'zod'
import { cityIds, isMidlandsStop } from '../../../lib/cities'
import { midlandsStops } from '../../../lib/midlands-stops'
import { midlandsFeedConfigured } from '../../../lib/midlands-config'
import { request, transport } from '../../../lib/tfl'

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams
  const input = request.safeParse(Object.fromEntries(params))
  const city = z.enum(cityIds).safeParse(params.get('city') ?? 'london')
  if (!input.success || !city.success)
    return Response.json({ error: 'Invalid transport request.' }, { status: 400 })
  if (process.env.APP_MODE === 'demo')
    return Response.json({ error: 'Live transport is disabled for this deployment.' }, { status: 503 })
  if (!allow('tfl:' + clientKey(req), 80))
    return Response.json({ error: 'Too many requests.' }, { status: 429, headers: { 'Retry-After': '60' } })
  if (city.data !== 'london' && (input.data.action === 'search' || input.data.action === 'nearby')) {
    const data = midlandsStops(
      city.data,
      input.data.action === 'search' ? { query: input.data.q } : input.data,
    )
    return Response.json({ data, updatedAt: Date.now(), stale: false })
  }
  const westMidlands =
    city.data !== 'london' || (input.data.action === 'arrivals' && isMidlandsStop(input.data.stop))
  if (westMidlands && !midlandsFeedConfigured())
    return Response.json(
      { error: 'Live arrivals are not connected in SeatScout. Check departures with TfWM.' },
      { status: 503 },
    )
  const route = 'line' in input.data ? input.data.line : undefined
  try {
    const data = await transport(input.data, westMidlands)
    capture([{ route, ok: !data.stale }])
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    capture([{ route, ok: false }])
    return Response.json(
      {
        error: westMidlands
          ? 'TfWM arrivals are temporarily unavailable.'
          : 'TfL is temporarily unavailable. Try again or switch to the demo.',
      },
      { status: 503, headers: { 'Retry-After': '20' } },
    )
  }
}
