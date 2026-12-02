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
