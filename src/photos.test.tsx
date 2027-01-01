// Step 7: picture habits, from the store to the screens. Photo processing is faked (jsdom has no canvas).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { addDays, analyze, canLogYesterday } from './lib/consistency.ts'
import type { ProcessedPhoto } from './lib/image.ts'
import { SKIPPED, experimentFromRow, logToRow } from './lib/rows.ts'
import { photoProcessor } from './photos.tsx'
import { PhotoReview } from './screens/PhotoReview.tsx'
import { store, type NewPhoto, type StoredExperiment } from './store.ts'
import { fakeBackend, fakeCache, settle } from './test/fakes.ts'

const TODAY = '2026-11-10'
let n = 0
const shot = (day = TODAY, extra: Partial<NewPhoto> = {}): NewPhoto => ({
  full: new Blob(['full']),
  thumb: new Blob(['thumb']),
  bytes: 4,
  sha256: `hash-${++n}`,
  day,
  takenAt: `${day}T12:00:00`,
  source: 'camera',
  ...extra,
})

const meals = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'meals-pic',
  title: 'Eat 3 meals a day',
  scheduleDays: [0, 1, 2, 3, 4, 5, 6],
  startDate: '2026-11-02',
  tracking: 'picture',
  photoTarget: 3,
  photos: [],
  logs: {},
  ...over,
})
const ex = () => store.getState().experiments.find((e) => e.id === 'meals-pic')!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 10, 12, 0))
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'UTC' } as Intl.ResolvedDateTimeFormatOptions)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.history.replaceState(null, '', '/')
  window.scrollTo = () => {}
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  store.reset({ experiments: [meals()] })
})

describe('photos: the store', () => {
  it('each camera photo ticks the counter; the third makes today done', async () => {
    await store.addPhotos('meals-pic', [shot(), shot()], TODAY)
    expect(analyze(ex(), TODAY)).toMatchObject({ photosToday: 2, loggedToday: false })
    const r = await store.addPhotos('meals-pic', [shot()], TODAY)
    expect(analyze(ex(), TODAY)).toMatchObject({ photosToday: 3, loggedToday: true })
    expect(r).toMatchObject({ added: 1, celebrate: false })
  })

  it('the same photo twice is skipped', async () => {
    const p = shot()
    await store.addPhotos('meals-pic', [p], TODAY)
    expect(await store.addPhotos('meals-pic', [{ ...p }], TODAY)).toMatchObject({ added: 0, skipped: 1 })
    expect(ex().photos).toHaveLength(1)
  })

  it('older than yesterday: a late upload is kept with its day but never turns the miss into done', async () => {
    await store.addPhotos('meals-pic', [shot('2026-11-08'), shot('2026-11-08'), shot('2026-11-08')], TODAY)
    expect(ex().photos!.filter((p) => p.day === '2026-11-08')).toHaveLength(3)
    expect(analyze(ex(), TODAY).resolved.find((o) => o.day === '2026-11-08')?.status).toBe('missed')
  })

  it('yesterday: photos added today make it done, and leave today alone', async () => {
    await store.addPhotos('meals-pic', [shot('2026-11-09'), shot('2026-11-09'), shot('2026-11-09')], TODAY)
    const a = analyze(ex(), TODAY)
    expect(a.resolved.find((o) => o.day === '2026-11-09')?.status).toBe('done')
    expect(a).toMatchObject({ lateTotal: 1, photosToday: 0, loggedToday: false })
  })

  it('deleting a photo recounts the day', async () => {
    await store.addPhotos('meals-pic', [shot(), shot(), shot()], TODAY)
    store.deletePhoto('meals-pic', ex().photos![0].id)
    expect(analyze(ex(), TODAY)).toMatchObject({ photosToday: 2, loggedToday: false })
  })

  it('after the decision, photos can’t be added or deleted', async () => {
    await store.addPhotos('meals-pic', [shot()], TODAY)
    const kept = ex().photos![0]
    store.reset({ experiments: [{ ...ex(), decision: { outcome: 'keep', date: TODAY } }] })
    expect(await store.addPhotos('meals-pic', [shot()], TODAY)).toBeNull()
    store.deletePhoto('meals-pic', kept.id)
    expect(ex().photos).toEqual([kept])
  })

  it('meeting the target on day 65 opens the celebration', async () => {
    store.reset({ experiments: [meals({ startDate: addDays(TODAY, -64) })] })
    expect((await store.addPhotos('meals-pic', [shot(), shot()], TODAY))?.celebrate).toBe(false)
    expect((await store.addPhotos('meals-pic', [shot()], TODAY))?.celebrate).toBe(true)
  })

  it('day 65 not scheduled: meeting the target on the last scheduled day opens the celebration', async () => {
    // Tuesdays only, and today (a Tuesday) is day 63: day 65 is Thursday, so today is the last scheduled day.
    store.reset({ experiments: [meals({ scheduleDays: [2], startDate: addDays(TODAY, -62) })] })
    expect((await store.addPhotos('meals-pic', [shot(), shot()], TODAY))?.celebrate).toBe(false)
    expect((await store.addPhotos('meals-pic', [shot()], TODAY))?.celebrate).toBe(true)
  })

  it('the note rides along: saved with today, done follows the photos', async () => {
    await store.addPhotos('meals-pic', [shot(), shot(), shot()], TODAY)
    store.saveNote('meals-pic', 'Lunch at my desk.', TODAY)
    expect(ex().logs[TODAY]).toEqual({ done: true, note: 'Lunch at my desk.' })
  })
})

