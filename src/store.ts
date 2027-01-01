// The only module that reads or writes data. Screens call these functions, never storage directly.
//
// Every write changes the in-memory state at once (so the UI never waits), is saved to the on-device
// cache with a queue of pending server writes, and is sent to Supabase in order. If the phone is
// offline, the queue waits and is sent on the next open, when the connection comes back, or when the
// app returns to the foreground. A server load never replaces local data while writes are pending.
//
// Two modes: 'live' (started by main.tsx with Supabase and IndexedDB) and 'demo' (store.reset, used
// by tests and the ?screen= start links), which stays in memory and never touches the server or cache.
import { useSyncExternalStore } from 'react'
import type { Backend, Cache, Op, PhotoBlobs, PhotoFiles, VoiceResult } from './lib/backend.ts'
import {
  analyze,
  canLogYesterday,
  noteRequired,
  changeDays,
  changeRamp,
  newRamp,
  lastScheduledDay,
  localDateKey,
  logFlash,
  targetOn,
  validRamp,
  weeklyStarts,
  type DateKey,
  type Decision,
  type Experiment,
  type RampForm,
  type TimeOfDay,
  type Weekday,
} from './lib/consistency.ts'
import type { DecideAnswers } from './lib/decision.ts'
import type { AudioFormat, VoiceForm } from './lib/voice.ts'
import { buildExport } from './lib/exportData.ts'
import { DEFAULT_REMINDER, byTaken, decisionToRow, experimentFromRow, experimentToRow, logToRow, SKIPPED, photoPaths, photoToRow, reminderFromProfile } from './lib/rows.ts'

export type { DecideAnswers } from './lib/decision.ts'

export interface StoredDecision extends Decision {
  answers?: DecideAnswers
}

export interface StoredExperiment extends Experiment {
  decision?: StoredDecision | null
  photos?: StoredPhoto[]
}

/** A photo of a picture habit. The image files are on the phone (PhotoBlobs) and in the photos bucket. */
export interface StoredPhoto {
  id: string
  /** The day it counts for: the day it was taken, local time. */
  day: DateKey
  /** The local day it was added to the app. Only photos added on their own day count (no backfill). */
  addedOn: DateKey
  /** Local wall-clock time from EXIF, 'YYYY-MM-DDTHH:MM:SS', or null when unknown. */
  takenAt: string | null
  source: 'camera' | 'upload'
  path: string
  thumbPath: string
  bytes: number
  sha256: string
}

/** A photo ready to add: already resized, hashed and dated on the phone (src/lib/image.ts). */
export interface NewPhoto extends PhotoFiles {
  day: DateKey
  takenAt: string | null
  source: 'camera' | 'upload'
  bytes: number
  sha256: string
}

export interface Reminder {
  on: boolean
  /** 'HH:MM', 24-hour. */
  time: string
}

/**
 * loading: waiting for the first load (no offline copy yet). signedOut: show sign-in.
 * ready: show the app. unconfigured: the build has no Supabase settings.
 */
export type Status = 'loading' | 'signedOut' | 'ready' | 'unconfigured'

export interface AppState {
  status: Status
  experiments: StoredExperiment[]
  reminder: Reminder
  /** True until the first experiment and its reminder are set up. */
  firstRun: boolean
  /** The database can store time of day and Ombre (migration 0005). Until then the app hides both. */
  newColumns: boolean
  /** The database can store the day a log was made (migration 0006). Until then logs go without it. */
  loggedOn: boolean
  /** The last attempt to reach the server failed. */
  offline: boolean
  /** Changes made on this phone that the server doesn't have yet. */
  pending: number
  /** A write that failed while online (retry) or that the server refused (rejected), for the toast. */
  problem: SyncProblem | null
}

export interface SyncProblem {
  /** failed: a save failed while online (Retry). rejected: the server refused one. notice: just a message. */
  kind: 'failed' | 'rejected' | 'notice'
  message: string
}

export interface NewExperiment {
  title: string
  days: Weekday[]
  where: string
  why: string
  tracking: 'check' | 'picture' | 'metric'
  /** Picture habits: photos a day that make it done, 1–6. Fixed once the experiment starts. */
  photoTarget?: number
  /** Metric habits: the question asked on days it was done. */
  measure?: string
  /** Ombre: a Metric with a target that goes up. */
  ramp?: RampForm
  timeOfDay?: TimeOfDay | null
}

