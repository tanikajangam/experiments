// @vitest-environment node
// Runs supabase/migrations/*.sql on an in-process Postgres (PGlite), with stand-ins for what Supabase
// provides, and checks migration 0005. No real database.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadExperiments } from './lib/backend.ts'
import { experimentToRow, logToRow } from './lib/rows.ts'
import type { StoredExperiment } from './store.ts'

const DIR = join(process.cwd(), 'supabase/migrations')
const sql = (name: string) => readFileSync(join(DIR, name), 'utf8')
const NEW = '0005_ombre_and_time_of_day.sql'
const USER = '00000000-0000-4000-8000-00000000000a'
const OLD = '10000000-0000-4000-8000-000000000001'

const SUPABASE = `
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select '${USER}'::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
insert into auth.users values ('${USER}');`

const ombre: StoredExperiment = {
  id: '10000000-0000-4000-8000-000000000002', title: 'Cold outreach', scheduleDays: [1, 2], startDate: '2026-12-26', tracking: 'metric', measure: '# sent',
  ramp: { start: 1, step: 0.5, every: 3, max: null, from: '2026-12-26' }, timeOfDay: 'afternoon', logs: {},
}

let db: PGlite
/** Insert a row the way the API does: from the JSON the app sends. */
const send = (table: string, row: object) =>
  db.query(`insert into ${table} (${Object.keys(row).join(', ')}) select ${Object.keys(row).join(', ')} from jsonb_populate_record(null::${table}, $1::jsonb)`, [JSON.stringify(row)])
const plainColumns = 'select id, title, tracking, measure, start_date::text from experiments order by title'

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SUPABASE)
  for (const f of readdirSync(DIR).sort()) if (f.endsWith('.sql') && f < NEW) await db.exec(sql(f))
  await send('experiments', experimentToRow({ ...ombre, id: OLD, title: 'Old', ramp: null, timeOfDay: null }, USER))
  await send('logs', logToRow(OLD, '2026-12-01', true, '', 2.5))
})

describe('migration 0005', () => {
  it('before it: the old columns are missing with the code the app falls back on', async () => {
    await expect(db.query('select time_of_day from experiments')).rejects.toMatchObject({ code: '42703' })
  })

  it('leaves existing rows as they were, and can run twice', async () => {
    const before = (await db.query(plainColumns)).rows
    await db.exec(sql(NEW))
    await db.exec(sql(NEW))
    expect((await db.query(plainColumns)).rows).toEqual(before)
    expect((await db.query('select time_of_day, ramp from experiments')).rows).toEqual([{ time_of_day: null, ramp: null }])
    expect((await db.query('select value, target from logs')).rows).toEqual([{ value: '2.5', target: null }])
  })

  it('takes the rows the app sends, with and without the new columns', async () => {
    await send('experiments', experimentToRow(ombre, USER, true))
    await send('logs', logToRow(ombre.id, '2026-12-28', true, '', 1.5, 1.5))
    await send('experiments', experimentToRow({ ...ombre, id: '10000000-0000-4000-8000-000000000003', title: 'From an old app' }, USER))
    expect((await db.query(`select ramp, time_of_day from experiments where id = '${ombre.id}'`)).rows).toEqual([{ ramp: ombre.ramp, time_of_day: 'afternoon' }])
    expect((await db.query(`select target from logs where experiment_id = '${ombre.id}'`)).rows).toEqual([{ target: '1.5' }])
  })

  it('takes a ramp that goes down, with no change to the database', async () => {
    const down = { start: 4, step: 1, every: 5, max: 1, down: true, from: '2026-12-28' }
    await send('experiments', experimentToRow({ ...ombre, id: 'dddddddd-0000-4000-8000-00000000000d', title: 'Less coffee', ramp: down }, USER, true))
    expect((await db.query(`select ramp from experiments where title = 'Less coffee'`)).rows).toEqual([{ ramp: down }])
  })

  it('takes an Ombre turned back into a check-in, with its measure and numbers kept', async () => {
    const id = 'eeeeeeee-0000-4000-8000-00000000000e'
    await send('experiments', experimentToRow({ ...ombre, id, title: 'Back to check-in' }, USER, true))
    await send('logs', logToRow(id, '2026-12-28', true, '', 1.5, 1.5))
    await db.query(`update experiments set tracking = 'check', ramp = null where id = '${id}'`)
    const row = experimentToRow({ ...ombre, id, tracking: 'check', ramp: null }, USER, true)
    expect(row).toMatchObject({ tracking: 'check', ramp: null, measure: ombre.measure })
    expect((await db.query(`select tracking, ramp, measure from experiments where id = '${id}'`)).rows).toEqual([{ tracking: 'check', ramp: null, measure: ombre.measure }])
    expect((await db.query(`select value, target from logs where experiment_id = '${id}'`)).rows).toEqual([{ value: '1.5', target: '1.5' }])
  })

  it('refuses a ramp that can’t rise, one on a check-in, and an unknown time of day', async () => {
    const bad = (over: object) => send('experiments', { ...experimentToRow(ombre, USER, true), id: crypto.randomUUID(), ...over })
    await expect(bad({ ramp: { ...ombre.ramp, step: 0 } })).rejects.toThrow('ramp_valid')
    await expect(bad({ ramp: { start: 1 } })).rejects.toThrow('ramp_valid')
    await expect(bad({ tracking: 'check' })).rejects.toThrow('ramp_valid')
    await expect(bad({ time_of_day: 'noon' })).rejects.toThrow('time_of_day_known')
  })
})

describe('loading before and after migration 0005', () => {
  const answer = (error: { code?: string } | null) => ({ data: error ? null : [], error })

  it('asks for the new columns, and asks the old way when the database has none', async () => {
    const asked: string[] = []
    const load = (codeForNew: string | null) =>
      loadExperiments(async (columns) => {
        asked.push(columns)
        return answer(columns.includes('ramp') && codeForNew ? { code: codeForNew } : null)
      })
    expect(await load(null)).toEqual({ experiments: [], newColumns: true })
    expect(await load('42703')).toEqual({ experiments: [], newColumns: false })
    expect(asked).toHaveLength(3)
    expect(asked[2]).not.toMatch(/ramp|time_of_day|value, target/)
    // Any other failure is a failed load, never an empty list.
    expect(await load('PGRST301')).toBeNull()
  })
})
