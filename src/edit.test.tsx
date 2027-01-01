// Editing, starting over and removing an experiment: the store's rules, what reaches the server, and
// the Edit screen.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { analyze, weeklyStarts } from './lib/consistency.ts'
import { experimentFromRow, experimentToRow, type LoadedExperiment } from './lib/rows.ts'
import { store, type ExperimentEdit, type StoredExperiment } from './store.ts'
import { fakeBackend, fakeCache, settle } from './test/fakes.ts'

const TODAY = '2026-11-10' // a Tuesday
const ALL = [0, 1, 2, 3, 4, 5, 6]

/** Day 9, daily: one yes, then all misses, one of them with a note; today logged yes. */
const snacks = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'snacks',
  title: 'No snacks',
  scheduleDays: ALL,
  startDate: '2026-11-02',
  createdOn: '2026-11-02',
  where: 'at home',
  why: 'eat better',
  tracking: 'check',
  logs: { '2026-11-02': { done: true }, '2026-11-05': { done: false, note: 'station snacks' }, [TODAY]: { done: true, note: 'ice cream with a friend' } },
  ...over,
})
const same = (over: Partial<ExperimentEdit> = {}): ExperimentEdit => ({ title: 'No snacks', days: ALL, where: 'at home', why: 'eat better', startOver: false, ...over })
const ex = () => store.getState().experiments.find((e) => e.id === 'snacks')!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 10, 12, 0))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.history.replaceState(null, '', '/')
  store.reset({ experiments: [snacks()] })
})

describe('editing an experiment', () => {
  it('rewording the rule keeps day 1 and every past result', () => {
    const before = analyze(ex(), TODAY)
    expect(store.editExperiment('snacks', same({ title: ' No snacks bought by myself ', where: 'anywhere alone' }), TODAY)).toBe('saved')
    const after = analyze(ex(), TODAY)
    expect(ex()).toMatchObject({ title: 'No snacks bought by myself', where: 'anywhere alone', startDate: '2026-11-02' })
    expect(after.dayNum).toBe(before.dayNum)
    expect(after.resolved).toEqual(before.resolved)
  })

  it('starting over makes today day 1: earlier days stop counting, today’s log stays', () => {
    expect(store.editExperiment('snacks', same({ startOver: true }), TODAY)).toBe('restarted')
    const a = analyze(ex(), TODAY)
    expect(ex().startDate).toBe(TODAY)
    expect(a.dayNum).toBe(1)
    expect(a.resolved).toEqual([{ day: TODAY, status: 'done' }])
    expect(a.notes.map((n) => n.text)).toEqual(['ice cream with a friend'])
    // Nothing is deleted: the old logs are still saved (and in the export).
    expect(ex().logs['2026-11-05']).toEqual({ done: false, note: 'station snacks' })
  })

  it('changing the days keeps the history: no past day is rescored, the weekend misses stay', () => {
    const before = analyze(ex(), TODAY)
    expect(store.editExperiment('snacks', same({ days: [1, 2, 3, 4, 5] }), TODAY)).toBe('saved')
    expect(ex()).toMatchObject({ scheduleDays: [1, 2, 3, 4, 5], startDate: '2026-11-02' })
    const after = analyze(ex(), TODAY)
    expect(after.resolved).toEqual(before.resolved)
    expect(after.dayNum).toBe(9)
  })

  it('changing the days and choosing to start over forgets the old schedule', () => {
    store.editExperiment('snacks', same({ days: [1, 4] }), TODAY)
    expect(store.editExperiment('snacks', same({ days: [1, 2], startOver: true }), TODAY)).toBe('restarted')
    expect(ex()).toMatchObject({ scheduleDays: [1, 2], pastSchedules: [], startDate: TODAY })
  })

  it('starting over doesn’t use one of the week’s 3 new experiments', () => {
    store.editExperiment('snacks', same({ startOver: true }), TODAY)
    expect(ex()).toMatchObject({ startDate: TODAY, createdOn: '2026-11-02' })
    expect(weeklyStarts(store.getState().experiments, TODAY)).toMatchObject({ started: 0, limitReached: false })
    // A copy saved before createdOn existed falls back to the old day 1, not today.
    store.reset({ experiments: [snacks({ createdOn: undefined })] })
    store.editExperiment('snacks', same({ startOver: true }), TODAY)
    expect(ex().createdOn).toBe('2026-11-02')
    // A brand-new experiment still counts.
    store.createExperiment({ title: 'Stretch', days: ALL, where: '', why: '', tracking: 'check' }, TODAY)
    expect(weeklyStarts(store.getState().experiments, TODAY).started).toBe(1)
  })

  it('refuses an empty title, no days, and anything after the decision', () => {
    expect(store.editExperiment('snacks', same({ title: '  ' }), TODAY)).toBeNull()
    expect(store.editExperiment('snacks', same({ days: [] }), TODAY)).toBeNull()
    store.reset({ experiments: [snacks({ decision: { outcome: 'keep', date: TODAY } })] })
    expect(store.editExperiment('snacks', same({ title: 'Other' }), TODAY)).toBeNull()
    expect(ex().title).toBe('No snacks')
  })

  it('a picture habit that starts over keeps its earlier photos, uncounted', () => {
    const photo = { id: 'p1', day: '2026-11-05', addedOn: '2026-11-05', takenAt: null, source: 'camera' as const, path: 'u/x/p1.jpg', thumbPath: 'u/x/p1_t.jpg', bytes: 1, sha256: 'h1' }
    store.reset({ experiments: [snacks({ tracking: 'picture', photoTarget: 1, photos: [photo], logs: {} })] })
    store.editExperiment('snacks', same({ startOver: true }), TODAY)
    const a = analyze(ex(), TODAY)
    expect(ex().photos).toHaveLength(1)
    expect(a.resolved).toEqual([])
    expect(a.photoTarget).toBe(1)
  })
})

