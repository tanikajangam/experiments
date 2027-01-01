// What the store needs from the server and from the on-device cache. The real implementations are
// src/lib/supabaseBackend.ts and src/lib/idbCache.ts; tests pass fakes.
import type { Reminder, StoredExperiment } from '../store.ts'
import type { DateKey } from './consistency.ts'
import type { DecisionRow, ExperimentRow, LoadedExperiment, LogRow, PhotoRow, ProfileRow } from './rows.ts'
import type { AudioFormat, FieldsFor, VoiceForm } from './voice.ts'

/** One write, queued until the server has it. Every op is idempotent, so sending one twice is harmless. */
export type Op =
  /** Create an experiment, or save an edit to one (an upsert of the whole row). */
  | { kind: 'experiment'; row: ExperimentRow }
  /** Remove an experiment: delete its row (logs, photo rows and decision cascade), then its photo files. */
  | { kind: 'unexperiment'; id: string; paths: string[] }
  | { kind: 'log'; row: LogRow }
  | { kind: 'unlog'; experimentId: string; day: DateKey }
  | { kind: 'decision'; row: DecisionRow }
  | { kind: 'profile'; row: Partial<ProfileRow> & { id: string } }
  /** Upload the photo's two files (overwriting a half-finished earlier try), then upsert its row. */
  | { kind: 'photo'; row: PhotoRow }
  /** Delete the row, then the two files. */
  | { kind: 'unphoto'; id: string; paths: string[] }

/** A photo's image files: the 1600 px copy and the 320 px thumbnail, both JPEG. */
export interface PhotoFiles {
  full: Blob
  thumb: Blob
}

/**
 * Image files on the phone, kept apart from the snapshot (which is rewritten on every change): photos
 * waiting to upload, and thumbnails already seen, so they show offline.
 */
export interface PhotoBlobs {
  get(id: string): Promise<Partial<PhotoFiles> | null>
  put(id: string, files: Partial<PhotoFiles>): Promise<void>
  delete(id: string): Promise<void>
  clear(): Promise<void>
}

/** ok: written. retry: offline or a server hiccup, keep it queued. drop: the server will never accept it. */
export type SendResult = 'ok' | 'retry' | 'drop'

/**
 * user: signed in, token fresh. none: nobody is signed in on this device.
 * unknown: a stored session exists but couldn't be checked (usually offline), so keep using the cache.
 */
export type SessionState = { kind: 'user'; userId: string } | { kind: 'none' } | { kind: 'unknown' }

export interface Loaded {
  experiments: LoadedExperiment[]
  profile: Pick<ProfileRow, 'timezone' | 'reminder_on' | 'reminder_time'> | null
  /** The database has migration 0005 (time of day and Ombre). Until then the app hides both. */
  newColumns?: boolean
  /** The database has migration 0006 (`logs.logged_on`). Until then logs are sent without it. */
  loggedOn?: boolean
}

const COLUMNS = 'id, title, where_note, why_note, schedule_days, past_schedules, tracking, photo_target, measure, start_date, created_at'
const PHOTOS = 'photos(id, day, added_on, taken_at, source, path, thumb_path, bytes, sha256)'
const BEFORE_0005 = `${COLUMNS}, logs(day, done, note, value, logged_at), decisions(*), ${PHOTOS}`
const WITH_0005 = `${COLUMNS}, time_of_day, ramp, logs(day, done, note, value, target, logged_at), decisions(*), ${PHOTOS}`
const WITH_0006 = `${COLUMNS}, time_of_day, ramp, logs(day, done, note, value, target, logged_at, logged_on), decisions(*), ${PHOTOS}`

/**
 * Load the experiments, asking for the newest migration's columns first (0006, then 0005). A database
 * without them answers "undefined column" (42703): then ask again the older way, so the app works
 * before and after each one is run.
 */
export async function loadExperiments(
  query: (columns: string) => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
): Promise<Pick<Loaded, 'experiments' | 'newColumns' | 'loggedOn'> | null> {
  const newest = await query(WITH_0006)
  if (!newest.error) return { experiments: newest.data as LoadedExperiment[], newColumns: true, loggedOn: true }
  if (newest.error.code !== '42703') return null
  const first = await query(WITH_0005)
  if (!first.error) return { experiments: first.data as LoadedExperiment[], newColumns: true, loggedOn: false }
  if (first.error.code !== '42703') return null
  const old = await query(BEFORE_0005)
  return old.error ? null : { experiments: old.data as LoadedExperiment[], newColumns: false, loggedOn: false }
}

export type AuthResult = { ok: true } | { ok: false; message: string }

/** What voice gives back: the form's fields (only allowed values, null where nothing was said). */
export type VoiceResult<F extends VoiceForm> = { ok: true; transcript: string; fields: FieldsFor[F] } | { ok: false; message: string }

export interface Backend {
  session(): Promise<SessionState>
  /** Called when the server ends the session (for example, the refresh token was revoked). */
  onSignedOut(callback: () => void): void
  sendCode(email: string): Promise<AuthResult>
  verifyCode(email: string, code: string): Promise<{ ok: true; userId: string } | { ok: false; message: string }>
  /** Everything for this user, or null if it couldn't be loaded (offline, server error). */
  load(userId: string): Promise<Loaded | null>
  /** `files` is given for a 'photo' op. */
  send(op: Op, files?: PhotoFiles): Promise<SendResult>
  /** Short-lived signed URLs for photo files in the private bucket, by path. */
  photoUrls(paths: string[]): Promise<Record<string, string>>
  /** Audio (base64) to fields for one form, through the `transcribe` Edge Function. */
  transcribe<F extends VoiceForm>(form: F, audio: string, format: AudioFormat): Promise<VoiceResult<F>>
}

/** The last-loaded data plus writes not yet on the server, kept so the app opens offline. */
export interface Snapshot {
  userId: string
  experiments: StoredExperiment[]
  reminder: Reminder
  newColumns?: boolean
  loggedOn?: boolean
  queue: Op[]
}

export interface Cache {
  read(): Promise<Snapshot | null>
  write(snapshot: Snapshot): Promise<void>
  clear(): Promise<void>
}

/**
 * Whether a failed write is worth retrying. Status 0 is a network failure (supabase-js reports it that
 * way); 401 is an expired token; 408, 429 and 5xx are temporary. Any other 4xx is a rejection that
 * would fail forever and block the queue behind it, so it is dropped.
 */
export function classify(status: number, failed: boolean): SendResult {
  if (!failed) return 'ok'
  if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) return 'retry'
  return 'drop'
}
