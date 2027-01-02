// Changing the words of a past day's note from Analysis: only the note changes.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { analyze, noteRequired } from './lib/consistency.ts'
import { SKIPPED, type LoadedExperiment } from './lib/rows.ts'
import { Analysis } from './screens/Analysis.tsx'
import { store, type StoredExperiment } from './store.ts'
import { fakeBackend, fakeCache, settle } from './test/fakes.ts'

const TODAY = '2026-11-10' // a Tuesday
const OLD = '2026-11-05' // five days ago
const ALL = [0, 1, 2, 3, 4, 5, 6]

const habit = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'h', title: 'Habit', scheduleDays: ALL, startDate: '2026-11-01', where: '', why: '', tracking: 'check', logs: {}, ...over,
})
const ex = () => store.getState().experiments[0]

describe('editNote: the store', () => {
  it('on a 5-day-old log, only the note changes: result and late mark stay, and no score moves', () => {
    store.reset({ experiments: [habit({ logs: { [OLD]: { done: false, note: 'Forgto', late: true }, '2026-11-06': { done: true, note: 'ok' } } })] })
    const before = analyze(ex(), TODAY)
    expect(store.editNote('h', OLD, '  Forgot, out late  ')).toBe(true)
    expect(ex().logs[OLD]).toEqual({ done: false, note: 'Forgot, out late', late: true })
    expect(ex().logs['2026-11-06']).toEqual({ done: true, note: 'ok' })
    const after = analyze(ex(), TODAY)
    expect(after.resolved).toEqual(before.resolved)
    expect([after.pctLabel, after.doneTotal, after.lateTotal, after.tier]).toEqual([before.pctLabel, before.doneTotal, before.lateTotal, before.tier])
  })

  it('a Metric day keeps its number and its target', () => {
    const ramp = { start: 2, step: 1, every: 3, max: 5, from: '2026-11-01' }
    store.reset({ experiments: [habit({ tracking: 'metric', measure: 'Pages', ramp, logs: { [OLD]: { done: true, note: 'slow', value: 2.5, target: 2 } } })] })
    expect(store.editNote('h', OLD, 'slow start')).toBe(true)
    expect(ex().logs[OLD]).toEqual({ done: true, note: 'slow start', value: 2.5, target: 2 })
    // Its note is optional, so it can be emptied.
    expect(noteRequired(ex(), OLD)).toBe(false)
    expect(store.editNote('h', OLD, ' ')).toBe(true)
    expect(ex().logs[OLD]).toEqual({ done: true, note: '', value: 2.5, target: 2 })
  })

  it('a picture habit’s "no" stays a no', () => {
    store.reset({ experiments: [habit({ tracking: 'picture', photoTarget: 1, photos: [], logs: { [OLD]: { done: false, note: 'travelling', skipped: true, late: true } } })] })
    expect(store.editNote('h', OLD, 'travelling all day')).toBe(true)
    expect(ex().logs[OLD]).toEqual({ done: false, note: 'travelling all day', skipped: true, late: true })
    expect(analyze(ex(), TODAY).resolved.find((o) => o.day === OLD)?.status).toBe('missed')
  })

  it('refuses: a day with no log, an unchanged note, emptying a note the log needs, and after the decision', () => {
    store.reset({ experiments: [habit({ logs: { [OLD]: { done: true, note: 'fine' } } })] })
    expect(store.editNote('h', '2026-11-04', 'new')).toBe(false)
    expect(ex().logs['2026-11-04']).toBeUndefined()
    expect(store.editNote('h', OLD, ' fine ')).toBe(false)
    expect(noteRequired(ex(), OLD)).toBe(true)
    expect(store.editNote('h', OLD, '   ')).toBe(false)
    expect(store.editNote('nobody', OLD, 'x')).toBe(false)
    store.reset({ experiments: [habit({ logs: { [OLD]: { done: true, note: 'fine' } }, decision: { outcome: 'keep', date: TODAY } })] })
    expect(store.editNote('h', OLD, 'changed')).toBe(false)
    expect(ex().logs[OLD].note).toBe('fine')
  })
})

describe('editNote: what reaches the server', () => {
  const ID = '11111111-1111-4111-8111-111111111111'
  const row = (over: Partial<LoadedExperiment>): LoadedExperiment => ({
    id: ID, title: 'Habit', where_note: null, why_note: null, schedule_days: ALL, tracking: 'check', start_date: '2026-11-01', logs: [], decisions: null, ...over,
  })
  const start = async (experiment: LoadedExperiment) => {
    const { fake, backend } = fakeBackend({ loaded: { experiments: [experiment], profile: { timezone: 'UTC', reminder_on: true, reminder_time: '20:00:00' }, newColumns: true } })
    await store.start(backend, fakeCache())
    return fake
  }
  beforeEach(() => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as Intl.ResolvedDateTimeFormatOptions)
  })

  it('the row goes back with its number and target, not wiped to null', async () => {
    const fake = await start(row({ tracking: 'metric', measure: 'Pages', ramp: { start: 2, step: 1, every: 3, max: 5, from: '2026-11-01' }, logs: [{ day: OLD, done: true, note: 'slow', value: 2.5, target: 2, logged_at: '2026-11-06T09:00:00Z' }] }))
    expect(store.getState().experiments[0].logs[OLD]).toMatchObject({ late: true })
    store.editNote(ID, OLD, 'slow start')
    await settle()
    expect(fake.sent).toEqual([{ kind: 'log', row: { experiment_id: ID, day: OLD, done: true, note: 'slow start', value: 2.5, target: 2 } }])
    // The late mark is the server's own (it never takes a time from the app), and stays on the phone.
    expect(store.getState().experiments[0].logs[OLD]).toEqual({ done: true, note: 'slow start', value: 2.5, target: 2, late: true })
  })

  it('a picture habit’s "no" goes back as a no', async () => {
    const fake = await start(row({ tracking: 'picture', photo_target: 1, photos: [], logs: [{ day: OLD, done: false, note: 'travelling', value: SKIPPED, logged_at: '2026-11-05T20:00:00Z' }] }))
    store.editNote(ID, OLD, 'travelling all day')
    await settle()
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]).toMatchObject({ kind: 'log', row: { day: OLD, done: false, note: 'travelling all day', value: SKIPPED } })
  })
})