describe('the creation day comes from the server', () => {
  const row: LoadedExperiment = {
    id: 'e1',
    title: 'No snacks',
    where_note: null,
    why_note: null,
    schedule_days: ALL,
    tracking: 'check',
    start_date: '2026-12-08',
    created_at: '2026-11-14T02:30:00+00:00',
    logs: [],
    decisions: null,
  }
  it('is the local day of created_at, and is never sent back', () => {
    expect(experimentFromRow(row, 'America/New_York').createdOn).toBe('2026-11-13')
    expect(experimentFromRow(row, 'UTC').createdOn).toBe('2026-11-14')
    expect(experimentFromRow({ ...row, created_at: undefined }).createdOn).toBeUndefined()
    expect(Object.keys(experimentToRow(experimentFromRow(row), 'u1'))).not.toContain('created_at')
  })
})

describe('edits and removal reach the server', () => {
  const live = async (loadedPhotos = false) => {
    const loaded: LoadedExperiment = {
      id: 'snacks',
      title: 'No snacks',
      where_note: 'at home',
      why_note: 'eat better',
      schedule_days: ALL,
      tracking: loadedPhotos ? 'picture' : 'check',
      photo_target: loadedPhotos ? 1 : null,
      start_date: '2026-11-02',
      created_at: '2026-11-02T15:00:00+00:00',
      logs: [{ day: '2026-11-05', done: false, note: null }],
      photos: loadedPhotos
        ? [{ id: 'p1', day: '2026-11-05', added_on: '2026-11-05', taken_at: null, source: 'camera', path: 'u1/snacks/2026-11-05/p1.jpg', thumb_path: 'u1/snacks/2026-11-05/p1_t.jpg', bytes: 1, sha256: 'h1' }]
        : null,
      decisions: null,
    }
    const { fake, backend } = fakeBackend({ loaded: { experiments: [loaded], profile: { timezone: 'UTC', reminder_on: true, reminder_time: '20:00:00' } } })
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as Intl.ResolvedDateTimeFormatOptions)
    const cache = fakeCache()
    await store.start(backend, cache)
    fake.sent.length = 0
    return { fake, cache }
  }

  it('an edit is sent as the whole experiment row', async () => {
    const { fake } = await live()
    store.editExperiment('snacks', same({ title: 'No snacks bought by myself', days: [1, 2, 3, 4, 5] }), TODAY)
    await settle()
    expect(fake.sent).toEqual([
      { kind: 'experiment', row: { id: 'snacks', user_id: 'u1', title: 'No snacks bought by myself', where_note: 'at home', why_note: 'eat better', schedule_days: [1, 2, 3, 4, 5], past_schedules: [{ until: '2026-11-09', days: ALL }], tracking: 'check', photo_target: null, measure: null, start_date: '2026-11-02' } },
    ])
    expect(store.getState().pending).toBe(0)
  })

  it('an edit made offline waits on the phone and is sent later', async () => {
    const { fake, cache } = await live()
    fake.online = false
    store.editExperiment('snacks', same({ title: 'Smaller rule' }), TODAY)
    await settle()
    expect(store.getState().pending).toBe(1)
    expect(cache.snap()?.experiments[0].title).toBe('Smaller rule')
    fake.online = true
    await store.sync()
    expect(fake.sent.map((o) => o.kind)).toEqual(['experiment'])
  })

  it('removing deletes the experiment and its photo files, and drops uploads still waiting', async () => {
    const { fake } = await live(true)
    fake.online = false
    await store.addPhotos('snacks', [{ full: new Blob(['f']), thumb: new Blob(['t']), bytes: 1, sha256: 'h2', day: TODAY, takenAt: null, source: 'camera' }], TODAY)
    await settle()
    expect(store.getState().pending).toBe(1)
    store.removeExperiment('snacks')
    expect(store.getState().experiments).toEqual([])
    fake.online = true
    await store.sync()
    expect(fake.uploads).toEqual([])
    expect(fake.sent).toHaveLength(1)
    expect(fake.sent[0]).toMatchObject({ kind: 'unexperiment', id: 'snacks' })
    // Every file, including ones that may never have uploaded (removing a missing file is harmless).
    expect((fake.sent[0] as { paths: string[] }).paths).toEqual(expect.arrayContaining(['u1/snacks/2026-11-05/p1.jpg', 'u1/snacks/2026-11-05/p1_t.jpg']))
    expect((fake.sent[0] as { paths: string[] }).paths).toHaveLength(4)
    expect(store.getState().problem).toBeNull()
  })
})

