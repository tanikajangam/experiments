// Dec 25: Ombre (a rising target), decimals, time of day on Home, every number in the logs, the system field.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { addDays, analyze, earlierLogs, groupByTime, measureStats, parseNumber, partOfDay, rampAt, rampNow, targetOn, validRamp, weeklyStarts, type DayLog, type Ramp } from './lib/consistency.ts'
import { experimentFromRow } from './lib/rows.ts'
import { store, type ExperimentEdit, type StoredExperiment } from './store.ts'
import { fakeBackend, fakeCache, settle } from './test/fakes.ts'

const TODAY = '2026-11-10' // a Tuesday
const START = '2026-11-01'
const ALL = [0, 1, 2, 3, 4, 5, 6]
const RAMP: Ramp = { start: 1, step: 1, every: 2, max: null, from: START }
const ombre = (values: (number | null)[], ramp: Partial<Ramp> = {}, over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'o', title: 'Outreach', scheduleDays: ALL, startDate: START, where: '', why: '', tracking: 'metric', measure: 'Messages', ramp: { ...RAMP, ...ramp },
  logs: Object.fromEntries(values.map((v, i): [string, DayLog] => [addDays(START, i), v === null ? { done: false, note: 'no' } : { done: true, note: '', value: v }])),
  ...over,
})
const targetAfter = (values: (number | null)[], ramp?: Partial<Ramp>) => rampAt(ombre(values, ramp), addDays(START, values.length))!.target
const edit = (over: Partial<ExperimentEdit> = {}): ExperimentEdit => ({ title: 'Outreach', days: ALL, where: '', why: '', measure: 'Messages', startOver: false, ...over })
const first = () => store.getState().experiments[0]

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = () => {}
  window.history.replaceState(null, '', '/')
})
afterEach(() => vi.useRealTimers())

describe('Ombre: how the target moves', () => {
  it('goes up by the step after that many days at target', () => {
    expect([[], [1], [1, 1], [1, 1, 2], [1, 1, 2, 2]].map((v) => targetAfter(v))).toEqual([1, 1, 2, 2, 3])
    expect(targetAfter([1, 1.5, 2, 2.5], { step: 0.5, every: 1 })).toBe(3)
    expect(targetAfter([0.1, 0.3], { start: 0.1, step: 0.2, every: 1 })).toBe(0.5) // not 0.5000000000000001
  })

  it('a miss, a blank or a lower number holds it, and it never goes down', () => {
    expect(targetAfter([1, 1, null, null, null])).toBe(2)
    expect(targetAfter([1, 1, 1, 0])).toBe(2)
    const blank = ombre([1, 1])
    expect(rampAt(blank, TODAY)!.target).toBe(2)
  })

  it('beating the target counts once: no skipping ahead', () => {
    expect(targetAfter([50])).toBe(1)
    expect(rampAt(ombre([50]), addDays(START, 1))).toEqual({ target: 1, left: 1, next: 2 })
  })

  it('stops at the limit, even when a step would pass it', () => {
    expect(rampAt(ombre([1, 4, 5, 5], { step: 3, every: 1, max: 5 }), TODAY)).toEqual({ target: 5, left: 1, next: null })
  })

  it('needs a real step up, whole days, and a limit at or above the start', () => {
    expect(validRamp(RAMP)).toBe(true)
    for (const bad of [{ start: null }, { step: 0 }, { every: 0 }, { every: 1.5 }, { every: null }, { max: 0.5 }]) expect(validRamp({ ...RAMP, ...bad })).toBe(false)
  })
})

