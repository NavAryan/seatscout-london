import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
const db = new PGlite()
const actor = 'a'.repeat(64)
const traffic = 'b'.repeat(64)
const write = (arrival: string, stop = '490013766H', level = 2) =>
  db.query<{ result: string }>(
    'select public.submit_occupancy($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as result',
    [actor, traffic, '139', stop, arrival, 'LTZ1037', 'inbound', level, 1, 2, true],
  )
describe('PostgreSQL reporting integration', () => {
  beforeAll(async () => {
    await db.exec(
      'create schema auth; create role anon; create role authenticated; create role service_role; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$;',
    )
    await db.exec(
      await readFile(new URL('../supabase/migrations/202612020001_core.sql', import.meta.url), 'utf8'),
    )
    await db.exec(
      await readFile(
        new URL('../supabase/migrations/202612050001_journey_evidence.sql', import.meta.url),
        'utf8',
      ),
    )
  }, 20_000)
  afterAll(() => db.close())
  it('validates, deduplicates, and matches a recent anonymous report across stops', async () => {
    expect((await write('arrival-1')).rows[0].result).toBe('ok')
    expect((await write('arrival-2', '490013767C')).rows[0].result).toBe('duplicate')
    const targets = JSON.stringify([
      { id: 'arrival-2', route: '139', vehicle: 'LTZ1037', direction: 'inbound' },
      { id: 'arrival-3', route: '139', vehicle: 'LTZ1037', direction: 'outbound' },
    ])
    const query = 'select public.recent_occupancy($1,$2::jsonb) as result'
    expect((await db.query(query, ['490013767C', targets])).rows[0]).toMatchObject({
      result: { 'arrival-2': [{ level: 2, source: 'passenger', onboard: true }] },
    })
    await db.exec("update public.occupancy_reports set created_at=now()-interval '16 minutes'")
    expect((await db.query(query, ['490013767C', targets])).rows[0]).toEqual({ result: {} })
    await expect(write('invalid', '490013766H', 9)).rejects.toThrow()
    expect(
      (await db.query("select public.seatscout_analytics(current_date-1,current_date+1,'139') as result"))
        .rows[0],
    ).toMatchObject({ result: { total: 1, missingVehicle: 0, conflicts: 0 } })
    await db.exec(
      "update public.occupancy_reports set created_at=now()-interval '31 days'; select public.seatscout_retention()",
    )
    expect(
      (await db.query("select public.seatscout_analytics(current_date-32,current_date,'') as result"))
        .rows[0],
    ).toMatchObject({ result: { total: 0 } })
  })
  it('requires paired verified trips across three days and aggregates daily pilot replies', async () => {
    await db.exec(
      "insert into public.bus_stops(id) values ('board'), ('change') on conflict do nothing; insert into public.bus_routes(id) values ('pilot') on conflict do nothing",
    )
    const query =
      "select public.journey_seating_pattern('pilot','outbound','board',array['change']) as result"
    expect((await db.query(query)).rows[0]).toEqual({ result: [] })
    await db.exec(`insert into public.occupancy_observations(route, trip_key, stop, direction, occupancy, source, observed_at)
      select 'pilot', 'trip-' || i, s.stop, 'outbound', s.level, 'verified',
        now() - (i % 3 + 1) * interval '1 day' + s.offset_min * interval '1 minute'
      from generate_series(1,5) i cross join (values ('board',3,0),('change',1,5)) s(stop,level,offset_min)`)
    expect((await db.query(query)).rows[0]).toEqual({ result: [{ stop: 'change', samples: 5 }] })
    const feedback = 'select public.submit_journey_feedback($1,$2,$3) as result'
    expect((await db.query(feedback, [actor, 'london', true])).rows[0]).toEqual({ result: true })
    expect((await db.query(feedback, [actor, 'london', false])).rows[0]).toEqual({ result: false })
    expect(
      (await db.query('select public.journey_feedback_summary(current_date-1,current_date+1) as result'))
        .rows[0],
    ).toEqual({ result: [{ city: 'london', changed: 1, responses: 1 }] })
  })
  it('denies public reads and reporting RPC execution', async () => {
    await db.exec('set role anon')
    try {
      await expect(db.query('select * from public.occupancy_reports')).rejects.toThrow(/permission denied/)
      await expect(write('blocked')).rejects.toThrow(/permission denied/)
    } finally {
      await db.exec('reset role')
    }
  })
})