/** An edit to a running experiment. A check-in can become a Metric; nothing else about the tracking changes. */
export interface ExperimentEdit {
  title: string
  days: Weekday[]
  where: string
  why: string
  /** Start the 65 days again today. Otherwise every past day keeps its result, even when the days change. */
  startOver: boolean
  /** Turns a check-in into a Metric, or rewords a Metric's measure (its answer type stays). */
  measure?: string
  /** A Metric's rising target (Ombre): numbers to set it, null to take it off, left out to keep it. */
  ramp?: RampForm | null
  timeOfDay?: TimeOfDay | null
}

/** The number to keep with a log, and an Ombre's target: only for a Metric habit, and only on a day it was done. */
const keptValue = (ex: Experiment, day: DateKey, done: boolean, value: number | null) => {
  if (ex.tracking !== 'metric' || !done || value === null) return {}
  const target = targetOn(ex, day)
  return { value, ...(target === null ? {} : { target }) }
}
/** A log's target for the server: null clears it, undefined leaves it out while the column isn't there. */
const sentTarget = (target: number | null | undefined) => (state.newColumns ? (target ?? null) : undefined)
/** The day a log is made, for the server: left out while the column isn't there, or the write would be refused. */
const sentLoggedOn = (today: DateKey) => (state.loggedOn ? today : undefined)

export const sameDays = (a: Weekday[], b: Weekday[]) => [...a].sort().join(',') === [...b].sort().join(',')

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** Today in the user's timezone. The day changes at local midnight. */
export function currentDay(now: Date = new Date()): DateKey {
  return localDateKey(now, deviceTimeZone())
}

const INITIAL: AppState = { status: 'loading', experiments: [], reminder: DEFAULT_REMINDER, firstRun: false, newColumns: false, loggedOn: false, offline: false, pending: 0, problem: null }

let state: AppState = INITIAL
const listeners = new Set<() => void>()

let mode: 'demo' | 'live' = 'demo'
let backend: Backend | null = null
let cache: Cache | null = null
let photoBlobs: PhotoBlobs = memoryPhotoBlobs()
/** Signed URLs for photo files, by path, until shortly before they expire. */
const signedUrls = new Map<string, { url: string; until: number }>()
let userId: string | null = null
let queue: Op[] = []
/** Bumped on every local change, so a load that started before a change is thrown away. */
let version = 0
let flushing: Promise<void> | null = null
let flushAgain = false
/** The op being sent right now; it must not be changed while in flight. */
let inFlight: Op | null = null
let syncing: Promise<void> | null = null
let listening = false
let retryTimer: ReturnType<typeof setTimeout> | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
let retryAttempts = 0
/** A write was refused, so the screen may show something the server doesn't have: reload after sending. */
let reloadAfterFlush = false
const RETRY_MS = 8000
const PENDING_SIGN_IN = 'experiments.signin'

export interface PendingSignIn {
  email: string
  step: 'email' | 'code'
}

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

/** Ask for signed URLs in one request for everything asked for in the same moment (a grid of tiles). */
let urlBatch: { paths: Set<string>; done: Promise<Record<string, string>> } | null = null
function signedUrlBatch(path: string): Promise<string | undefined> {
  if (!urlBatch) {
    const paths = new Set<string>()
    const done = new Promise<Record<string, string>>((resolve) =>
      setTimeout(async () => {
        urlBatch = null
        const urls: Record<string, string> = backend ? await backend.photoUrls([...paths]).catch(() => ({})) : {}
        for (const [p, url] of Object.entries(urls)) signedUrls.set(p, { url, until: Date.now() + 50 * 60 * 1000 })
        resolve(urls)
      }, 0),
    )
    urlBatch = { paths, done }
  }
  urlBatch.paths.add(path)
  return urlBatch.done.then((urls) => urls[path])
}

/** Photo files in memory: for tests and the ?screen= preview links. */
function memoryPhotoBlobs(): PhotoBlobs {
  const m = new Map<string, Partial<PhotoFiles>>()
  return {
    get: async (id) => m.get(id) ?? null,
    put: async (id, files) => void m.set(id, { ...m.get(id), ...files }),
    delete: async (id) => void m.delete(id),
    clear: async () => m.clear(),
  }
}

/** Change the queue and keep the pending count on screen in step. */
function setQueue(q: Op[]) {
  queue = q
  if (state.pending !== q.length) set({ pending: q.length })
}

