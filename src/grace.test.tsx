// The grace period: until noon, yesterday can still be logged if it was left blank.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { analyze, canLogYesterday, type Experiment } from './lib/consistency.ts'
import { experimentFromRow, type LoadedExperiment } from './lib/rows.ts'
import { store, type StoredExperiment } from './store.ts'

const TODAY = '2026-11-10' // a Tuesday; yesterday is Monday Nov 9
const Y = '2026-11-09'
const AM = 8 * 60
const NOON = 12 * 60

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
  it('allows a blank scheduled yesterday until noon', () => {
    expect(canLogYesterday(retainer(), TODAY, AM)).toBe(Y)
    expect(canLogYesterday(retainer(), TODAY, NOON - 1)).toBe(Y)
    expect(canLogYesterday(retainer(), TODAY, NOON)).toBeNull()
  })

  it('never changes a logged day, an unscheduled day, or a day outside the trial', () => {
    expect(canLogYesterday(retainer({ logs: { [Y]: { done: false } } }), TODAY, AM)).toBeNull()
    expect(canLogYesterday(retainer({ scheduleDays: [2] }), TODAY, AM)).toBeNull()
    expect(canLogYesterday(retainer({ startDate: TODAY }), TODAY, AM)).toBeNull()
    expect(canLogYesterday(retainer({ startDate: '2026-09-05' }), TODAY, AM)).toBeNull() // day 65 was Nov 8
  })

  it('leaves out picture habits and decided experiments', () => {
    expect(canLogYesterday(retainer({ tracking: 'picture', photoTarget: 1, photos: [] }), TODAY, AM)).toBeNull()
    expect(canLogYesterday(retainer({ decision: { outcome: 'keep', date: Y } }), TODAY, AM)).toBeNull()
  })
})

describe('logging yesterday', () => {
  beforeEach(() => {
    store.reset({ experiments: [retainer()] })
  })
  const ex = () => store.getState().experiments[0] as Experiment

  it('turns yesterday’s blank into done, marked as logged the next morning', () => {
    expect(analyze(ex(), TODAY).resolved.find((o) => o.day === Y)?.status).toBe('missed')
    expect(store.logYesterday('retainer', true, TODAY, AM)).not.toBeNull()
    expect(ex().logs[Y]).toEqual({ done: true, note: '', late: true })
    const a = analyze(ex(), TODAY)
    expect(a.resolved.find((o) => o.day === Y)?.status).toBe('done')
    expect(a.lateTotal).toBe(1)
  })

  it('refuses after noon, and a second time', () => {
    expect(store.logYesterday('retainer', true, TODAY, NOON)).toBeNull()
    store.logYesterday('retainer', false, TODAY, AM)
    expect(store.logYesterday('retainer', true, TODAY, AM)).toBeNull()
    expect(ex().logs[Y].done).toBe(false)
  })
})

describe('a log written the next morning is recognised after a reload', () => {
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

  it('shows yesterday’s blanks before noon; a tap opens Log for yesterday, and the note logs it', () => {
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

  it('if noon passes while the note is being written, nothing is logged and it says why', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 11, 58))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Did it yesterday: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Wore it' } })
    vi.setSystemTime(new Date(2026, 10, 10, 12, 1))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(store.getState().experiments[0].logs[Y]).toBeUndefined()
    expect(store.getState().problem?.message).toContain('past 12 pm')
  })

  it('is gone after noon', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 12, 5))
    render(<App />)
    expect(screen.queryByRole('heading', { name: 'Yesterday' })).toBeNull()
  })
})
