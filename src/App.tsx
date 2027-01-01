// Screen navigation. All data goes through src/store.ts; every number comes from src/lib/consistency.ts.
import { useEffect, useState } from 'react'
import { addDays, analyze, type DateKey } from './lib/consistency.ts'
import { seed, seedMore } from './lib/seed.ts'
import { currentDay, store, useStore, type NewPhoto } from './store.ts'
import { Analysis } from './screens/Analysis.tsx'
import { Celebrate } from './screens/Celebrate.tsx'
import { Create } from './screens/Create.tsx'
import { BLANK_ANSWERS, summarize } from './lib/decision.ts'
import { exportFileName } from './lib/exportData.ts'
import { shareFile } from './lib/share.ts'
import { Decide } from './screens/Decide.tsx'
import { Edit } from './screens/Edit.tsx'
import { Home } from './screens/Home.tsx'
import { Log } from './screens/Log.tsx'
import { PhotoDay } from './screens/PhotoDay.tsx'
import { PhotoLog } from './screens/PhotoLog.tsx'
import { PhotoReview, type PickedPhoto } from './screens/PhotoReview.tsx'
import { prepare } from './photos.tsx'
import { photoDay } from './lib/image.ts'
import { Notice } from './screens/Notice.tsx'
import { Setup } from './screens/Setup.tsx'
import { SignIn } from './screens/SignIn.tsx'
import { Welcome } from './screens/Welcome.tsx'
import { haptic } from './ui.tsx'

export type Screen = 'welcome' | 'setup' | 'home' | 'create' | 'log' | 'analysis' | 'celebrate' | 'decide' | 'photoday' | 'review' | 'edit'
const SCREENS: Screen[] = ['welcome', 'setup', 'home', 'create', 'log', 'analysis', 'celebrate', 'decide']

interface Nav {
  screen: Screen
  selectedId: string
  logReturn: 'home' | 'analysis'
  /** What was tapped on Home before opening Log: the x and the check open it with that answer picked. */
  logPreset: boolean | null
  /** Logging yesterday, in the grace period: its date, fixed when Log opens so midnight can't shift it. */
  logYesterday?: DateKey | null
  /** The day Log was opened for. Fixed then, so a log written across midnight stays on that day. */
  logDay?: DateKey | null
  /** The Home row text right after a log, e.g. "43% → 29%". */
  flash: { id: string; text: string } | null
  dialOpen: boolean
  /** Picture habits: the day open in the day view, and photos waiting on the review sheet. */
  photoDay: DateKey | null
  review: PickedPhoto[] | null
  /** Where the day view and review sheet go back to. */
  photoReturn: 'log' | 'analysis'
}

/** True when the URL asks for a start-screen link: the app then runs on seed data, in memory only. */
export function isDemoLink(search: string = window.location.search): boolean {
  const params = new URLSearchParams(search)
  return params.has('screen') || params.has('firstRun') || params.has('newUser')
}

/**
 * Start-screen links, as in the prototype's canvas: ?screen=home|welcome|setup|create|log|analysis|celebrate|decide,
 * plus &firstRun=1, &newUser=1, &dial=1, and &more=1 (every tracking type, with times of day; &id= picks one). Lets each canvas frame be opened directly to compare side by side.
 * These run in demo mode: seed data in memory, never sent to Supabase or saved on the device.
 */
function startFromUrl(today: DateKey): Nav {
  const params = new URLSearchParams(window.location.search)
  const asked = params.get('screen') as Screen | null
  const start: Screen = asked && SCREENS.includes(asked) ? asked : 'home'
  const nav: Nav = {
    screen: start,
    selectedId: 'meals',
    logReturn: 'home',
    logPreset: null,
    flash: null,
    dialOpen: params.get('dial') === '1',
    photoDay: null,
    review: null,
    photoReturn: 'log',
  }
  if (!isDemoLink()) return nav

  const firstRun = params.get('firstRun') === '1' || start === 'welcome' || start === 'setup'
  let experiments = firstRun ? [] : seed(today)
  if (!firstRun && params.get('newUser') === '1') experiments = experiments.filter((e) => e.id === 'meals')
  if (start === 'setup') {
    experiments = [{ id: 'first', title: 'Eat 3 meals a day', scheduleDays: [0, 1, 2, 3, 4, 5, 6], startDate: today, where: '', why: '', tracking: 'check', logs: {} }]
  }
  if (params.get('more') === '1') experiments = seedMore(today)
  store.reset({ experiments, firstRun })
  nav.selectedId =
    params.get('id') ?? (start === 'setup' ? 'first' : start === 'decide' || start === 'celebrate' ? 'stretch' : start === 'analysis' ? 'gym' : start === 'log' ? 'retainer' : 'meals')
  return nav
}

