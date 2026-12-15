// Metric habits and schedule changes: the rules, the store, and the screens.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { addDays, analyze, canLogYesterday, changeDays, isDue, logMissing, measureStats, nextDue, type Experiment } from './lib/consistency.ts'
import { store, type StoredExperiment } from './store.ts'

const TODAY = '2026-11-10' // a Tuesday
const ALL = [0, 1, 2, 3, 4, 5, 6]
const MON_THU = [1, 4]
const PAGES = 'Pages'

const habit = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'h', title: 'Habit', scheduleDays: ALL, startDate: '2026-10-27', where: '', why: '', tracking: 'check', logs: {}, ...over,
})
/** Consecutive days from `start`: null = missed, undefined = done with no answer, else done with that answer. */
const answers = (start: string, values: (number | null | undefined)[]): StoredExperiment['logs'] =>
  Object.fromEntries(values.map((v, i) => [addDays(start, i), v === null ? { done: false } : v === undefined ? { done: true } : { done: true, value: v }]))

describe('changing the days keeps the history', () => {
  const start = '2026-10-27'
  // 14 days before today: yes, except blank on Wed Nov 4 and no on Sun Nov 8.
  const logs = Object.fromEntries(
    Array.from({ length: 14 }, (_, i) => addDays(start, i)).filter((d) => d !== '2026-11-04').map((d) => [d, { done: d !== '2026-11-08' }]),
  )
  const before = habit({ logs })

  it('past days keep their yes or no, and blank days stay missed', () => {
    const after: Experiment = { ...before, ...changeDays(before, MON_THU, TODAY) }
    const past = (ex: Experiment) => analyze(ex, TODAY).resolved
    expect(past(after)).toEqual(past(before))
    expect(past(after)).toContainEqual({ day: '2026-11-04', status: 'missed' })
    expect(analyze(after, TODAY).dayNum).toBe(15)
  })

  it('from today only the new days are due, and they go on feeding the sliding window', () => {
    const after: Experiment = { ...before, ...changeDays(before, MON_THU, TODAY) }
    expect(isDue(after, TODAY)).toBe(false) // Tuesday, not logged yet, so it drops off at once
    expect(nextDue(after, TODAY)).toBe('2026-11-12')
    const later: Experiment = { ...after, logs: { ...logs, '2026-11-12': { done: true }, '2026-11-16': { done: true } } }
    expect(analyze(later, '2026-11-17').window.map((o) => o.day)).toEqual(['2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-12', '2026-11-16'])
    expect(analyze(later, '2026-11-17').pct).toBe(86)
  })

  it('a day already logged today stays, and the new days start tomorrow', () => {
    const logged = habit({ logs: { ...logs, [TODAY]: { done: true } } })
    const after: Experiment = { ...logged, ...changeDays(logged, MON_THU, TODAY) }
    expect(analyze(after, TODAY).loggedToday).toBe(true)
    expect(analyze(after, TODAY).resolved).toEqual(analyze(logged, TODAY).resolved)
    expect(isDue(after, '2026-11-11')).toBe(false)
  })

  it('changing twice on one day remembers only the schedule that was really in force', () => {
    const once: Experiment = { ...before, ...changeDays(before, [1, 2, 3, 4, 5], TODAY) }
    const twice: Experiment = { ...once, ...changeDays(once, MON_THU, TODAY) }
    expect(twice).toMatchObject({ scheduleDays: MON_THU, pastSchedules: [{ until: '2026-11-09', days: ALL }] })
  })

  it('a later change stacks: each stretch is judged by its own days', () => {
    const first: Experiment = { ...before, ...changeDays(before, MON_THU, TODAY) }
    const second: Experiment = { ...first, ...changeDays(first, [0], '2026-11-18') }
    expect(['2026-11-08', '2026-11-11', '2026-11-12', '2026-11-15', '2026-11-19', '2026-11-22'].map((d) => isDue(second, d))).toEqual([true, false, true, false, false, true])
  })

  it('on day 1 there is nothing to remember; the next morning still uses yesterday’s days', () => {
    expect(changeDays(habit({ startDate: TODAY }), MON_THU, TODAY).pastSchedules).toEqual([])
    const blankMonday = habit({ scheduleDays: [1] })
    const after: Experiment = { ...blankMonday, ...changeDays(blankMonday, [5], TODAY) }
    expect(canLogYesterday(after, TODAY, 8 * 60)).toBe('2026-11-09')
  })
})

describe('logging takes a moment’s thought', () => {
  it('a Metric yes needs its number; everything else needs a note', () => {
    const metric = habit({ tracking: 'metric', measure: PAGES })
    expect(logMissing(habit(), null, 'x', null)).toBe('choice')
    expect(logMissing(habit(), true, '  ', null)).toBe('note')
    expect(logMissing(habit(), true, 'fine', null)).toBeNull()
    expect(logMissing(metric, true, 'a note is not a number', null)).toBe('number')
    expect(logMissing(metric, true, '', 0)).toBeNull()
    expect(logMissing(metric, false, '', 3)).toBe('note')
  })
})

