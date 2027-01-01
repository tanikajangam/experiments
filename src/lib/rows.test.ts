import { describe, expect, it } from 'vitest'
import { classify } from './backend.ts'
import { BLANK_ANSWERS } from './decision.ts'
import { decisionToRow, experimentFromRow, experimentToRow, logToRow, reminderFromProfile, type LoadedExperiment } from './rows.ts'

const loaded: LoadedExperiment = {
  id: 'e1',
  title: 'Gym session',
  where_note: null,
  why_note: 'Feel stronger',
  schedule_days: [1, 3, 4],
  tracking: 'check',
  start_date: '2026-10-03',
  logs: [
    { day: '2026-11-09', done: true, note: null },
    { day: '2026-11-05', done: false, note: 'Sick' },
  ],
  decisions: null,
}

describe('rows: experiments and logs', () => {
  it('reads an experiment with its logs keyed by day', () => {
    const ex = experimentFromRow(loaded)
    expect(ex).toMatchObject({ id: 'e1', title: 'Gym session', scheduleDays: [1, 3, 4], startDate: '2026-10-03', where: '', why: 'Feel stronger' })
    expect(ex.logs).toEqual({ '2026-11-09': { done: true, note: '' }, '2026-11-05': { done: false, note: 'Sick' } })
    expect(ex.decision).toBeNull()
  })

  it('writes an experiment with its owner and blank notes as null', () => {
    const row = experimentToRow(experimentFromRow(loaded), 'u1')
    expect(row).toEqual({
      id: 'e1',
      user_id: 'u1',
      title: 'Gym session',
      where_note: null,
      why_note: 'Feel stronger',
      schedule_days: [1, 3, 4],
      past_schedules: [],
      tracking: 'check',
      photo_target: null,
      measure: null,
      start_date: '2026-10-03',
    })
  })

  it('a log is a plain date, never a timestamp', () => {
    expect(logToRow('e1', '2026-11-10', true, '  ')).toEqual({ experiment_id: 'e1', day: '2026-11-10', done: true, note: null, value: null })
  })

  it('a log carries the day it was made only when told to', () => {
    expect(logToRow('e1', '2026-11-10', true, '', null, undefined, '2026-11-11')).toEqual({ experiment_id: 'e1', day: '2026-11-10', done: true, note: null, value: null, logged_on: '2026-11-11' })
    expect(logToRow('e1', '2026-11-10', true, '')).not.toHaveProperty('logged_on')
  })

  describe('logged next day', () => {
    const DAY = '2026-11-09'
    const loaded = (log: { logged_at?: string | null; logged_on?: string | null }): LoadedExperiment => ({
      id: 'e1', title: 'Read', where_note: null, why_note: null, schedule_days: [1], tracking: 'check', start_date: '2026-11-02',
      logs: [{ day: DAY, done: true, note: null, ...log }], decisions: null,
    })
    const read = (log: Parameters<typeof loaded>[0], timeZone = 'America/New_York') => experimentFromRow(loaded(log), timeZone).logs[DAY]

    it('a log made on its own day but sent the next morning is on time', () => {
      // Made at 11:30 pm with no signal; the row reached the server at 7 am New York the next day.
      expect(read({ logged_on: DAY, logged_at: '2026-11-10T12:00:00+00:00' })).toEqual({ done: true, note: '' })
    })

    it('a log made on its own day stays on time when the app is opened in another timezone', () => {
      // 10 pm in New York is already the next day in London.
      expect(read({ logged_on: DAY, logged_at: '2026-11-10T03:00:00+00:00' }, 'Europe/London')).toEqual({ done: true, note: '' })
    })

    it('a grace log, made the next day, is still marked', () => {
      expect(read({ logged_on: '2026-11-10', logged_at: '2026-11-10T12:00:00+00:00' })).toEqual({ done: true, note: '', late: true })
      // Whatever the server's clock says.
      expect(read({ logged_on: '2026-11-10', logged_at: '2026-11-09T12:00:00+00:00' })).toEqual({ done: true, note: '', late: true })
    })

    it('rows without the day they were made read exactly as before, from when the server got them', () => {
      for (const logged_on of [undefined, null]) {
        expect(read({ logged_on, logged_at: '2026-11-10T12:00:00+00:00' })).toEqual({ done: true, note: '', late: true })
        expect(read({ logged_on, logged_at: '2026-11-10T03:00:00+00:00' })).toEqual({ done: true, note: '' })
        expect(read({ logged_on, logged_at: null })).toEqual({ done: true, note: '' })
      }
    })
  })

  it('a Metric habit, its numbers and its earlier schedules survive the round trip', () => {
    const row: LoadedExperiment = {
      ...loaded,
      tracking: 'metric',
      measure: 'Pages',
      past_schedules: [{ until: '2026-11-01', days: [0, 6] }],
      logs: [{ day: '2026-11-09', done: true, note: null, value: 0 }, { day: '2026-11-05', done: true, note: null, value: null }],
    }
    const ex = experimentFromRow(row)
    expect(ex).toMatchObject({ measure: 'Pages', pastSchedules: [{ until: '2026-11-01', days: [0, 6] }] })
    expect(ex.logs).toEqual({ '2026-11-09': { done: true, note: '', value: 0 }, '2026-11-05': { done: true, note: '' } })
    expect(experimentToRow(ex, 'u1')).toMatchObject({ tracking: 'metric', measure: 'Pages', past_schedules: row.past_schedules })
  })
})

describe('rows: decisions', () => {
  const answers = { effort: 'Early on', survive: 'Yes', cost: ['Time'], costNote: '', change: 'More energy' }

  it('sends the user’s own day as decided_on, not the server’s', () => {
    expect(decisionToRow('e1', 'keep', answers, '2026-11-10')).toEqual({
      experiment_id: 'e1',
      outcome: 'keep',
      effort: 'Early on',
      survive: 'Yes',
      cost: ['Time'],
      cost_note: null,
      change: 'More energy',
      decided_on: '2026-11-10',
    })
  })

  it('reads a decision back with its summary, whether embedded as an object or an array', () => {
    const row = decisionToRow('e1', 'drop', answers, '2026-11-10')
    for (const decisions of [row, [row]]) {
      const ex = experimentFromRow({ ...loaded, decisions })
      expect(ex.decision).toMatchObject({ outcome: 'drop', date: '2026-11-10', answers })
      expect(ex.decision?.summary).toBe('Stopped feeling like effort: early on · Survives without tracking: yes · Cost: time · Changed: More energy')
    }
  })

  it('a decision with no answers reads back as blank answers', () => {
    const ex = experimentFromRow({ ...loaded, decisions: decisionToRow('e1', 'keep', BLANK_ANSWERS, '2026-11-10') })
    expect(ex.decision?.answers).toEqual(BLANK_ANSWERS)
    expect(ex.decision?.summary).toBe('')
  })
})

describe('rows: reminder', () => {
  it('reads Postgres time as HH:MM, and defaults to 8 pm with no profile', () => {
    expect(reminderFromProfile({ reminder_on: false, reminder_time: '08:00:00' })).toEqual({ on: false, time: '08:00' })
    expect(reminderFromProfile(null)).toEqual({ on: true, time: '20:00' })
  })
})

describe('sync: which failed writes are retried', () => {
  it('retries network failures, expired tokens and server errors; drops other rejections', () => {
    expect(classify(201, false)).toBe('ok')
    for (const s of [0, 401, 408, 429, 500, 503]) expect(classify(s, true)).toBe('retry')
    for (const s of [400, 403, 404, 409]) expect(classify(s, true)).toBe('drop')
  })
})
