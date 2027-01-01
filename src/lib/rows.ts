// Translation between the app's shapes and the Supabase tables (supabase/migrations/).
// Pure: no Supabase client, no clock.
import type { Reminder, StoredExperiment, StoredPhoto } from '../store.ts'
import { localDateKey, type DateKey, type PastSchedule, type Ramp, type TimeOfDay } from './consistency.ts'
import { summarize, type DecideAnswers } from './decision.ts'

export interface ExperimentRow {
  id: string
  user_id: string
  title: string
  where_note: string | null
  why_note: string | null
  schedule_days: number[]
  /** Schedules from before an edit changed the days, oldest first. */
  past_schedules: PastSchedule[]
  tracking: 'check' | 'picture' | 'metric'
  photo_target: number | null
  /** Metric habits: what is counted. */
  measure: string | null
  start_date: DateKey
  /** Migration 0005. Left out of writes until the database has the columns. */
  time_of_day?: TimeOfDay | null
  ramp?: Ramp | null
}

export interface PhotoRow {
  id: string
  experiment_id: string
  day: DateKey
  added_on: DateKey
  /** Local wall-clock time from EXIF, 'YYYY-MM-DDTHH:MM:SS', or null. */
  taken_at: string | null
  source: 'camera' | 'upload'
  path: string
  thumb_path: string
  bytes: number
  sha256: string
}

export interface LogRow {
  experiment_id: string
  day: DateKey
  done: boolean
  note: string | null
  /** Metric habits: the number for that day. */
  value: number | null
  /** Ombre habits: that day's target (migration 0005; left out until the database has it). */
  target?: number | null
  /** The phone's local day when the log was made (migration 0006; left out until the database has it). */
  logged_on?: DateKey
}

export interface DecisionRow {
  experiment_id: string
  outcome: 'keep' | 'drop'
  effort: string | null
  survive: string | null
  cost: string[] | null
  cost_note: string | null
  change: string | null
  decided_on: DateKey
}

export interface ProfileRow {
  id: string
  timezone: string
  reminder_on: boolean
  /** Postgres `time`: 'HH:MM:SS' when read back, 'HH:MM' is accepted on write. */
  reminder_time: string
  push_subscription: PushSubscriptionJSON | null
  /** The user's local day the last reminder went out; the server never sends twice in one day. */
  last_reminded_on: DateKey | null
}

/** What a load returns: experiments with their logs and decision embedded. */
export interface LoadedExperiment
  extends Omit<ExperimentRow, 'user_id' | 'photo_target' | 'past_schedules' | 'measure'>,
    Partial<Pick<ExperimentRow, 'past_schedules' | 'measure'>> {
  /** When the row was first written (set by the server, never sent back). */
  created_at?: string | null
  photo_target?: number | null
  /**
   * logged_on: the phone's day when the log was made, which shows a log made the next day. Rows from
   * before migration 0006 have none; for those, logged_at (when the server first got the row) stands in.
   */
  logs: (Omit<LogRow, 'experiment_id' | 'value' | 'logged_on'> & { value?: number | null; logged_at?: string | null; logged_on?: DateKey | null })[] | null
  photos?: Omit<PhotoRow, 'experiment_id'>[] | null
  /** PostgREST embeds a one-to-one table as an object, but may send an array. */
  decisions: DecisionRow | DecisionRow[] | null
}

export const DEFAULT_REMINDER: Reminder = { on: true, time: '20:00' }

const blankToNull = (s: string | undefined) => (s && s.trim() ? s.trim() : null)

/** `newColumns`: the database has migration 0005, so its columns can be sent. */
export function experimentToRow(ex: StoredExperiment, userId: string, newColumns = false): ExperimentRow {
  return {
    id: ex.id,
    user_id: userId,
    title: ex.title,
    where_note: blankToNull(ex.where),
    why_note: blankToNull(ex.why),
    schedule_days: [...ex.scheduleDays],
    past_schedules: (ex.pastSchedules ?? []).map((p) => ({ until: p.until, days: [...p.days] })),
    tracking: ex.tracking ?? 'check',
    photo_target: ex.tracking === 'picture' ? (ex.photoTarget ?? 1) : null,
    measure: blankToNull(ex.measure),
    start_date: ex.startDate,
    ...(newColumns ? { time_of_day: ex.timeOfDay ?? null, ramp: ex.ramp ?? null } : {}),
  }
}

/** `target`: undefined leaves the column out (the database doesn't have it yet). */
/**
 * Picture habits: `value` 0 on a log that isn't done means "no" was chosen (DayLog.skipped). They have no
 * number of their own, so the column is free, and a note typed before the photos leaves it null.
 */
export const SKIPPED = 0

/**
 * `loggedOn`: the phone's day as the log is made. Sent with the row so a log that waits in the offline
 * queue past midnight keeps the day it was really made on. Undefined leaves the column out.
 */
export function logToRow(experimentId: string, day: DateKey, done: boolean, note: string, value: number | null = null, target?: number | null, loggedOn?: DateKey): LogRow {
  return { experiment_id: experimentId, day, done, note: blankToNull(note), value, ...(target === undefined ? {} : { target }), ...(loggedOn === undefined ? {} : { logged_on: loggedOn }) }
}

/**
 * Whether a loaded log was made after its own day. The phone's own day decides when the row has one. An
 * older row has only the server's arrival time, read in the device's timezone.
 */
