// The grace period: until the end of the next day, a day can still be logged if it was left blank.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { analyze, canLogYesterday, type Experiment } from './lib/consistency.ts'
import { experimentFromRow, type LoadedExperiment } from './lib/rows.ts'
import { store, type StoredExperiment } from './store.ts'

const TODAY = '2026-11-10' // a Tuesday; yesterday is Monday Nov 9
const Y = '2026-11-09'

const retainer = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'retainer',
  title: 'Wear my retainer',
  scheduleDays: [1, 2, 4, 5, 6],
  startDate: '2026-11-02',
  tracking: 'check',
  logs: {},
  ...over,
})

describe('canLogYesterday', () => {
  it('allows a blank scheduled yesterday, and nothing older', () => {
    expect(canLogYesterday(retainer(), TODAY)).toBe(Y)
    // Two days on, it's the next blank day that can be logged, never Nov 9.
    expect(canLogYesterday(retainer(), '2026-11-11')).toBe(TODAY)
  })

  it('never changes a logged day, an unscheduled day, or a day outside the trial', () => {
    expect(canLogYesterday(retainer({ logs: { [Y]: { done: false } } }), TODAY)).toBeNull()
    expect(canLogYesterday(retainer({ scheduleDays: [2] }), TODAY)).toBeNull()
    expect(canLogYesterday(retainer({ startDate: TODAY }), TODAY)).toBeNull()
    expect(canLogYesterday(retainer({ startDate: '2026-09-05' }), TODAY)).toBeNull() // day 65 was Nov 8
  })

  it('allows a picture habit that is short of its photos, not one that has them', () => {
    const pic = (days: string[]) => retainer({ tracking: 'picture', photoTarget: 2, photos: days.map((day) => ({ day, addedOn: day })) as never })
    expect(canLogYesterday(pic([]), TODAY)).toBe(Y)
    expect(canLogYesterday(pic([Y]), TODAY)).toBe(Y)
    expect(canLogYesterday(pic([Y, Y]), TODAY)).toBeNull()
  })

  it('leaves out decided experiments', () => {
    expect(canLogYesterday(retainer({ decision: { outcome: 'keep', date: Y } }), TODAY)).toBeNull()
  })
})

describe('logging yesterday', () => {
  beforeEach(() => {
    store.reset({ experiments: [retainer()] })
  })
  const ex = () => store.getState().experiments[0] as Experiment

  it('turns yesterday’s blank into done, marked as logged the next day', () => {
    expect(analyze(ex(), TODAY).resolved.find((o) => o.day === Y)?.status).toBe('missed')
    expect(store.logYesterday('retainer', Y, true, TODAY)).not.toBeNull()
    expect(ex().logs[Y]).toEqual({ done: true, note: '', late: true })
    const a = analyze(ex(), TODAY)
    expect(a.resolved.find((o) => o.day === Y)?.status).toBe('done')
    expect(a.lateTotal).toBe(1)
  })

  it('refuses once the next day is over, and a second time', () => {
    expect(store.logYesterday('retainer', Y, true, '2026-11-11')).toBeNull()
    expect(ex().logs).toEqual({})
    store.logYesterday('retainer', Y, false, TODAY)
    expect(store.logYesterday('retainer', Y, true, TODAY)).toBeNull()
    expect(ex().logs[Y].done).toBe(false)
  })
})

describe('a log written the next day is recognised after a reload', () => {
  const row = (logged_at: string): LoadedExperiment => ({
    id: 'e1', title: 'Retainer', where_note: null, why_note: null, schedule_days: [1], tracking: 'check', start_date: '2026-11-02',
    logs: [{ day: Y, done: true, note: null, logged_at }], decisions: null,
  })
  it('compares the local day it was written with the day it’s for', () => {
    // 7 am in New York on Nov 10 is 12:00 UTC.
    expect(experimentFromRow(row('2026-11-10T12:00:00+00:00'), 'America/New_York').logs[Y]).toEqual({ done: true, note: '', late: true })
    // 10 pm in New York on Nov 9 is 03:00 UTC on Nov 10: same local day, not late.
    expect(experimentFromRow(row('2026-11-10T03:00:00+00:00'), 'America/New_York').logs[Y]).toEqual({ done: true, note: '' })
  })
})

describe('the Yesterday section on Home', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    window.history.replaceState(null, '', '/')
    store.reset({ experiments: [retainer()] })
  })

  it('shows yesterday’s blanks; a tap opens Log for yesterday, and the note logs it', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 8, 30))
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Did it yesterday: Wear my retainer' }))
    expect(screen.getByText(/Mon, Nov 9/)).toHaveTextContent('Mon, Nov 9 · yesterday')
    expect(screen.getByText(/Day 8\/65/)).toBeInTheDocument()
    expect(store.getState().experiments[0].logs[Y]).toBeUndefined()
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Fell asleep early' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(screen.queryByRole('heading', { name: 'Yesterday' })).toBeNull()
    expect(store.getState().experiments[0].logs[Y]).toEqual({ done: true, late: true, note: 'Fell asleep early' })
  })

  it('if midnight passes while the note is being written, nothing is logged and it says why', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 23, 58))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Did it yesterday: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Wore it' } })
    vi.setSystemTime(new Date(2026, 10, 11, 0, 1))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(store.getState().experiments[0].logs).toEqual({})
    expect(store.getState().problem?.message).toContain('past midnight')
  })

  it('a yes for a blank day 65, logged the next day, opens the celebration; a no goes back to Home', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 8, 30))
    store.reset({ experiments: [retainer({ startDate: '2026-09-06' })] }) // day 65 is Mon, Nov 9
    const view = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Did it yesterday: Wear my retainer' }))
    expect(screen.getByText(/Day 65\/65/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Last one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(store.getState().experiments[0].logs[Y]).toEqual({ done: true, late: true, note: 'Last one' })
    expect(screen.getByText('You actually did it.')).toBeInTheDocument()
    view.unmount()

    store.reset({ experiments: [retainer({ startDate: '2026-09-06' })] })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Didn’t do it yesterday: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Forgot' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log the miss' }))
    expect(store.getState().experiments[0].logs[Y]).toEqual({ done: false, late: true, note: 'Forgot' })
    expect(screen.queryByText('You actually did it.')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Ready to decide' })).toBeInTheDocument()
  })

  it('the title opens the habit’s page, where it can be changed', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 8, 30))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Wear my retainer.*Mon, Nov 9/ }))
    expect(screen.getByRole('button', { name: 'Change this experiment' })).toBeInTheDocument()
    expect(store.getState().experiments[0].logs).toEqual({})
  })

  it('is still there late in the evening', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 23, 30))
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument()
  })
})