describe('photos: sync', () => {
  const loaded = { experiments: [], profile: { timezone: 'UTC', reminder_on: true, reminder_time: '20:00:00' } }

  it('offline: photos wait on the phone with their images, then upload with them', async () => {
    const { fake, backend } = fakeBackend({ loaded })
    await store.start(backend, fakeCache())
    const id = store.createExperiment({ title: 'Eat 3 meals a day', days: [0, 1, 2, 3, 4, 5, 6], where: '', why: '', tracking: 'picture', photoTarget: 3 }, TODAY)!
    fake.online = false
    await store.addPhotos(id, [shot(), shot()], TODAY)
    await settle()
    expect(store.getState().pending).toBe(3) // the experiment and two photos
    fake.online = true
    fake.loaded = { ...loaded, experiments: [] }
    await store.sync()
    expect(fake.uploads).toEqual([expect.objectContaining({ hasFiles: true }), expect.objectContaining({ hasFiles: true })])
    const photoOps = fake.sent.filter((o) => o.kind === 'photo')
    expect(photoOps[0]).toMatchObject({ row: { experiment_id: id, day: TODAY, added_on: TODAY, source: 'camera' } })
    expect((photoOps[0] as { row: { path: string } }).row.path).toMatch(new RegExp(`^u1/${id}/${TODAY}/.+\\.jpg$`))
  })

  it('after upload, the full-size view comes from the bucket, not the phone’s thumbnail', async () => {
    const { fake, backend } = fakeBackend({ loaded })
    await store.start(backend, fakeCache())
    const id = store.createExperiment({ title: 'Meals', days: [0, 1, 2, 3, 4, 5, 6], where: '', why: '', tracking: 'picture', photoTarget: 1 }, TODAY)!
    await store.addPhotos(id, [shot()], TODAY)
    await vi.waitFor(() => expect(fake.uploads).toHaveLength(1)) // sent by the write itself, no reload
    await settle()
    const photo = store.getState().experiments.find((e) => e.id === id)!.photos![0]
    expect(await store.photoUrl(photo, 'full')).toBe(`https://signed.example/${photo.path}`)
    expect(await store.photoUrl(photo, 'thumb')).toBe('blob:test') // the thumbnail stays on the phone
  })

  it('deleting a photo that never uploaded just drops the upload', async () => {
    const { fake, backend } = fakeBackend({ loaded })
    await store.start(backend, fakeCache())
    const id = store.createExperiment({ title: 'Meals', days: [0, 1, 2, 3, 4, 5, 6], where: '', why: '', tracking: 'picture', photoTarget: 1 }, TODAY)!
    fake.online = false
    await store.addPhotos(id, [shot()], TODAY)
    const photoId = store.getState().experiments.find((e) => e.id === id)!.photos![0].id
    store.deletePhoto(id, photoId)
    fake.online = true
    await store.sync()
    expect(fake.sent.map((o) => o.kind)).toEqual(['experiment'])
  })
})