/** Today's date, kept current across midnight and when the app comes back to the foreground. */
function useToday(): DateKey {
  const [today, setToday] = useState(currentDay)
  useEffect(() => {
    const check = () => setToday((prev) => (currentDay() === prev ? prev : currentDay()))
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return today
}

export default function App() {
  const today = useToday()
  const { experiments, status, firstRun, offline } = useStore()
  const [nav, setNav] = useState<Nav>(() => startFromUrl(today))
  const go = (patch: Partial<Nav>) => setNav((n) => ({ ...n, ...patch }))

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [nav.screen])

  // Tapping the reminder while the app is open brings it to Home.
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'open-home') setNav((n) => ({ ...n, screen: 'home', dialOpen: false }))
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [])

  const selected = experiments.find((e) => e.id === nav.selectedId) ?? experiments[0]
  const sel = selected ? analyze(selected, today) : null

  const goHome = () => go({ screen: 'home', dialOpen: false })
  const openAnalysis = (id: string) => go({ screen: 'analysis', selectedId: id })
  const openDecide = (id: string) => go({ screen: 'decide', selectedId: id })
  const openLog = (id: string, ret: 'home' | 'analysis', preset: boolean | null = null, yesterday: DateKey | null = null) => {
    if (preset !== null) haptic(preset ? 'tap' : 'no')
    go({ screen: 'log', selectedId: id, logReturn: ret, logPreset: preset, logYesterday: yesterday, logDay: currentDay() })
  }
  /**
   * Picture habits: photos in. From the camera they go on today. From the library each goes on the day it
   * was taken, after the review sheet shows what that does to each day. On yesterday's page (the grace
   * period) both go on yesterday instead, unless the photo is from an older day.
   */
  const addPhotos = async (id: string, files: File[], mode: 'camera' | 'library', ret: Screen, yesterday: DateKey | null = null) => {
    const { ok, failed } = await prepare(files)
    if (failed) store.notify(`Couldn’t read ${failed === 1 ? 'one photo' : `${failed} photos`}. Try a JPEG or a photo from the camera.`)
    if (ok.length === 0) return
    if (mode === 'library') {
      const dayFor = (takenAt: string | null) => {
        const day = photoDay(takenAt, today)
        return yesterday && day === today ? yesterday : day
      }
      return go({ screen: 'review', selectedId: id, review: ok.map((p) => ({ ...p, day: dayFor(p.takenAt) })), photoReturn: ret === 'analysis' ? 'analysis' : 'log' })
    }
    await savePhotos(id, ok.map((p) => ({ ...p, day: yesterday ?? today, source: 'camera' as const })), ret, yesterday)
  }
  const savePhotos = async (id: string, photos: NewPhoto[], ret: Screen, yesterday: DateKey | null = null) => {
    // Read now, not when the page opened: midnight can pass while the photo is being taken.
    const now = currentDay()
    const result = await store.addPhotos(id, photos, now)
    if (!result) return
    if (yesterday && yesterday !== addDays(now, -1)) store.notify('It’s past midnight, so the photo is kept but that day doesn’t count.')
    if (result.skipped) store.notify(`${result.skipped === 1 ? 'That photo was' : `${result.skipped} photos were`} already added, so skipped.`)
    if (result.added) haptic(result.celebrate ? 'celebrate' : 'yes')
    go({ screen: result.celebrate ? 'celebrate' : ret, selectedId: id, flash: result.added && !yesterday ? { id, text: result.flash } : nav.flash, review: null })
  }

  /** `day` is the day Log was opened for. If midnight has passed since, it is saved as that day's grace log. */
  const writeLog = (id: string, day: DateKey, done: boolean, note: string, value: number | null, ret: 'home' | 'analysis') => {
    // Read now, not from state: midnight can pass while the note is being written.
    const now = currentDay()
    if (day !== now) {
      const late = store.logYesterday(id, day, done, now, note, value)
      if (late) haptic(late.celebrate ? 'celebrate' : done ? 'yes' : 'tap')
      store.notify(late ? 'It’s past midnight, so this was saved for yesterday.' : 'It’s past midnight, so that day can’t be changed any more.')
      // A yes on the last scheduled day still opens the celebration.
      if (late?.celebrate) return go({ screen: 'celebrate', selectedId: id, logDay: null })
      return go({ screen: ret, logDay: null })
    }
    const result = store.writeLog(id, done, note, day, value)
    if (!result) {
      store.notify('That day can’t be logged, so nothing was saved.')
      return go({ screen: ret })
    }
    haptic(result.celebrate ? 'celebrate' : done ? 'yes' : 'tap')
    go({
      screen: result.celebrate ? 'celebrate' : ret,
      selectedId: result.celebrate ? id : nav.selectedId,
      flash: { id, text: result.flash },
    })
  }

  const writeYesterday = (id: string, day: DateKey, done: boolean, note: string, value: number | null) => {
    const result = store.logYesterday(id, day, done, currentDay(), note, value)
    // Midnight can pass while the note is being written.
    if (result) haptic(result.celebrate ? 'celebrate' : done ? 'yes' : 'tap')
    else store.notify('It’s past midnight, so that day can’t be logged any more.')
    // A yes on the last scheduled day opens the celebration, also when it's logged the next day.
    if (result?.celebrate) go({ screen: 'celebrate', selectedId: id, logYesterday: null })
    else go({ screen: 'home', logYesterday: null })
  }

  if (status === 'unconfigured') {
    return (
      <div className="app">
        <Notice text="This build isn’t connected to Supabase. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild." />
      </div>
    )
  }
  if (status === 'loading') {
    return (
      <div className="app">
        <Notice text={offline ? 'Can’t reach your experiments right now. Trying again…' : 'Loading your experiments…'} />
      </div>
    )
  }
  if (status === 'signedOut') {
    return (
      <div className="app">
        <SignIn />
      </div>
    )
  }

  // Screens that need a selected experiment fall back to Home if there isn't one.
  const needsSel = ['log', 'analysis', 'celebrate', 'decide', 'setup', 'photoday', 'review', 'edit'].includes(nav.screen)
  // No experiments yet (and not partway through the first-run flow): show Welcome.
  const screen = experiments.length === 0 && !firstRun ? 'welcome' : needsSel && !sel ? 'home' : nav.screen

  switch (screen) {
    case 'welcome':
      return (
        <div className="app">
          <Welcome
            onStart={() => {
              store.setFirstRun(true)
              go({ screen: 'create' })
            }}
          />
        </div>
      )
    case 'setup':
      return (
        <div className="app">
          <Setup
            title={sel!.title}
            onFinish={() => {
              store.setFirstRun(false)
              goHome()
            }}
          />
        </div>
      )
    case 'create':
      return (
        <div className="app">
          <Create
            today={today}
            onBack={() => go({ screen: store.getState().firstRun ? 'welcome' : 'home' })}
            onCreated={(id) => go({ screen: store.getState().firstRun ? 'setup' : 'home', selectedId: id, flash: null })}
          />
        </div>
      )
    case 'log': {
      // The day Log was opened for, which stays put when midnight passes with the screen open.
      const logDay = nav.logDay ?? today
      const log = sel!.ex.logs[logDay]
      // The x on a picture habit's yesterday opens Log, to say no; everything else there is the photos.
      if (sel!.picture && !(nav.logYesterday && nav.logPreset === false)) {
        const id = sel!.ex.id
        const yesterday = nav.logYesterday ?? null
        const day = yesterday ?? today
        return (
          <div className="app">
            <PhotoLog
              key={`${id}-${day}`}
              a={yesterday ? analyze(sel!.ex, yesterday) : sel!}
              today={day}
              yesterday={!!yesterday}
              initialNote={sel!.ex.logs[day]?.note ?? ''}
              onPhotos={(files, mode) => addPhotos(id, files, mode, 'log', yesterday)}
              onOpenPhoto={() => go({ screen: 'photoday', photoDay: day, photoReturn: 'log' })}
              onNote={(note) => store.saveNote(id, note, day)}
              onBack={(note) => {
                store.saveNote(id, note, day)
                go({ screen: nav.logReturn })
              }}
              onSave={(note) => {
                haptic('yes')
                store.saveNote(id, note, day)
                go({ screen: nav.logReturn })
              }}
            />
          </div>
        )
      }
      if (nav.logYesterday) {
        // As of that day, so the day number, the strip and the preview are the ones for that day.
        const yesterday = nav.logYesterday
        return (
          <div className="app">
            <Log
              key={`${sel!.ex.id}-yesterday`}
              a={analyze(sel!.ex, yesterday)}
              today={yesterday}
              yesterday
              initialDone={nav.logPreset}
              initialNote=""
              onBack={goHome}
              onSubmit={(done, note, value) => writeYesterday(sel!.ex.id, yesterday, done, note, value)}
              onClear={() => {}}
              onPhotos={sel!.picture ? () => go({ logPreset: null }) : undefined}
            />
          </div>
        )
      }
      return (
        <div className="app">
          <Log
            key={sel!.ex.id}
            a={logDay === today ? sel! : analyze(sel!.ex, logDay)}
            today={logDay}
            yesterday={logDay !== today}
            initialDone={log ? log.done : nav.logPreset}
            initialNote={log?.note ?? ''}
            initialValue={log?.value ?? null}
            onBack={() => go({ screen: nav.logReturn })}
            onSubmit={(done, note, value) => writeLog(sel!.ex.id, logDay, done, note, value, nav.logReturn)}
            onClear={() => {
              if (logDay === currentDay()) store.clearLog(sel!.ex.id, logDay)
              else store.notify('It’s past midnight, so that day can’t be changed any more.')
              go({ screen: nav.logReturn, flash: null })
            }}
          />
        </div>
      )
    }
    case 'analysis':
      return (
        <div className="app">
          <Analysis
            key={sel!.ex.id}
            a={sel!}
            onBack={goHome}
            onLog={() => openLog(sel!.ex.id, 'analysis')}
            onDecide={() => openDecide(sel!.ex.id)}
            onEdit={() => go({ screen: 'edit' })}
            onOpenDay={(day) => go({ screen: 'photoday', photoDay: day, photoReturn: 'analysis' })}
            onEditNote={(day, note) => void store.editNote(sel!.ex.id, day, note)}
            today={today}
          />
        </div>
      )
    case 'edit': {
      const id = sel!.ex.id
      return (
        <div className="app">
          <Edit
            key={id}
            a={sel!}
            today={today}
            onBack={() => go({ screen: 'analysis' })}
            onSave={(edit) => {
              if (store.editExperiment(id, edit, today)) haptic('tap')
              go({ screen: 'analysis', flash: null })
            }}
            onRemove={() => {
              store.removeExperiment(id)
              go({ screen: 'home', flash: null })
            }}
          />
        </div>
      )
    }
    case 'photoday': {
      const id = sel!.ex.id
      return (
        <div className="app">
          <PhotoDay
            key={`${id}-${nav.photoDay}`}
            a={sel!}
            day={nav.photoDay ?? today}
            today={today}
            onBack={() => go({ screen: nav.photoReturn })}
            onDelete={(photoId) => store.deletePhoto(id, photoId)}
            onCamera={() => go({ screen: 'log', logReturn: nav.photoReturn === 'analysis' ? 'analysis' : nav.logReturn, logPreset: null, logYesterday: nav.photoDay && nav.photoDay !== today ? nav.photoDay : null })}
          />
        </div>
      )
    }
    case 'review': {
      const id = sel!.ex.id
      return (
        <div className="app">
          <PhotoReview
            key={id}
            a={sel!}
            today={today}
            startDay={nav.logYesterday ?? today}
            picked={nav.review ?? []}
            onCancel={() => go({ screen: nav.photoReturn, review: null })}
            onSave={(photos) => void savePhotos(id, photos.map((p) => ({ ...p, source: 'upload' as const })), nav.photoReturn, nav.logYesterday)}
          />
        </div>
      )
    }
    case 'celebrate':
      return (
        <div className="app">
          <Celebrate a={sel!} onClose={goHome} onReflect={() => openDecide(sel!.ex.id)} />
        </div>
      )
    case 'decide': {
      const ex = experiments.find((e) => e.id === sel!.ex.id)
      return (
        <div className="app">
          <Decide
            key={sel!.ex.id}
            a={sel!}
            initial={ex?.decision?.answers ?? BLANK_ANSWERS}
            onBack={goHome}
            onDecide={(outcome, answers) => {
              haptic('tap')
              store.decide(sel!.ex.id, outcome, answers, summarize(answers), today)
              goHome()
            }}
          />
        </div>
      )
    }
    default:
      return (
        <div className="app">
          <Home
            today={today}
            flash={nav.flash}
            dialStartsOpen={nav.dialOpen}
            onOpen={openAnalysis}
            onYes={(id) => openLog(id, 'home', true)}
            onNo={(id) => openLog(id, 'home', false)}
            onEdit={(id) => openLog(id, 'home')}
            onDecide={openDecide}
            onCreate={() => go({ screen: 'create' })}
            onExport={() => shareFile(exportFileName(today), store.exportJson())}
            onYesterday={(id, done) => openLog(id, 'home', done, addDays(today, -1))}
          />
        </div>
      )
  }
}