describe('Analysis: tapping a note opens it for editing', () => {
  const show = (experiment: StoredExperiment, onEditNote = vi.fn()) => {
    render(<Analysis a={analyze(experiment, TODAY)} onBack={() => {}} onLog={() => {}} onDecide={() => {}} onEditNote={onEditNote} today={TODAY} />)
    return onEditNote
  }
  const checkIn = habit({ logs: { [OLD]: { done: false, note: 'Forgto' } } })

  it('saves the new words for that day; the yes or no is not offered', () => {
    const saved = show(checkIn)
    fireEvent.click(screen.getByRole('button', { name: 'Edit the note for Thu, Nov 5' }))
    const field = screen.getByRole('textbox', { name: 'Note for Thu, Nov 5' })
    expect(field).toHaveValue('Forgto')
    expect(screen.queryByRole('button', { name: /^(Yes|No)/ })).toBeNull()
    fireEvent.change(field, { target: { value: 'Forgot' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(saved).toHaveBeenCalledWith(OLD, 'Forgot')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('Cancel saves nothing, and Save waits while a needed note is empty', () => {
    const saved = show(checkIn)
    fireEvent.click(screen.getByRole('button', { name: 'Edit the note for Thu, Nov 5' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  ' } })
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(saved).not.toHaveBeenCalled()
    expect(screen.getByText('Forgto')).toBeInTheDocument()
  })

  it('a Metric’s Day by day notes open the same way', () => {
    const saved = show(habit({ tracking: 'metric', measure: 'Pages', logs: { [OLD]: { done: true, note: 'slow', value: 3 } } }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit the note for Thu, Nov 5' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(saved).toHaveBeenCalledWith(OLD, '')
  })

  it('after the decision a note is plain text', () => {
    show(habit({ logs: { [OLD]: { done: true, note: 'fine' } }, decision: { outcome: 'keep', date: TODAY } }))
    expect(screen.getByText('fine')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit the note/ })).toBeNull()
  })
})

describe('Analysis: a row opens every note, not only the 3 most recent', () => {
  const show = (experiment: StoredExperiment, onEditNote = vi.fn()) => {
    render(<Analysis a={analyze(experiment, TODAY)} onBack={() => {}} onLog={() => {}} onDecide={() => {}} onEditNote={onEditNote} today={TODAY} />)
    return onEditNote
  }
  // Nov 1 to Nov 5: five notes, yes and no mixed.
  const five = { '2026-11-01': { done: true, note: 'one' }, '2026-11-02': { done: false, note: 'two' }, '2026-11-03': { done: true, note: 'three' }, '2026-11-04': { done: true, note: 'four' }, '2026-11-05': { done: false, note: 'five' } }
  const shown = () => ['one', 'two', 'three', 'four', 'five'].filter((t) => screen.queryByText(t))

  it('counts every note, opens them newest first with the date and yes or no, and closes again', () => {
    show(habit({ logs: five }))
    expect(shown()).toEqual(['three', 'four', 'five'])
    fireEvent.click(screen.getByRole('button', { name: 'All 5 notes' }))
    expect(shown()).toEqual(['one', 'two', 'three', 'four', 'five'])
    const order = ['five', 'four', 'three', 'two', 'one'].map((t) => screen.getByText(t))
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
    expect(screen.getByText('Sun, Nov 1 · done')).toBeInTheDocument()
    expect(screen.getByText('Mon, Nov 2 · missed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Latest 3 notes' }))
    expect(shown()).toEqual(['three', 'four', 'five'])
  })

  it('an older note in the full list is edited like the recent ones', () => {
    const saved = show(habit({ logs: five }))
    fireEvent.click(screen.getByRole('button', { name: 'All 5 notes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit the note for Sun, Nov 1' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Note for Sun, Nov 1' }), { target: { value: 'first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(saved).toHaveBeenCalledWith('2026-11-01', 'first')
  })

  it('3 notes or fewer: no row', () => {
    const { '2026-11-01': _a, '2026-11-02': _b, ...three } = five
    show(habit({ logs: three }))
    expect(shown()).toEqual(['three', 'four', 'five'])
    expect(screen.queryByRole('button', { name: /notes$/ })).toBeNull()
  })

  it('a picture habit gets the same row under Notes and photos', () => {
    const skipped = Object.fromEntries(Object.entries(five).map(([day, log]) => [day, { done: false, note: log.note, skipped: true }]))
    show(habit({ tracking: 'picture', photoTarget: 1, photos: [], logs: skipped }))
    expect(screen.getByText('Notes and photos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All 5 notes' }))
    expect(shown()).toHaveLength(5)
  })

  it('a Metric has no row: Day by day already lists every day', () => {
    show(habit({ tracking: 'metric', measure: 'Pages', logs: Object.fromEntries(Object.entries(five).map(([day, log]) => [day, { ...log, done: true, value: 1 }])) }))
    expect(screen.queryByRole('button', { name: /^All \d+ notes$/ })).toBeNull()
  })
})
