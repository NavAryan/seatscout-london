import { allow, clientKey } from '../../../lib/http'
import { capture } from '../../../lib/telemetry'
import { request, transport } from '../../../lib/tfl'

export async function GET(req: Request) {
  const input = request.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!input.success) return Response.json({ error: 'Invalid transport request.' }, { status: 400 })
  if (process.env.APP_MODE === 'demo')
    return Response.json({ error: 'Live transport is disabled for this deployment.' }, { status: 503 })
  if (!allow('tfl:' + clientKey(req), 80))
    return Response.json({ error: 'Too many requests.' }, { status: 429, headers: { 'Retry-After': '60' } })
  const route = 'line' in input.data ? input.data.line : undefined
  try {
    const data = await transport(input.data)
    capture([{ route, ok: !data.stale }])
    return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    capture([{ route, ok: false }])
    return Response.json(
      { error: 'TfL is temporarily unavailable. Try again or switch to the demo.' },
      { status: 503, headers: { 'Retry-After': '20' } },
    )
  }
}