describe('the Edit screen', () => {
  const open = () => {
    render(<App />)
    fireEvent.click(screen.getAllByText('No snacks').find((el) => el.closest('button'))!)
    fireEvent.click(screen.getByRole('button', { name: 'Change this experiment' }))
  }

  it('opens from Analysis, saves a reworded rule and keeps the history', () => {
    open()
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'No snacks bought by myself' } })
    fireEvent.click(save)
    expect(screen.getByRole('heading', { name: 'No snacks bought by myself' })).toBeInTheDocument()
    expect(ex().startDate).toBe('2026-11-02')
  })

  it('changing the days keeps the history by default', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Weekdays' }))
    expect(screen.getByRole('button', { name: 'Keep my history' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(ex()).toMatchObject({ scheduleDays: [1, 2, 3, 4, 5], startDate: '2026-11-02' })
  })

  it('a check-in becomes a Metric and keeps its history; it needs a measure first', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Metric' }))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('What will you measure?'), { target: { value: 'Snacks' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(ex()).toMatchObject({ tracking: 'metric', measure: 'Snacks', startDate: '2026-11-02' })
    expect(analyze(ex(), TODAY).dayNum).toBe(9)
    expect(screen.queryByRole('region', { name: 'Snacks' })).toBeNull() // nothing to show until the first number
  })

  it('a Metric goes back to a check-in, keeps every number, and gets them back as a Metric', () => {
    const logs = { '2026-11-02': { done: true, note: '', value: 4 }, '2026-11-03': { done: false, note: 'busy' } }
    store.reset({ experiments: [snacks({ tracking: 'metric', measure: 'Snacks', logs })] })
    const before = analyze(ex(), TODAY)
    open()
    expect(['Check-in', 'Metric', 'Ombre'].map((name) => screen.getByRole('button', { name }).getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Check-in' }))
    expect(screen.queryByLabelText('What will you measure?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(ex()).toMatchObject({ tracking: 'check', measure: 'Snacks', startDate: '2026-11-02', logs })
    const after = analyze(ex(), TODAY)
    expect(after.resolved).toEqual(before.resolved)
    expect(after.metric).toBe(false)
    expect(screen.queryByText('Day by day')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Change this experiment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Metric' }))
    expect(screen.getByLabelText('What will you measure?')).toHaveValue('Snacks')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(ex()).toMatchObject({ tracking: 'metric', logs })
    expect(screen.getByText('Day by day')).toBeInTheDocument()
  })

  it('an Ombre goes back to a check-in without its target, and editing today keeps today’s number', () => {
    const ramp = { start: 1, step: 1, every: 7, max: 4, from: '2026-11-02' }
    store.reset({ experiments: [snacks({ tracking: 'metric', measure: 'Snacks', ramp, logs: { [TODAY]: { done: true, note: '', value: 2, target: 1 } } })] })
    store.editExperiment('snacks', same({ tracking: 'check' }), TODAY)
    expect(ex()).toMatchObject({ tracking: 'check', ramp: null })
    expect(analyze(ex(), TODAY)).toMatchObject({ target: null, ramp: null, todayValue: '' })
    store.writeLog('snacks', true, 'easy', TODAY)
    expect(ex().logs[TODAY]).toEqual({ done: true, note: 'easy', value: 2, target: 1 })
  })

  it('a picture habit can’t become a check-in', () => {
    store.reset({ experiments: [snacks({ tracking: 'picture', photoTarget: 1, photos: [] })] })
    store.editExperiment('snacks', same({ tracking: 'check' }), TODAY)
    expect(ex().tracking).toBe('picture')
  })

  it('"Start over at day 1" alone can be saved', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Start over at day 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and start over' }))
    expect(ex().startDate).toBe(TODAY)
  })

  it('after starting over, Analysis lists what was logged before, without counting it', () => {
    store.editExperiment('snacks', same({ startOver: true }), TODAY)
    render(<App />)
    fireEvent.click(screen.getAllByText('No snacks').find((el) => el.closest('button'))!)
    expect(screen.getByText('Before you started over')).toBeInTheDocument()
    expect(screen.getByText('Nov 2 to Nov 9: 1 done, 1 missed. These don’t count now.')).toBeInTheDocument()
    expect(screen.getByText('station snacks')).toBeInTheDocument()
  })

  it('removing asks once, and Cancel leaves everything', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Remove experiment' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Remove “No snacks” with all its logs? This can’t be undone.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(store.getState().experiments).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Remove experiment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove for good' }))
    expect(store.getState().experiments).toEqual([])
  })

  it('has no edit button once the decision is made', () => {
    store.reset({ experiments: [snacks({ startDate: '2026-09-01', decision: { outcome: 'keep', date: '2026-11-05' } })] })
    render(<App />)
    fireEvent.click(screen.getAllByText('No snacks').find((el) => el.closest('button'))!)
    expect(screen.queryByRole('button', { name: 'Change this experiment' })).toBeNull()
  })
})