describe('Ombre: the past is never rescored', () => {
  it('below target still counts as done; the score is the same as the plain Metric’s', () => {
    const ex = ombre([1, 1, 0, 0, null, 2, 0, 0, 0])
    const plain = { ...ex, ramp: null }
    expect(analyze(ex, TODAY).resolved).toEqual(analyze(plain, TODAY).resolved)
    expect(analyze(ex, TODAY).pct).toBe(86)
  })

  it('a log keeps the target it was made with, through a relog, a new ramp and a start over', () => {
    store.reset({ experiments: [ombre([1, 1, 2, 2])] })
    store.writeLog('o', true, '', TODAY, 2)
    expect(first().logs[TODAY]).toEqual({ done: true, note: '', value: 2, target: 3 })
    store.writeLog('o', true, 'one more', TODAY, 3)
    expect(first().logs[TODAY].target).toBe(3)
    store.editExperiment('o', edit({ ramp: { start: 10, step: 5, every: 1, max: null } }), TODAY)
    expect(targetOn(first(), TODAY)).toBe(3)
    expect(rampNow(first(), TODAY)).toEqual({ target: 10, left: 1, next: 15 }) // from tomorrow: today is logged
    store.editExperiment('o', edit({ startOver: true, ramp: { start: 1, step: 1, every: 2, max: null } }), TODAY)
    expect(first().logs[TODAY].target).toBe(3)
    expect(rampAt(first(), addDays(TODAY, 1))!.target).toBe(1)
  })

  it('a day logged late is held to the target it had, not today’s', () => {
    store.reset({ experiments: [ombre([1, 1, 2, 2, 3, 3, 4, 4])] }) // Nov 1 to 8; Nov 9 is blank
    store.logYesterday('o', '2026-11-09', true, TODAY, '', 5)
    expect(first().logs['2026-11-09']).toEqual({ done: true, note: '', late: true, value: 5, target: 5 })
  })

  it('saving other edits keeps the progress; a miss keeps no target', () => {
    store.reset({ experiments: [ombre([1, 1, 2])] })
    store.editExperiment('o', edit({ title: 'New name', ramp: { start: 2, step: 1, every: 2, max: null } }), TODAY)
    expect(first().ramp).toEqual(RAMP)
    expect(rampNow(first(), TODAY)).toEqual({ target: 2, left: 1, next: 3 })
    store.writeLog('o', false, 'sick', TODAY)
    expect(first().logs[TODAY]).toEqual({ done: false, note: 'sick' })
  })

  it('a check-in or Metric can become an Ombre, and go back to a plain Metric', () => {
    store.reset({ experiments: [ombre([1, 1], {}, { ramp: undefined, tracking: 'check', measure: undefined })] })
    const before = analyze(first(), TODAY).resolved
    store.editExperiment('o', edit({ ramp: { start: 1, step: 1, every: 7, max: 4 } }), TODAY)
    expect(first()).toMatchObject({ tracking: 'metric', ramp: { every: 7, max: 4, from: TODAY } })
    expect(targetOn(first(), '2026-11-05')).toBeNull()
    expect(analyze(first(), TODAY).resolved).toEqual(before)
    store.editExperiment('o', edit({ ramp: null }), TODAY)
    expect(rampNow(first(), TODAY)).toBeNull()
  })
})