/** Retry sending with backoff while anything is waiting: 5 s, 10 s, 20 s… up to a minute. */
function scheduleRetry() {
  if (flushTimer || mode !== 'live') return
  const delay = Math.min(60_000, 5_000 * 2 ** retryAttempts)
  retryAttempts++
  flushTimer = setTimeout(() => {
    flushTimer = null
    if (queue.length > 0) void sync()
  }, delay)
}

function clearTimers() {
  if (flushTimer) clearTimeout(flushTimer)
  if (retryTimer) clearTimeout(retryTimer)
  flushTimer = retryTimer = null
  retryAttempts = 0
  reloadAfterFlush = false
}

function find(id: string): StoredExperiment | undefined {
  return state.experiments.find((e) => e.id === id)
}

function persist() {
  if (mode !== 'live' || !cache || !userId) return
  void cache.write({ userId, experiments: state.experiments, reminder: state.reminder, newColumns: state.newColumns, loggedOn: state.loggedOn, queue })
}

/** Apply a local change, then queue its server writes (live mode only). */
function commit(patch: Partial<AppState>, ops: (uid: string) => Op[]) {
  version++
  set(patch)
  if (mode !== 'live' || !userId) return
  for (const op of ops(userId)) setQueue(enqueue(queue, op))
  persist()
  void flush()
}

/**
 * Add an op to the queue. A profile change merges into a queued profile change that isn't being sent
 * yet, so dragging the reminder dial sends one write, not one per tick. (Profile writes don't depend on
 * the order of other writes, so merging into an earlier one is safe.)
 */
function enqueue(q: Op[], op: Op): Op[] {
  if (op.kind === 'profile') {
    let i = q.length - 1
    while (i >= 0 && (q[i].kind !== 'profile' || q[i] === inFlight)) i--
    if (i >= 0) {
      const prev = q[i] as Extract<Op, { kind: 'profile' }>
      return q.map((o, j) => (j === i ? { kind: 'profile', row: { ...prev.row, ...op.row } } : o))
    }
  }
  return [...q, op]
}

/**
 * Send queued writes in order. Stops at the first one that should be retried later. A flush asked for
 * while one is running makes it go round once more, so a write never waits on an attempt that started
 * before it was queued.
 */
function flush(): Promise<void> {
  if (flushing) {
    flushAgain = true
    return flushing
  }
  flushing = (async () => {
    do {
      flushAgain = false
      await flushOnce()
    } while (flushAgain)
  })().finally(() => {
    flushing = null
    if (reloadAfterFlush && queue.length === 0) {
      reloadAfterFlush = false
      setTimeout(() => void sync(), 0)
    }
  })
  return flushing
}

async function flushOnce() {
  const uid = userId
  if (!backend || !uid || queue.length === 0) return
  // Never send with a stale token: an anonymous write would be rejected and dropped.
  const s = await backend.session()
  if (s.kind !== 'user' || s.userId !== uid) {
    // Couldn't confirm the session (usually offline): keep the writes and try again later.
    if (s.kind === 'unknown') {
      set({ offline: true })
      scheduleRetry()
    }
    return
  }
  while (queue.length > 0 && userId === uid) {
    const op = queue[0]
    inFlight = op
    let files: PhotoFiles | undefined
    if (op.kind === 'photo') {
      const f = await photoBlobs.get(op.row.id)
      files = f?.full && f.thumb ? { full: f.full, thumb: f.thumb } : undefined
    }
    const result = await backend.send(op, files).finally(() => {
      inFlight = null
    })
    if (userId !== uid) return
    if (result === 'retry') {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false
      set({
        offline: true,
        // Offline is shown by the offline indicator; a failure while online gets the toast.
        ...(online ? { problem: { kind: 'failed' as const, message: 'Couldn’t save to the server. Your change is kept on this phone.' } } : {}),
      })
      scheduleRetry()
      return
    }
    if (result === 'drop') {
      console.error('The server rejected a change; it was not saved.', op.kind)
      reloadAfterFlush = true
      set({ problem: { kind: 'rejected', message: 'The server refused a change, so it wasn’t saved. Showing what the server has.' } })
    } else {
      retryAttempts = 0
      if (state.offline) set({ offline: false })
      // Uploaded: keep only the thumbnail on the phone, so the day still shows offline.
      if (op.kind === 'photo') void photoBlobs.get(op.row.id).then((f) => f?.thumb && photoBlobs.put(op.row.id, { thumb: f.thumb, full: undefined }))
    }
    setQueue(queue.filter((o) => o !== op))
    persist()
  }
  if (queue.length === 0 && state.problem?.kind === 'failed') set({ problem: null })
}

