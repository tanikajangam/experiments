// @vitest-environment node
// Runs supabase/migrations/*.sql on an in-process Postgres (PGlite), with stand-ins for what Supabase
// provides, and checks migrations 0005 and 0006. No real database.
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
const LOGGED_ON = '0006_logged_on.sql'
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

  it('refuses a ramp that can’t rise, one on a check-in, and an unknown time of day', async () => {
    const bad = (over: object) => send('experiments', { ...experimentToRow(ombre, USER, true), id: crypto.randomUUID(), ...over })
    await expect(bad({ ramp: { ...ombre.ramp, step: 0 } })).rejects.toThrow('ramp_valid')
    await expect(bad({ ramp: { start: 1 } })).rejects.toThrow('ramp_valid')
    await expect(bad({ tracking: 'check' })).rejects.toThrow('ramp_valid')
    await expect(bad({ time_of_day: 'noon' })).rejects.toThrow('time_of_day_known')
  })
})

describe('migration 0006', () => {
  const late = { ...logToRow(OLD, '2026-12-02', true, '', 1, undefined, '2026-12-03') }

  it('before it: a log sent with the day it was made is refused, so the app must leave it out', async () => {
    await expect(db.query('select logged_on from logs')).rejects.toMatchObject({ code: '42703' })
    await expect(send('logs', late)).rejects.toThrow()
  })

  it('leaves existing logs as they were, with no day of their own, and can run twice', async () => {
    const columns = 'select experiment_id, day::text, done, note, value, target, logged_at from logs order by experiment_id, day'
    const before = (await db.query(columns)).rows
    await db.exec(sql(LOGGED_ON))
    await db.exec(sql(LOGGED_ON))
    expect((await db.query(columns)).rows).toEqual(before)
    expect((await db.query('select distinct logged_on from logs')).rows).toEqual([{ logged_on: null }])
  })

  it('takes logs with and without the day they were made', async () => {
    await send('logs', late)
    await send('logs', logToRow(OLD, '2026-12-04', true, ''))
    expect((await db.query(`select day::text, logged_on::text from logs where experiment_id = '${OLD}' and day > '2026-12-01' order by day`)).rows).toEqual([
      { day: '2026-12-02', logged_on: '2026-12-03' },
      { day: '2026-12-04', logged_on: null },
    ])
  })
})

describe('loading before and after migrations 0005 and 0006', () => {
  const answer = (error: { code?: string } | null) => ({ data: error ? null : [], error })

  it('asks for the newest columns, and steps back one migration at a time when the database has none', async () => {
    const asked: string[] = []
    const load = (codeFor: { ramp?: string; logged_on?: string }) =>
      loadExperiments(async (columns) => {
        asked.push(columns)
        const code = columns.includes('logged_on') ? (codeFor.logged_on ?? codeFor.ramp) : columns.includes('ramp') ? codeFor.ramp : undefined
        return answer(code ? { code } : null)
      })
    expect(await load({})).toEqual({ experiments: [], newColumns: true, loggedOn: true })
    expect(asked).toHaveLength(1)
    expect(await load({ logged_on: '42703' })).toEqual({ experiments: [], newColumns: true, loggedOn: false })
    expect(asked).toHaveLength(3)
    expect(asked[2]).toMatch(/ramp/)
    expect(asked[2]).not.toMatch(/logged_on/)
    expect(await load({ ramp: '42703' })).toEqual({ experiments: [], newColumns: false, loggedOn: false })
    expect(asked).toHaveLength(6)
    expect(asked[5]).not.toMatch(/ramp|time_of_day|value, target|logged_on/)
    // Any other failure is a failed load, never an empty list.
    expect(await load({ logged_on: 'PGRST301' })).toBeNull()
    expect(await load({ logged_on: '42703', ramp: 'PGRST301' })).toBeNull()
  })
})