describe('decimals', () => {
  it('reads what the iPhone keypad types: a point or a comma, two decimals at most', () => {
    expect(['2.5', '2,5', '2.', '.5', '2.567', '1.2.3', '12a', '', '.', '123456'].map((t) => parseNumber(t).value)).toEqual([2.5, 2.5, 2, 0.5, 2.56, 1.2, 12, null, null, 1234])
    expect(parseNumber('2.').text).toBe('2.')
  })

  it('the average keeps a decimal when the numbers have them', () => {
    expect(measureStats(ombre([60.5, 61]), '2026-11-03')!.average).toBe('60.8')
    expect(measureStats(ombre([60, 61]), '2026-11-03')!.average).toBe('61')
  })

  it('Log asks for the decimal keypad, and + and − keep the decimals', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
    store.reset({ experiments: [ombre([])] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Outreach' }))
    const input = screen.getByLabelText('Messages')
    expect(input).toHaveAttribute('inputmode', 'decimal')
    fireEvent.change(input, { target: { value: '2.' } })
    expect(input).toHaveValue('2.')
    fireEvent.change(input, { target: { value: '2.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'One more' }))
    expect(input).toHaveValue('3.5')
    expect(screen.getByText('Target 1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(screen.getByText('Day 10/65 · Messages: 3.5/1')).toBeInTheDocument()
  })
})

describe('every logged number is shown', () => {
  it('Day by day lists a day that has a number and no note', () => {
    const notes = analyze(ombre([4, null, 6]), TODAY).allNotes
    expect(notes.map((n) => [n.day, n.value, n.text])).toEqual([['2026-11-03', 6, ''], ['2026-11-02', null, 'no'], ['2026-11-01', 4, '']])
  })

  it('so do the logs from before starting over', () => {
    expect(earlierLogs({ ...ombre([4, null]), startDate: TODAY }).notes).toEqual([
      { day: '2026-11-02', done: false, text: 'no' },
      { day: '2026-11-01', done: true, text: '', value: 4 },
    ])
  })
})

describe('time of day', () => {
  const at = (hour: number) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, hour, 0))
  }
  const plain = (id: string, over: Partial<StoredExperiment> = {}): StoredExperiment => ({ id, title: id, scheduleDays: ALL, startDate: TODAY, tracking: 'check', logs: {}, ...over })
  const list = [plain('run', { timeOfDay: 'morning' }), plain('floss', { timeOfDay: 'evening' }), plain('water')]

  it('afternoon starts at 12 and evening at 5 pm', () => {
    expect([0, 11, 12, 16, 17, 23].map(partOfDay)).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening'])
  })

  it('open: what is left to log and whose time has come; one plain list when nothing has a time', () => {
    const groups = (now: 'morning' | 'evening', exps = list) => groupByTime(exps.map((e) => analyze(e, TODAY)), now)?.map((g) => [g.name, g.open])
    expect(groups('morning')).toEqual([['Morning', true], ['Evening', false], ['Any time', true]])
    expect(groups('evening')).toEqual([['Morning', true], ['Evening', true], ['Any time', true]])
    expect(groups('evening', [{ ...list[0], logs: { [TODAY]: { done: true } } }, list[1]])).toEqual([['Morning', false], ['Evening', true]])
    expect(groups('morning', [list[2]])).toBeUndefined()
  })

  it('Home: a tap opens a later group, and it stays open after leaving Home', () => {
    at(8)
    store.reset({ experiments: list })
    const { unmount } = render(<App />)
    expect(within(screen.getByRole('group', { name: 'Morning' })).getByText('run')).toBeInTheDocument()
    expect(screen.queryByText('floss')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Evening 0/1' }))
    expect(screen.getByText('floss')).toBeInTheDocument()
    unmount()
    render(<App />)
    expect(screen.getByText('floss')).toBeInTheDocument()
    expect(store.sections('2026-11-11')).toEqual({}) // a new day starts fresh
  })

  it('a group stays open right after its last log, to show the new standing', () => {
    at(8)
    store.reset({ experiments: list })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: run' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'ok' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(screen.getByText('0/7 → 1/7')).toBeInTheDocument()
  })
})

describe('New Experiment and Edit', () => {
  it('starts an Ombre with a system and a time of day, and Edit opens on the target now', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
    store.reset({ experiments: [ombre([1, 1, 2])] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /New Experiment/ }))
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Run' } })
    fireEvent.change(screen.getByLabelText('What’s your system?'), { target: { value: 'Shoes by the door' } })
    fireEvent.click(screen.getByRole('button', { name: 'Afternoon' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ombre' }))
    fireEvent.change(screen.getByLabelText('What will you measure?'), { target: { value: 'km' } })
    fireEvent.change(screen.getByLabelText('Go up by'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Start experiment' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Go up by'), { target: { value: '0.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start experiment' }))
    expect(store.getState().experiments[1]).toMatchObject({ tracking: 'metric', measure: 'km', where: 'Shoes by the door', timeOfDay: 'afternoon', ramp: { start: 1, step: 0.5, every: 7, max: null, from: TODAY } })
    fireEvent.click(screen.getByRole('button', { name: /^Outreach Day/ }))
    expect(screen.getByText('Target 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change this experiment' }))
    expect(screen.getByLabelText('Start at')).toHaveValue('2')
    fireEvent.click(screen.getByRole('button', { name: 'Start over at day 1' }))
    expect(screen.getByLabelText('Start at')).toHaveValue('1')
  })

  it('an old Where? answer is still there, as the system', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
    store.reset({ experiments: [{ ...ombre([]), where: 'At my desk' }] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Outreach Day/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Change this experiment' }))
    expect(screen.getByLabelText('What’s your system?')).toHaveValue('At my desk')
  })
})

describe('until the database has migration 0005', () => {
  it('hides Ombre and time of day, and sends none of the new columns', async () => {
    const { fake, backend } = fakeBackend()
    await store.start(backend, fakeCache())
    store.createExperiment({ title: 'Read', days: ALL, where: '', why: '', tracking: 'metric', measure: 'Pages' }, TODAY)
    store.writeLog(first().id, true, '', TODAY, 2.5)
    await settle()
    const rows = fake.sent.flatMap((o) => (o.kind === 'experiment' || o.kind === 'log' ? [Object.keys(o.row)] : []))
    expect(rows).toHaveLength(2)
    expect(rows.flat()).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(ramp|time_of_day|target)$/)]))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /New Experiment/ }))
    expect(screen.queryByRole('button', { name: 'Ombre' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Morning' })).toBeNull()
  })

  it('once it does, sends them, and a miss clears the target', async () => {
    const { fake, backend } = fakeBackend({ loaded: { experiments: [], profile: { timezone: 'UTC', reminder_on: true, reminder_time: '20:00:00' }, newColumns: true } })
    await store.start(backend, fakeCache())
    store.createExperiment({ title: 'Outreach', days: ALL, where: '', why: '', tracking: 'metric', measure: 'n', ramp: { start: 1, step: 1, every: 1, max: null }, timeOfDay: 'evening' }, TODAY)
    store.writeLog(first().id, true, '', TODAY, 1)
    store.writeLog(first().id, false, 'no', TODAY)
    await settle()
    expect(fake.sent.find((o) => o.kind === 'experiment')).toMatchObject({ row: { time_of_day: 'evening', ramp: { start: 1, from: TODAY } } })
    expect(fake.sent.filter((o) => o.kind === 'log').map((o) => (o as { row: object }).row)).toMatchObject([{ value: 1, target: 1 }, { value: null, target: null }])
  })
})

describe('the 3-a-week counter', () => {
  it('one started offline on Sunday and saved on Monday counts for the week it was started', () => {
    const ex = experimentFromRow({ id: 'x', title: 'x', where_note: null, why_note: null, schedule_days: ALL, tracking: 'check', start_date: '2026-11-08', created_at: '2026-11-09T14:00:00Z', logs: [], decisions: null })
    expect(ex.createdOn).toBe('2026-11-08')
    expect(weeklyStarts([ex], TODAY).started).toBe(0)
  })
})