/** Switch to a signed-in account that has no offline copy here: wait for its first load. */
function adopt(id: string) {
  userId = id
  setQueue([])
  version++
  set({ status: 'loading', experiments: [], reminder: DEFAULT_REMINDER, firstRun: false })
}

async function signedOut() {
  userId = null
  setQueue([])
  version++
  set({ status: 'signedOut', experiments: [], reminder: DEFAULT_REMINDER, firstRun: false, offline: false })
  await cache?.clear()
  await photoBlobs.clear()
}

/** The load failed. With nothing to show yet, keep trying every few seconds. */
function loadFailed() {
  set({ offline: true })
  if (state.status === 'loading' && !retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null
      if (state.status === 'loading') void sync()
    }, RETRY_MS)
  }
}

/** Send pending writes, then (if none are left) load the server's copy. */
function sync(): Promise<void> {
  if (syncing) return syncing
  syncing = (async () => {
    if (mode !== 'live' || !backend) return
    if (!userId) {
      const s = await backend.session()
      if (s.kind === 'none') return signedOut()
      if (s.kind === 'unknown') return loadFailed()
      adopt(s.userId)
    }
    const uid = userId!
    await flush()
    if (queue.length > 0) return
    // Load only with a confirmed session for this user. Without one, supabase-js would ask as an
    // anonymous visitor, Row Level Security would answer with an empty list (not an error), and
    // that would wipe the offline copy.
    const s = await backend.session()
    if (s.kind === 'none') return signedOut()
    if (s.kind !== 'user' || s.userId !== uid) return loadFailed()
    const v = version
    const loaded = await backend.load(uid)
    if (!loaded) return loadFailed()
    // A change made during the load, or a different account, wins over what was loaded.
    if (v !== version || queue.length > 0 || userId !== uid || mode !== 'live') return
    set({
      status: 'ready',
      offline: false,
      experiments: loaded.experiments.map((r) => experimentFromRow(r, deviceTimeZone())),
      reminder: reminderFromProfile(loaded.profile),
      newColumns: loaded.newColumns ?? false,
      loggedOn: loaded.loggedOn ?? false,
    })
    persist()
    // The profile's timezone sets when the server's day ends (for reminders). Keep it on this device's.
    const timezone = deviceTimeZone()
    if (!loaded.profile || loaded.profile.timezone !== timezone) {
      setQueue([...queue, { kind: 'profile', row: { id: uid, timezone } }])
      persist()
      await flush()
    }
  })().finally(() => {
    syncing = null
  })
  return syncing
}