function loggedLate(l: { day: DateKey; logged_on?: DateKey | null; logged_at?: string | null }, timeZone: string): boolean {
  if (l.logged_on) return l.logged_on > l.day
  return !!l.logged_at && localDateKey(new Date(l.logged_at), timeZone) > l.day
}

/**
 * The day an experiment was created, for the 3-a-week limit. One started offline reaches the server
 * later, maybe the next week, but its day 1 is never before the day it was created, so the earlier wins.
 */
function createdDay(row: LoadedExperiment, timeZone: string): DateKey {
  const day = localDateKey(new Date(row.created_at!), timeZone)
  return row.start_date < day ? row.start_date : day
}

export function decisionToRow(experimentId: string, outcome: 'keep' | 'drop', answers: DecideAnswers, day: DateKey): DecisionRow {
  return {
    experiment_id: experimentId,
    outcome,
    effort: answers.effort,
    survive: answers.survive,
    cost: answers.cost.length ? [...answers.cost] : null,
    cost_note: blankToNull(answers.costNote),
    change: blankToNull(answers.change),
    // Sent explicitly: the column's default is the server's date, which may not be the user's.
    decided_on: day,
  }
}

/** `timeZone` turns the server's created_at into the user's local day (for the 3-a-week limit). */
export function experimentFromRow(row: LoadedExperiment, timeZone = 'UTC'): StoredExperiment {
  const logs: StoredExperiment['logs'] = {}
  for (const l of row.logs ?? []) {
    const late = loggedLate(l, timeZone)
    if (row.tracking === 'picture') {
      const skipped = !l.done && l.value !== null && l.value !== undefined && Number(l.value) === SKIPPED
      logs[l.day] = { done: l.done, note: l.note ?? '', ...(late ? { late: true } : {}), ...(skipped ? { skipped: true } : {}) }
      continue
    }
    logs[l.day] = { done: l.done, note: l.note ?? '', ...(late ? { late: true } : {}), ...(l.value === null || l.value === undefined ? {} : { value: Number(l.value) }), ...(l.target === null || l.target === undefined ? {} : { target: Number(l.target) }) }
  }
  const d = Array.isArray(row.decisions) ? (row.decisions[0] ?? null) : row.decisions
  let decision: StoredExperiment['decision'] = null
  if (d) {
    const answers: DecideAnswers = {
      effort: d.effort,
      survive: d.survive,
      cost: d.cost ?? [],
      costNote: d.cost_note ?? '',
      change: d.change ?? '',
    }
    decision = { outcome: d.outcome, date: d.decided_on, answers, summary: summarize(answers) }
  }
  return {
    id: row.id,
    title: row.title,
    scheduleDays: [...row.schedule_days],
    ...(row.past_schedules?.length ? { pastSchedules: row.past_schedules } : {}),
    startDate: row.start_date,
    ...(row.created_at ? { createdOn: createdDay(row, timeZone) } : {}),
    where: row.where_note ?? '',
    why: row.why_note ?? '',
    tracking: row.tracking,
    ...(row.measure ? { measure: row.measure } : {}),
    ...(row.ramp ? { ramp: row.ramp } : {}),
    ...(row.time_of_day ? { timeOfDay: row.time_of_day } : {}),
    ...(row.tracking === 'picture'
      ? { photoTarget: row.photo_target ?? 1, photos: (row.photos ?? []).map((p) => photoFromRow(p)).sort(byTaken) }
      : {}),
    logs,
    decision,
  }
}

export function reminderFromProfile(p: Pick<ProfileRow, 'reminder_on' | 'reminder_time'> | null): Reminder {
  if (!p) return DEFAULT_REMINDER
  return { on: p.reminder_on, time: p.reminder_time.slice(0, 5) }
}

export function photoToRow(experimentId: string, p: StoredPhoto): PhotoRow {
  return {
    id: p.id,
    experiment_id: experimentId,
    day: p.day,
    added_on: p.addedOn,
    taken_at: p.takenAt,
    source: p.source,
    path: p.path,
    thumb_path: p.thumbPath,
    bytes: p.bytes,
    sha256: p.sha256,
  }
}

export function photoFromRow(r: Omit<PhotoRow, 'experiment_id'>): StoredPhoto {
  return {
    id: r.id,
    day: r.day,
    addedOn: r.added_on,
    // Postgres returns 'YYYY-MM-DDTHH:MM:SS' for a timestamp without time zone.
    takenAt: r.taken_at ? r.taken_at.replace(' ', 'T').slice(0, 19) : null,
    source: r.source,
    path: r.path,
    thumbPath: r.thumb_path,
    bytes: r.bytes,
    sha256: r.sha256,
  }
}

/** Oldest first: by day, then by time taken (photos with no time last in their day). */
export function byTaken(a: StoredPhoto, b: StoredPhoto): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1
  return (a.takenAt ?? '9') < (b.takenAt ?? '9') ? -1 : (a.takenAt ?? '9') > (b.takenAt ?? '9') ? 1 : 0
}

/** Where a photo's files live in the bucket. The first folder must be the user's id (the storage policy). */
export function photoPaths(userId: string, experimentId: string, day: DateKey, photoId: string): { path: string; thumbPath: string } {
  const base = `${userId}/${experimentId}/${day}/${photoId}`
  return { path: `${base}.jpg`, thumbPath: `${base}_t.jpg` }
}