describe('measureStats', () => {
  const start = addDays(TODAY, -15)

  it('averages the last 7 numbers, and once there are 14 the first 7 too', () => {
    const ex = habit({ tracking: 'metric', measure: PAGES, startDate: start, logs: answers(start, [2, 2, 2, 2, 2, 2, 3, 10, 10, 10, 10, 10, 10, 20]) })
    expect(measureStats(ex, TODAY)).toMatchObject({ average: '11', lastLine: 'Last 7 times', firstLine: 'First 7: 2.1 a day', max: 20 })
  })

  it('skips missed days and days without a number, and counts a zero', () => {
    const ex = habit({ tracking: 'metric', measure: PAGES, startDate: addDays(TODAY, -4), logs: answers(addDays(TODAY, -4), [4, null, undefined, 0]) })
    const s = measureStats(ex, TODAY)!
    expect(s.days.map((d) => d.kind)).toEqual(['number', 'missed', 'blank', 'number', 'today'])
    expect(s).toMatchObject({ average: '2', lastLine: 'Last 2 times', firstLine: '', hasBlank: true })
  })

  it('the number never changes the score', () => {
    const logs = answers(start, [1, 1, 0, null, 0, 0, 0, 0])
    expect(analyze(habit({ tracking: 'metric', measure: PAGES, startDate: start, logs }), TODAY).pct).toBe(analyze(habit({ startDate: start, logs }), TODAY).pct)
  })

  it('is empty, not broken, right after a check-in becomes a Metric', () => {
    const s = measureStats(habit({ tracking: 'metric', measure: PAGES, startDate: start, logs: answers(start, [undefined, undefined]) }), TODAY)!
    expect(s).toMatchObject({ average: '—', hasBlank: true, lastLine: '', max: 1 })
  })
})

describe('store: Metric habits', () => {
  it('needs a measure to start, and keeps a number only on a day it was done', () => {
    store.reset({ experiments: [] })
    const form = { title: 'Read', days: ALL, where: '', why: '', tracking: 'metric' as const }
    expect(store.createExperiment({ ...form, measure: ' ' }, TODAY)).toBeNull()
    const id = store.createExperiment({ ...form, measure: PAGES }, TODAY)!
    const ex = () => store.getState().experiments[0]
    store.writeLog(id, true, '', TODAY, 12)
    expect(ex().logs[TODAY]).toEqual({ done: true, note: '', value: 12 })
    store.writeLog(id, false, 'Too tired', TODAY, 12)
    expect(ex().logs[TODAY]).toEqual({ done: false, note: 'Too tired' })
  })

  it('a check-in becomes a Metric with every log kept, and the measure can be renamed', () => {
    const logs = answers('2026-11-02', [undefined, null, undefined])
    store.reset({ experiments: [habit({ startDate: '2026-11-02', logs })] })
    const edit = { title: 'Read', days: ALL, where: '', why: '', startOver: false }
    expect(store.editExperiment('h', { ...edit, measure: PAGES }, TODAY)).toBe('saved')
    expect(store.getState().experiments[0]).toMatchObject({ tracking: 'metric', measure: PAGES, startDate: '2026-11-02', logs })
    store.editExperiment('h', { ...edit, measure: ' Pages read ' }, TODAY)
    expect(store.getState().experiments[0].measure).toBe('Pages read')
  })

  it('a picture habit can’t become a Metric', () => {
    store.reset({ experiments: [habit({ tracking: 'picture', photoTarget: 1, photos: [] })] })
    store.editExperiment('h', { title: 'x', days: ALL, where: '', why: '', startOver: false, measure: PAGES }, TODAY)
    expect(store.getState().experiments[0].tracking).toBe('picture')
  })
})

describe('Metric habits on the screens', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
    window.history.replaceState(null, '', '/')
    window.scrollTo = () => {}
  })

  it('the check opens Log, the number has to be given, and Home and Analysis show it', () => {
    const start = addDays(TODAY, -3)
    store.reset({ experiments: [habit({ title: 'Read', tracking: 'metric', measure: PAGES, startDate: start, logs: answers(start, [12, 20, 15]) })] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Read' }))
    expect(screen.getByText('Last time: 15')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add the number to log' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Five more' }))
    fireEvent.click(screen.getByRole('button', { name: 'One more' }))
    expect(screen.getByLabelText('Pages')).toHaveValue('6')
    fireEvent.change(screen.getByLabelText('Pages'), { target: { value: '31 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(screen.getByText('Day 4/65 · Pages: 31')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Day 4/65 · Pages: 31'))
    const card = within(screen.getByRole('region', { name: 'Pages' }))
    expect(card.getByText('Last 4 times')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit today’s log' })).toBeInTheDocument()
  })

  it('New Experiment needs the name of what to measure, then Log asks for it', () => {
    store.reset({ experiments: [habit()] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /New Experiment/ }))
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Apply to jobs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Metric' }))
    expect(screen.getByRole('button', { name: 'Start experiment' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('What will you measure?'), { target: { value: '# of job apps' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start experiment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Apply to jobs' }))
    fireEvent.change(screen.getByLabelText('# of job apps'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(screen.getByText('Day 1/65 · # of job apps: 3')).toBeInTheDocument()
  })

  it('Day by day shows three notes, then all of them', () => {
    const start = addDays(TODAY, -5)
    const logs = answers(start, [11, 12, 13, null, 15])
    Object.values(logs).forEach((l, i) => (l.note = `note ${i + 1}`))
    store.reset({ experiments: [habit({ title: 'Read', tracking: 'metric', measure: PAGES, startDate: start, logs })] })
    render(<App />)
    fireEvent.click(screen.getAllByText('Read')[0])
    expect(screen.queryByText('note 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
    expect(screen.getByText('note 1')).toBeInTheDocument()
    expect(screen.getByText('11')).toBeInTheDocument()
  })
})
