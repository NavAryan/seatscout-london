import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { cityIds } from '../../../lib/cities'
import { databaseConfigured, rpc } from '../../../lib/db'
import { allow, clientKey } from '../../../lib/http'
import { token } from '../../../lib/tfl'

const pattern = z.object({
  route: token,
  direction: z.enum(['inbound', 'outbound']),
  board: token,
  stops: z.array(token).min(1).max(6),
})
const responseShape = z.array(z.object({ stop: token, samples: z.number().int().min(5) }))
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams
  const input = pattern.safeParse({
    route: params.get('route'),
    direction: params.get('direction'),
    board: params.get('board'),
    stops: params.getAll('stop'),
  })
  if (!input.success) return Response.json({ error: 'Invalid journey.' }, { status: 400 })
  if (!allow('journey:' + clientKey(req), 30))
    return Response.json({ error: 'Try again shortly.' }, { status: 429 })
  if (!databaseConfigured() || process.env.APP_MODE === 'demo') return Response.json({ patterns: [] })
  try {
    const { route, direction, board, stops } = input.data
    const rows = responseShape.parse(
      await rpc('journey_seating_pattern', {
        route_key: route,
        direction_key: direction,
        board_stop: board,
        downstream_stops: stops,
      }),
    )
    return Response.json({ patterns: rows }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return Response.json({ error: 'Historical evidence is unavailable.' }, { status: 503 })
  }
}

const feedback = z.object({ city: z.enum(cityIds), changed: z.boolean() })
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host
  if (origin !== 'https://' + host && origin !== 'http://' + host)
    return Response.json({ error: 'Invalid request origin.' }, { status: 403 })
  if (!allow('journey-feedback:' + clientKey(req), 6))
    return Response.json({ error: 'Try again shortly.' }, { status: 429 })
  // A bounded body prevents oversized submissions on hosts without an ingress size limit.
  let input: z.infer<typeof feedback>
  try {
    const reader = req.body?.getReader()
    if (!reader) throw new Error('Missing body')
    const chunks: Uint8Array[] = []
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 512) {
        await reader.cancel()
        return Response.json({ error: 'Request too large.' }, { status: 413 })
      }
      chunks.push(value)
    }
    input = feedback.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } catch {
    return Response.json({ error: 'Invalid feedback.' }, { status: 400 })
  }
  const secret = process.env.SESSION_SECRET
  if (!secret || !databaseConfigured() || process.env.APP_MODE === 'demo')
    return Response.json({ error: 'Feedback is unavailable.' }, { status: 503 })
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  const agent = req.headers.get('user-agent')?.slice(0, 256) ?? ''
  const actor = createHmac('sha256', secret)
    .update(JSON.stringify(['journey-feedback', date, clientKey(req), agent]))
    .digest('hex')
  try {
    const inserted = z.boolean().parse(
      await rpc('submit_journey_feedback', {
        actor_key: actor,
        city_key: input.city,
        changed: input.changed,
      }),
    )
    return Response.json({ recorded: inserted }, { status: inserted ? 201 : 200 })
  } catch {
    return Response.json({ error: 'Could not save feedback.' }, { status: 503 })
  }
}