describe('photos: the screens', () => {
  const fakeProcessed = (takenAt: string | null, hash: string): ProcessedPhoto => ({ full: new Blob(['f']), thumb: new Blob(['t']), bytes: 1, sha256: hash, takenAt })

  it('Home: the camera opens the picture page, which says how many photos and what to note; a photo ticks it', async () => {
    photoProcessor.current = async () => fakeProcessed(`${TODAY}T08:00:00`, `h-${++n}`)
    render(<App />)
    expect(screen.getByText(/Day 9\/65 · 0\/3 photos/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Take a photo: Eat 3 meals a day' }))
    expect(screen.getByText('3 more photos to take')).toBeInTheDocument()
    expect(screen.getByLabelText('What made today easier or harder?')).toBeInTheDocument()
    const input = screen.getByTestId('photo-input-camera') as HTMLInputElement
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
    })
    await waitFor(() => expect(screen.getByText('2 more photos to take')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText(/Day 9\/65 · 1\/3 photos/)).toBeInTheDocument()
  })

  describe('yesterday, until midnight', () => {
    const one = () => store.reset({ experiments: [meals({ photoTarget: 1 })] })
    const row = () => screen.queryByRole('button', { name: 'Add yesterday’s photo: Eat 3 meals a day' })
    const pick = (kind: 'camera' | 'library') =>
      act(async () => {
        fireEvent.change(screen.getByTestId(`photo-input-${kind}`), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
      })

    it('a photo and a note from the Yesterday row go on yesterday, not today', async () => {
      one()
      photoProcessor.current = async () => fakeProcessed(`${TODAY}T08:00:00`, `h-${++n}`)
      render(<App />)
      expect(screen.getByRole('region', { name: 'Yesterday' })).toHaveTextContent('Mon, Nov 9 · 0/1 photos')
      fireEvent.click(row()!)
      expect(screen.getByText(/Mon, Nov 9/)).toHaveTextContent('Mon, Nov 9 · yesterday')
      await pick('camera')
      await waitFor(() => expect(screen.getByText('Done for yesterday')).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText('What made yesterday easier or harder?'), { target: { value: 'Made it in bed.' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
      expect(row()).toBeNull()
      expect(ex().logs).toEqual({ '2026-11-09': { done: true, note: 'Made it in bed.' } })
      expect(ex().photos).toMatchObject([{ day: '2026-11-09', addedOn: TODAY }])
      expect(analyze(ex(), TODAY)).toMatchObject({ photosToday: 0, lateTotal: 1, allNotes: [{ day: '2026-11-09', late: true }] })
    })

    it.each([['taken this morning', `${TODAY}T07:00:00`], ['with no date', null]])('an upload %s goes on yesterday from there', async (_, takenAt) => {
      one()
      photoProcessor.current = async () => fakeProcessed(takenAt, `h-${++n}`)
      render(<App />)
      fireEvent.click(row()!)
      await pick('library')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save photo' })).toBeInTheDocument())
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save photo' }))
      })
      await waitFor(() => expect(screen.getByText('Done for yesterday')).toBeInTheDocument())
      expect(ex().photos).toMatchObject([{ day: '2026-11-09', addedOn: TODAY }])
    })

    it('the x logs a no with a note: the row goes, the day is missed, and photos can’t change it', async () => {
      one()
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Didn’t do it yesterday: Eat 3 meals a day' }))
      expect(screen.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'Add a note to log' })).toBeDisabled()
      fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Fell asleep.' } })
      fireEvent.click(screen.getByRole('button', { name: 'Log the miss' }))
      expect(screen.queryByRole('region', { name: 'Yesterday' })).toBeNull()
      expect(ex().logs['2026-11-09']).toEqual({ done: false, note: 'Fell asleep.', late: true, skipped: true })
      await store.addPhotos('meals-pic', [shot('2026-11-09')], TODAY)
      expect(analyze(ex(), TODAY).resolved.find((o) => o.day === '2026-11-09')?.status).toBe('missed')
    })

    it('Yes on that screen goes to the picture page for yesterday', () => {
      one()
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Didn’t do it yesterday: Eat 3 meals a day' }))
      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      expect(screen.getByRole('button', { name: 'Take a photo' })).toBeInTheDocument()
      expect(screen.getByText(/Mon, Nov 9/)).toHaveTextContent('yesterday')
      expect(ex().logs).toEqual({})
    })

    it('a no survives a reload; a note typed without the photo leaves the day open', () => {
      const load = (value: number | null) =>
        experimentFromRow({
          id: 'e', title: 'Meals', where_note: null, why_note: null, schedule_days: [0, 1, 2, 3, 4, 5, 6], tracking: 'picture', photo_target: 1, start_date: '2026-11-02', photos: [], decisions: null,
          logs: [{ day: '2026-11-09', done: false, note: 'x', value, logged_at: '2026-11-09T12:00:00Z' }],
        })
      expect(logToRow('e', '2026-11-09', false, 'x', SKIPPED).value).toBe(0)
      expect(canLogYesterday(load(SKIPPED), TODAY)).toBeNull()
      expect(canLogYesterday(load(null), TODAY)).toBe('2026-11-09')
    })

    it('if midnight passes first, the photo is kept, the day stays missed, and it says why', async () => {
      one()
      photoProcessor.current = async () => fakeProcessed(null, `h-${++n}`)
      render(<App />)
      fireEvent.click(row()!)
      vi.setSystemTime(new Date(2026, 10, 11, 0, 1))
      await pick('camera')
      await waitFor(() => expect(store.getState().problem?.message).toContain('past midnight'))
      expect(ex().photos).toMatchObject([{ day: '2026-11-09', addedOn: '2026-11-11' }])
      expect(analyze(ex(), '2026-11-11').resolved.find((o) => o.day === '2026-11-09')?.status).toBe('missed')
    })

    it('opening today’s page afterwards is for today again', () => {
      one()
      render(<App />)
      fireEvent.click(row()!)
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      fireEvent.click(screen.getByRole('button', { name: 'Take a photo: Eat 3 meals a day' }))
      expect(screen.getByText('Tue, Nov 10')).toBeInTheDocument()
    })
  })

  it('the picture page: Save note takes over the big button once today’s photos are in, and saves', async () => {
    photoProcessor.current = async () => fakeProcessed(`${TODAY}T08:00:00`, `h-${++n}`)
    await store.addPhotos('meals-pic', [shot(), shot()], TODAY)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Take a photo: Eat 3 meals a day' }))
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull() // 2 of 3: the camera is still the main thing
    expect(screen.getByRole('button', { name: 'Take a photo' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('What made today easier or harder?'), { target: { value: 'Lunch at my desk.' } })
    await act(async () => {
      fireEvent.change(screen.getByTestId('photo-input-camera'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save note' })).toBeInTheDocument())
    expect(screen.getByLabelText('What made today easier or harder?')).toHaveValue('Lunch at my desk.') // typing before the last photo isn't lost
    expect(screen.getByRole('button', { name: 'Take another photo' })).toBeEnabled()
    fireEvent.change(screen.getByLabelText('What made today easier or harder?'), { target: { value: 'Cooked all three.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(ex().logs[TODAY]).toEqual({ done: true, note: 'Cooked all three.' })
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull() // back on Home
  })

  it('the picture page: typing brings up Save note before the photos are in, and the day stays open', async () => {
    photoProcessor.current = async () => fakeProcessed(`${TODAY}T08:00:00`, `h-${++n}`)
    render(<App />)
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Take a photo: Eat 3 meals a day' }))
    const box = () => screen.getByLabelText('What made today easier or harder?')
    open()
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull()
    fireEvent.change(box(), { target: { value: 'Skipped the snack.' } })
    expect(screen.getByRole('button', { name: 'Save note' })).toBeInTheDocument()
    fireEvent.change(box(), { target: { value: '' } })
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull() // nothing to save
    fireEvent.change(box(), { target: { value: 'Skipped the snack.' } })
    // A photo saves the note on the way, so the camera is the big button again.
    await act(async () => {
      fireEvent.change(screen.getByTestId('photo-input-camera'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take a photo' })).toBeInTheDocument())
    expect(ex().logs[TODAY].note).toBe('Skipped the snack.')
    fireEvent.change(box(), { target: { value: 'Skipped the snack, ate late.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(ex().logs[TODAY].note).toBe('Skipped the snack, ate late.')
    expect(analyze(ex(), TODAY)).toMatchObject({ photosToday: 1, loggedToday: false, dueNow: true }) // not a miss, not done
    open() // still open on Home, with the note kept
    expect(box()).toHaveValue('Skipped the snack, ate late.')
  })

  it('New Experiment: Picture with 3 photos a day', () => {
    store.reset({ experiments: [] , firstRun: true })
    window.history.replaceState(null, '', '/?screen=create&firstRun=1')
    render(<App />)
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Eat 3 meals a day' } })
    fireEvent.click(screen.getByRole('button', { name: 'Picture' }))
    fireEvent.click(screen.getByRole('button', { name: 'More photos a day' }))
    fireEvent.click(screen.getByRole('button', { name: 'More photos a day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start experiment' }))
    expect(store.getState().experiments[0]).toMatchObject({ tracking: 'picture', photoTarget: 3, photos: [] })
  })

  it('review sheet: says what each day becomes before saving, and asks for a day for undated photos', () => {
    const onSave = vi.fn()
    const a = analyze(meals(), TODAY)
    render(
      <PhotoReview
        a={a}
        today={TODAY}
        picked={[
          { ...fakeProcessed(`${TODAY}T08:00:00`, 'a'), day: TODAY },
          { ...fakeProcessed('2026-11-09T19:00:00', 'b'), day: '2026-11-09' },
          { ...fakeProcessed(null, 'c'), day: null },
        ]}
        onCancel={() => {}}
        onSave={onSave}
      />,
    )
    const list = within(screen.getByRole('list', { name: 'Photos by day' }))
    // The undated photo goes on today unless another day is picked, so today counts it for now.
    expect(list.getByText(/Tue, Nov 10/).parentElement).toHaveTextContent('2 photos · 2/3 so far')
    expect(list.getByText(/Mon, Nov 9/).parentElement).toHaveTextContent('1 photo · 1/3 so far')
    expect(screen.getByText(/No date · 1 photo/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Day for photos with no date'), { target: { value: '2026-11-08' } })
    expect(list.getByText(/Tue, Nov 10/).parentElement).toHaveTextContent('1 photo · 1/3 so far')
    expect(screen.getByText('Sun, Nov 8 with these: stays missed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save photos' }))
    expect(onSave.mock.calls[0][0].map((p: { day: string }) => p.day)).toEqual([TODAY, '2026-11-09', '2026-11-08'])
  })

  it('Analysis: a grid of day collages; a missed day with photos shows its count in orange', async () => {
    await store.addPhotos('meals-pic', [shot('2026-11-08'), shot('2026-11-08')], TODAY) // late, so 8 Nov stays missed
    await store.addPhotos('meals-pic', [shot(), shot(), shot()], TODAY)
    window.history.replaceState(null, '', '/')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Eat 3 meals a day Day/ }))
    expect(screen.getByText('5 photos over 2 days')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sun, Nov 8, 2 photos, missed' })).toHaveTextContent('Nov 8 · 0/3')
    fireEvent.click(screen.getByRole('button', { name: 'Tue, Nov 10, 3 photos' }))
    expect(screen.getByText('Done · 3/3')).toBeInTheDocument()
    // Delete asks once, then deletes; the day recounts.
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete photo' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Tap again to delete this photo' }))
    expect(screen.getByText('2/3 so far')).toBeInTheDocument()
  })
})