export const store = {
  getState: (): AppState => state,

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },

  /** Demo mode: replace the state in memory only (tests and the ?screen= start links). */
  reset(next: Partial<AppState>) {
    mode = 'demo'
    clearTimers()
    userId = null
    setQueue([])
    version++
    set({ ...INITIAL, status: 'ready', newColumns: true, loggedOn: true, ...next })
  },

  /** The build has no Supabase settings. */
  unconfigured() {
    mode = 'demo'
    set({ ...INITIAL, status: 'unconfigured' })
  },

  /**
   * Live mode. Shows the offline copy straight away if there is one, then checks the session and
   * syncs. Being offline never signs you out: only "no stored session" or the server ending it does.
   */
  async start(b: Backend, c: Cache, p: PhotoBlobs = memoryPhotoBlobs()) {
    mode = 'live'
    clearTimers()
    backend = b
    cache = c
    photoBlobs = p
    signedUrls.clear()
    userId = null
    setQueue([])
    version++
    set(INITIAL)
    b.onSignedOut(() => void signedOut())
    if (!listening && typeof window !== 'undefined') {
      listening = true
      window.addEventListener('online', () => void sync())
      window.addEventListener('offline', () => set({ offline: true }))
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void sync()
      })
    }
    const snap = await c.read()
    if (snap) {
      userId = snap.userId
      setQueue(snap.queue)
      set({ status: 'ready', experiments: snap.experiments, reminder: snap.reminder, newColumns: snap.newColumns ?? false, loggedOn: snap.loggedOn ?? false })
    }
    const s = await b.session()
    if (s.kind === 'none') return signedOut()
    if (s.kind === 'user' && s.userId !== userId) adopt(s.userId)
    await sync()
  },

  /** Try again now: on reconnect, and when the app comes back to the foreground. */
  sync,

  /** The toast's Retry: try sending and loading again straight away. */
  retry() {
    retryAttempts = 0
    set({ problem: null })
    return sync()
  },

  /** All experiments, logs and decisions on this phone (including changes not yet sent), as JSON. */
  exportJson(now: Date = new Date()): string {
    return JSON.stringify(buildExport(state, now), null, 2)
  },

  /** A plain message in the toast (e.g. a photo that couldn't be read). */
  notify(message: string) {
    set({ problem: { kind: 'notice', message } })
  },

  dismissProblem() {
    set({ problem: null })
  },

  /**
   * The email and step of a sign-in in progress. The user leaves for Mail to read the code and iOS
   * may reload the app meanwhile, so this brings them back to the code box, not to a second send.
   */
  pendingSignIn(): PendingSignIn {
    try {
      const raw = localStorage.getItem(PENDING_SIGN_IN)
      if (raw) {
        const p = JSON.parse(raw) as { email?: unknown; step?: unknown }
        if (typeof p.email === 'string') return { email: p.email, step: p.step === 'code' ? 'code' : 'email' }
      }
    } catch {
      // Storage unavailable: start fresh.
    }
    return { email: '', step: 'email' }
  },

  setPendingSignIn(p: PendingSignIn | null) {
    try {
      if (p) localStorage.setItem(PENDING_SIGN_IN, JSON.stringify(p))
      else localStorage.removeItem(PENDING_SIGN_IN)
    } catch {
      // Not critical.
    }
  },

  /** Voice: a recording (base64) to fields for one form. Needs the live app and a connection. */
  async transcribe<F extends VoiceForm>(form: F, audio: string, format: AudioFormat): Promise<VoiceResult<F>> {
    if (mode !== 'live' || !backend) return { ok: false, message: 'Voice works in the signed-in app, not on a ?screen= preview link.' }
    return backend.transcribe(form, audio, format)
  },

  async sendCode(email: string) {
    if (!backend) return { ok: false as const, message: 'Not connected.' }
    return backend.sendCode(email.trim())
  },

  async verifyCode(email: string, code: string) {
    if (!backend) return { ok: false as const, message: 'Not connected.' }
    const result = await backend.verifyCode(email.trim(), code.replace(/\D/g, ''))
    if (!result.ok) return result
    store.setPendingSignIn(null)
    adopt(result.userId)
    void sync()
    return { ok: true as const }
  },

  /**
   * Log today for one experiment. Only today can be logged, so a late log never turns a past
   * missed day into done. Returns the Home row text ("43% → 29%") and whether this was a yes
   * on the last scheduled day (which opens the celebration), or null if nothing was written. That
   * day's own log can be changed the same day until the decision is made (`finalOpen`).
   */
  writeLog(id: string, done: boolean, note: string, today: DateKey, value: number | null = null): { flash: string; celebrate: boolean } | null {
    const ex = find(id)
    if (!ex) return null
    const before = analyze(ex, today)
    if (!before.dueToday || (before.complete && !before.finalOpen)) return null
    const after: StoredExperiment = { ...ex, logs: { ...ex.logs, [today]: { done, note, ...keptValue(ex, today, done, value) } } }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? after : e)) }, () => [
      { kind: 'log', row: logToRow(id, today, done, note, after.logs[today].value, sentTarget(after.logs[today].target), sentLoggedOn(today)) },
    ])
    // Changing a last-day yes (its note, say) doesn't open the celebration a second time.
    return { flash: logFlash(before, analyze(after, today)), celebrate: done && lastScheduledDay(ex) === today && !ex.logs[today]?.done }
  },

  /**
   * The grace period: log yesterday, any time today, if it was left blank. Marked as logged late.
   * `day` is the day the Log screen was opened for: if midnight has passed since, it's no longer
   * yesterday and nothing is saved. Returns the Home row text and whether this was a yes on the last scheduled day
   * (which opens the celebration, as in writeLog), or null if that day can't be logged.
   */
  logYesterday(id: string, day: DateKey, done: boolean, today: DateKey, note = '', value: number | null = null): { flash: string; celebrate: boolean } | null {
    const ex = find(id)
    if (!ex || canLogYesterday(ex, today) !== day) return null
    // A picture habit's yes is its photos, so only a "no" is logged here.
    const skipped = ex.tracking === 'picture'
    if (skipped && done) return null
    const before = analyze(ex, today)
    const after: StoredExperiment = { ...ex, logs: { ...ex.logs, [day]: { done, note, late: true, ...(skipped ? { skipped } : {}), ...keptValue(ex, day, done, value) } } }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? after : e)) }, () => [{ kind: 'log', row: logToRow(id, day, done, note, skipped ? SKIPPED : after.logs[day].value, sentTarget(after.logs[day].target), sentLoggedOn(today)) }])
    return { flash: logFlash(before, analyze(after, today)), celebrate: done && lastScheduledDay(ex) === day }
  },

  /**
   * Change the words of a note on a day that already has a log, today or earlier. Only the note changes:
   * done or missed, the number, the target and the "logged next day" mark stay as they were, so no score
   * moves. Refused after the decision, on a day with no log, and when it would empty a note the log needs.
   */
  editNote(id: string, day: DateKey, note: string): boolean {
    const ex = find(id)
    const log = ex?.logs[day]
    if (!ex || !log || ex.decision) return false
    const text = note.trim()
    if (text === (log.note ?? '').trim()) return false
    if (!text && noteRequired(ex, day)) return false
    const after: StoredExperiment = { ...ex, logs: { ...ex.logs, [day]: { ...log, note: text } } }
    // The whole row is sent again, so everything but the note is passed back as it was. (A picture
    // habit's "no" is its value; its other notes have none.)
    const value = ex.tracking === 'picture' ? (log.skipped ? SKIPPED : null) : (log.value ?? null)
    commit({ experiments: state.experiments.map((e) => (e.id === id ? after : e)) }, () => [{ kind: 'log', row: logToRow(id, day, log.done, text, value, sentTarget(log.target)) }])
    return true
  },

  /** Remove today's log, while the trial is still running, or on the last scheduled day until the decision. */
  clearLog(id: string, today: DateKey) {
    const ex = find(id)
    if (!ex || !ex.logs[today]) return
    const a = analyze(ex, today)
    if (a.complete && !a.finalOpen) return
    const logs = { ...ex.logs }
    delete logs[today]
    commit({ experiments: state.experiments.map((e) => (e.id === id ? { ...e, logs } : e)) }, () => [
      { kind: 'unlog', experimentId: id, day: today },
    ])
  },

  /** Start a new experiment today. Returns its id, or null if invalid or 3 have started this week. */
  createExperiment(form: NewExperiment, today: DateKey): string | null {
    const title = form.title.trim()
    if (!title || form.days.length === 0) return null
    const measure = form.tracking === 'metric' ? form.measure?.trim() : ''
    if (form.tracking === 'metric' && !measure) return null
    const ramp = measure ? form.ramp : undefined
    if (ramp && !validRamp(ramp)) return null
    if (weeklyStarts(state.experiments, today).limitReached) return null
    const id = crypto.randomUUID()
    const ex: StoredExperiment = {
      id,
      title,
      scheduleDays: [...form.days],
      startDate: today,
      createdOn: today,
      where: form.where.trim(),
      why: form.why.trim(),
      tracking: form.tracking,
      ...(form.tracking === 'picture' ? { photoTarget: Math.min(6, Math.max(1, Math.round(form.photoTarget ?? 1))), photos: [] } : {}),
      ...(measure ? { measure } : {}),
      ...(ramp ? { ramp: newRamp(ramp, today) } : {}),
      ...(form.timeOfDay ? { timeOfDay: form.timeOfDay } : {}),
      logs: {},
    }
    commit({ experiments: [...state.experiments, ex] }, (uid) => [{ kind: 'experiment', row: experimentToRow(ex, uid, state.newColumns) }])
    return id
  },

  /**
   * Change a running experiment's title, days, where or why, or turn a check-in into a Metric. All of it
   * keeps the history: after new days, past days are still judged by the days planned at the time
   * (changeDays). Starting over is a choice, and only moves day 1 to today: earlier logs and photos
   * stay saved but no longer count, today's log is kept, and it doesn't use one of the week's 3 starts.
   * Not allowed once the decision is made. Returns what happened, or null if nothing was saved.
   */
  editExperiment(id: string, edit: ExperimentEdit, today: DateKey): 'saved' | 'restarted' | null {
    const ex = find(id)
    const title = edit.title.trim()
    if (!ex || ex.decision || !title || edit.days.length === 0) return null
    const restart = edit.startOver
    const measure = ex.tracking === 'picture' ? '' : edit.measure?.trim()
    if (edit.ramp && !validRamp(edit.ramp)) return null
    const metric = ex.tracking === 'metric' || !!measure
    // Starting over: the ramp starts over too, from the number given (or its first one).
    const ramp = !metric
      ? undefined
      : edit.ramp === null
        ? null
        : restart
          ? edit.ramp || ex.ramp
            ? newRamp(edit.ramp ?? ex.ramp!, today)
            : undefined
          : edit.ramp
            ? changeRamp(ex, edit.ramp, today)
            : undefined
    const next: StoredExperiment = {
      ...ex,
      title,
      ...(ramp === undefined ? {} : { ramp }),
      ...(edit.timeOfDay === undefined ? {} : { timeOfDay: edit.timeOfDay }),
      ...(restart
        ? { scheduleDays: [...edit.days], pastSchedules: [] }
        : // A finished trial keeps its days: new ones could add a due day before day 65 and reopen it.
          sameDays(edit.days, ex.scheduleDays) || analyze(ex, today).complete
          ? {}
          : changeDays(ex, edit.days, today)),
      ...(measure ? { tracking: 'metric' as const, measure } : {}),
      where: edit.where.trim(),
      why: edit.why.trim(),
      ...(restart ? { startDate: today, createdOn: ex.createdOn ?? ex.startDate } : {}),
    }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? next : e)) }, (uid) => [{ kind: 'experiment', row: experimentToRow(next, uid, state.newColumns) }])
    return restart ? 'restarted' : 'saved'
  },

  /** Remove an experiment for good, with its logs, photos and decision. */
  removeExperiment(id: string) {
    const ex = find(id)
    if (!ex) return
    const photos = ex.photos ?? []
    for (const p of photos) {
      void photoBlobs.delete(p.id)
      signedUrls.delete(p.path)
      signedUrls.delete(p.thumbPath)
    }
    // Uploads still waiting would find their image gone; the experiment is going anyway.
    if (mode === 'live') setQueue(queue.filter((o) => !(o.kind === 'photo' && o.row.experiment_id === id && o !== inFlight)))
    commit({ experiments: state.experiments.filter((e) => e.id !== id) }, () => [
      { kind: 'unexperiment', id, paths: photos.flatMap((p) => [p.path, p.thumbPath]) },
    ])
  },

  /**
   * Add photos to a picture habit. Each counts for the day it was taken, and only if added that same
   * day (so a late upload never rewrites a missed day). The same photo twice is skipped. Nothing can be
   * added once the decision is made. Returns how many were added and skipped, the Home row text, and
   * whether this met the target on the last scheduled day (which opens the celebration).
   */
  async addPhotos(id: string, photos: NewPhoto[], today: DateKey): Promise<{ added: number; skipped: number; flash: string; celebrate: boolean } | null> {
    const ex = find(id)
    if (!ex || ex.tracking !== 'picture' || ex.decision) return null
    const seen = new Set((ex.photos ?? []).map((p) => p.sha256))
    const fresh: { stored: StoredPhoto; files: PhotoFiles }[] = []
    for (const p of photos) {
      if (seen.has(p.sha256)) continue
      seen.add(p.sha256)
      const photoId = crypto.randomUUID()
      const paths = photoPaths(userId ?? 'demo', id, p.day, photoId)
      fresh.push({
        stored: { id: photoId, day: p.day, addedOn: today, takenAt: p.takenAt, source: p.source, ...paths, bytes: p.bytes, sha256: p.sha256 },
        files: { full: p.full, thumb: p.thumb },
      })
    }
    // Files first, so a queued upload always finds its image, even after the app is closed.
    await Promise.all(fresh.map((f) => photoBlobs.put(f.stored.id, f.files)))
    const current = find(id)
    if (!current || current.decision) return null
    const before = analyze(current, today)
    const after: StoredExperiment = { ...current, photos: [...(current.photos ?? []), ...fresh.map((f) => f.stored)].sort(byTaken) }
    const a = analyze(after, today)
    if (fresh.length > 0) {
      commit({ experiments: state.experiments.map((e) => (e.id === id ? after : e)) }, () =>
        fresh.map((f) => ({ kind: 'photo' as const, row: photoToRow(id, f.stored) })),
      )
    }
    return {
      added: fresh.length,
      skipped: photos.length - fresh.length,
      flash: a.loggedToday && !before.loggedToday ? logFlash(before, a) : `${a.photosToday}/${a.photoTarget}`,
      celebrate: !before.complete && a.complete && lastScheduledDay(current) === today && a.loggedToday,
    }
  },

  /**
   * Delete a photo. The day is recounted, so deleting below the target on a past day makes it a miss
   * again. Not allowed once the decision is made.
   */
  deletePhoto(id: string, photoId: string) {
    const ex = find(id)
    const photo = ex?.photos?.find((p) => p.id === photoId)
    if (!ex || !photo || ex.decision) return
    void photoBlobs.delete(photoId)
    signedUrls.delete(photo.path)
    signedUrls.delete(photo.thumbPath)
    const next: StoredExperiment = { ...ex, photos: (ex.photos ?? []).filter((p) => p.id !== photoId) }
    // Never uploaded? Then just drop the queued upload.
    const queued = queue.find((o) => o.kind === 'photo' && o.row.id === photoId && o !== inFlight)
    if (queued) {
      version++
      set({ experiments: state.experiments.map((e) => (e.id === id ? next : e)) })
      setQueue(queue.filter((o) => o !== queued))
      persist()
      return
    }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? next : e)) }, () => [
      { kind: 'unphoto', id: photoId, paths: [photo.path, photo.thumbPath] },
    ])
  },

  /** Picture habits: today's note. The photos decide done or missed; the note rides along. */
  saveNote(id: string, note: string, day: DateKey) {
    const ex = find(id)
    if (!ex || ex.tracking !== 'picture' || ex.decision || ex.logs[day]?.skipped) return
    const a = analyze(ex, day)
    if (!a.dueToday || (ex.logs[day]?.note ?? '') === note.trim()) return
    const done = a.loggedToday
    const logs = { ...ex.logs, [day]: { done, note: note.trim() } }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? { ...e, logs } : e)) }, () => [
      { kind: 'log', row: logToRow(id, day, done, note) },
    ])
  },

  /** A photo's image as a URL to show: from the phone if it's here, else a signed URL from the bucket. */
  async photoUrl(photo: StoredPhoto, size: 'thumb' | 'full'): Promise<string | null> {
    const local = await photoBlobs.get(photo.id)
    // Thumbnail: the phone's copy if there is one (it's kept after upload, so days show offline).
    if (size === 'thumb' && (local?.thumb ?? local?.full)) return URL.createObjectURL((local!.thumb ?? local!.full)!)
    // Full size: the phone's full copy only exists until it uploads; after that, the bucket's.
    if (size === 'full' && local?.full) return URL.createObjectURL(local.full)
    const path = size === 'thumb' ? photo.thumbPath : photo.path
    const cached = signedUrls.get(path)
    if (cached && cached.until > Date.now()) return cached.url
    const url = mode === 'live' && backend ? await signedUrlBatch(path) : undefined
    if (url) return url
    // Offline or no server: a full-size view falls back to the thumbnail rather than nothing.
    if (size === 'full' && local?.thumb) return URL.createObjectURL(local.thumb)
    return null
  },

  /** Keep a thumbnail on the phone once it's been seen, so the day still shows offline. */
  rememberThumb(photoId: string, thumb: Blob) {
    void photoBlobs.put(photoId, { thumb })
  },

  /** Keep or drop at the end of the trial. After this, tracking stops. */
  decide(id: string, outcome: 'keep' | 'drop', answers: DecideAnswers, summary: string, today: DateKey) {
    const ex = find(id)
    if (!ex || !analyze(ex, today).complete) return
    const decision: StoredDecision = { outcome, answers, summary, date: today }
    commit({ experiments: state.experiments.map((e) => (e.id === id ? { ...e, decision } : e)) }, () => [
      { kind: 'decision', row: decisionToRow(id, outcome, answers, today) },
    ])
  },

  setReminder(reminder: Reminder) {
    const before = state.reminder
    if (reminder.on === before.on && reminder.time === before.time) return
    // A new time (or turning it back on) clears "already reminded today", so the new time still fires today.
    const rearm = reminder.time !== before.time || (reminder.on && !before.on)
    commit({ reminder }, (uid) => [
      {
        kind: 'profile',
        row: { id: uid, reminder_on: reminder.on, reminder_time: reminder.time, ...(rearm ? { last_reminded_on: null } : {}) },
      },
    ])
  },

  /** Save this device's push subscription (or null when it's gone), so the server can send the reminder. */
  setPushSubscription(subscription: PushSubscriptionJSON | null) {
    commit({}, (uid) => [{ kind: 'profile', row: { id: uid, push_subscription: subscription } }])
  },

  setFirstRun(firstRun: boolean) {
    set({ firstRun })
  },
}

export function useStore(): AppState {
  return useSyncExternalStore(store.subscribe, store.getState)
}
