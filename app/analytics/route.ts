import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { databaseConfigured, rpc } from '../../lib/db'
import { allow, clientKey } from '../../lib/http'
import { telemetry } from '../../lib/telemetry'

const escape = (value: unknown) =>
  String(value ?? '—').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  )
const day = z.iso.date()
const digest = (value: string) => createHash('sha256').update(value).digest()
const dataset = z.object({
  total: z.number(),
  newest: z.string().nullable(),
  conflicts: z.number(),
  missingVehicle: z.number(),
  daily: z.array(z.object({ day: z.string(), reports: z.number(), crowded: z.number() })),
  routes: z.array(z.object({ route: z.string(), reports: z.number(), crowded: z.number() })),
  hourly: z.array(z.object({ hour: z.number(), reports: z.number() })),
})
const html = (body: string, status = 200, headers: HeadersInit = {}) =>
  new Response(
    `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SeatScout analytics</title><style>body{font:16px system-ui;margin:28px auto;max-width:980px;padding:0 16px;color:#172436;background:#f3f5f8}h1{font-size:clamp(29px,6vw,46px)}form{display:flex;gap:12px;flex-wrap:wrap}input,button{font:inherit;min-height:44px;display:block}section{background:white;border:1px solid #dce3ec;border-radius:12px;padding:16px;margin:16px 0}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #dce3ec;padding:8px}</style><main><a href="/">SeatScout London</a><h1>Occupancy analytics</h1>${body}</main></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        ...headers,
      },
    },
  )
function table(title: string, headings: string[], rows: unknown[][]) {
  return `<section><h2>${title}</h2><table><thead><tr>${headings.map((name) => '<th scope="col">' + name + '</th>').join('')}</tr></thead><tbody>${rows.map((row) => '<tr>' + row.map((value) => '<td>' + escape(value) + '</td>').join('') + '</tr>').join('')}</tbody></table>${rows.length ? '' : '<p>No matching reports.</p>'}</section>`
}
export async function GET(req: Request) {
  const secret = process.env.ANALYTICS_PASSWORD
  if (!secret || secret.length < 20) return html('<p>Analytics is disabled.</p>', 404)
  if (!allow('analytics:' + clientKey(req), 30))
    return html('<p>Try again later.</p>', 429, { 'Retry-After': '60' })
  const authorization = req.headers.get('authorization') ?? ''
  const supplied = authorization.startsWith('Basic ')
    ? Buffer.from(authorization.slice(6), 'base64').toString()
    : ''
  if (!timingSafeEqual(digest(supplied), digest('operator:' + secret)))
    return html('<p>Operator access required.</p>', 401, {
      'WWW-Authenticate': 'Basic realm="SeatScout Analytics", charset="UTF-8"',
    })
  if (!databaseConfigured()) return html('<p>The occupancy database is unavailable.</p>', 503)
  const params = new URL(req.url).searchParams
  const end = params.get('end') ?? new Date().toISOString().slice(0, 10)
  const start = params.get('start') ?? new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)
  const route = params.get('route') ?? ''
  if (
    !day.safeParse(start).success ||
    !day.safeParse(end).success ||
    start > end ||
    Date.parse(end) - Date.parse(start) > 90 * 86400000 ||
    !/^[a-z0-9-]{0,16}$/i.test(route)
  )
    return html('<p>Use a valid date range of up to 91 days and a valid route.</p>', 400)
  try {
    const data = dataset.parse(
      await rpc('seatscout_analytics', { start_date: start, end_date: end, route_filter: route }),
    )
    const feedback = await rpc('journey_feedback_summary', { start_day: start, end_day: end })
      .then((value) =>
        z.array(z.object({ city: z.string(), responses: z.number(), changed: z.number() })).parse(value),
      )
      .catch(() => [])
    const stats = telemetry(Date.parse(start), Date.parse(end) + 86_400_000, route)
    const summary = `<form><label>From<input name="start" type="date" value="${start}"></label><label>Through<input name="end" type="date" value="${end}"></label><label>Route<input name="route" maxlength="16" value="${escape(route)}"></label><label>Filter<button>Apply</button></label></form>
    <section><h2>Report quality</h2><p>Passenger reports: ${data.total} · Missing vehicle ID: ${data.missingVehicle} · Conflicting ten-minute arrival groups: ${data.conflicts}</p><p>Most recent report: ${data.newest ? escape(new Date(data.newest).toISOString()) : 'No matching reports'}</p><p>Prediction performance is unavailable until verified observations can be matched to predictions.</p></section><section><h2>Recent API and coverage samples</h2><p>Transport responses with current data: ${stats.attempts ? stats.success + ' of ' + stats.attempts : 'No samples'}. Arrival checks with seating evidence: ${stats.samples ? stats.covered + ' of ' + stats.samples : 'No samples'}.</p><p>Best-effort samples from this server instance, filtered by UTC date. Stop queries have no route assignment and appear only in the unfiltered count.</p></section>`
    return html(
      summary +
        table(
          'Journey pilot · all routes',
          ['City', 'Responses', 'Changed bus'],
          feedback.map((row) => [row.city, row.responses, row.changed]),
        ) +
        table(
          'Crowding by route',
          ['Route', 'Reports', 'Standing or crowded'],
          data.routes.map((row) => [row.route, row.reports, row.crowded]),
        ) +
        table(
          'Occupancy by date',
          ['London date', 'Reports', 'Standing or crowded'],
          data.daily.map((row) => [row.day, row.reports, row.crowded]),
        ) +
        table(
          'Reports by local hour',
          ['Hour', 'Reports'],
          data.hourly.map((row) => [String(row.hour).padStart(2, '0') + ':00', row.reports]),
        ),
    )
  } catch {
    return html('<p>Analytics could not load.</p>', 503)
  }
}
