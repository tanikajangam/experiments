// All the maths for experiments, ported from the logic class in design/prototype.dc.html.
//
// Rules (see CLAUDE.md):
// - No React, no Supabase, and no clock: every function takes `today` as an argument.
// - Days are plain 'YYYY-MM-DD' strings in the user's own timezone. Date arithmetic runs
//   in UTC on those strings, so results never depend on the device's timezone or on
//   daylight-saving changes.

/** A calendar day, 'YYYY-MM-DD', in the user's local timezone. */
export type DateKey = string

/** 0 = Sunday … 6 = Saturday. */
export type Weekday = number

export type DayStatus = 'done' | 'missed' | 'pending'
export type Tier = 'new' | 'inconsistent' | 'semi' | 'mature'

export interface DayLog {
  done: boolean
  note?: string
  /** Logged the next day, in the grace period (see canLogYesterday). */
  late?: boolean
  /** Metric habits: the number for that day, when it was done. Never changes the score. */
  value?: number | null
  /** Ombre habits: the target when the day was logged. Kept, so later changes never touch a past day. */
  target?: number | null
  /** Picture habits: a "no" that was chosen. A note typed before the photos are in is also not done, but the day is still open. */
  skipped?: boolean
}

/** The parts of the day an experiment can belong to. None = any time. */
export type TimeOfDay = 'morning' | 'afternoon' | 'evening'

/** Ombre: a Metric whose target moves by `step` after every `every` days at target, up or down. */
export interface Ramp {
  start: number
  /** Always a size, never negative: stopping below the start is what makes it go down (goesDown). */
  step: number
  /** Days at target before it moves. */
  every: number
  /** Where it stops. Null = no limit (only from before Dec 28; the form now always asks). */
  max: number | null
  /** Which way it was going, for when the start has been moved to the stop (an edit at the goal). */
  down?: boolean
  /** The first day this ramp applies; days before it have no target from it. */
  from: DateKey
}

/** Days of the week that applied before an edit changed them, up to and including `until`. */
export interface PastSchedule {
  until: DateKey
  days: Weekday[]
}

export interface Decision {
  outcome: 'keep' | 'drop'
  date: DateKey
  summary?: string
}

/** A photo, as far as the maths cares: the day it was taken and the day it was added to the app. */
export interface PhotoMark {
  day: DateKey
  addedOn: DateKey
}

export interface Experiment {
  id: string
  title: string
  /** Days of the week it is due now, 0 = Sunday. */
  scheduleDays: Weekday[]
  /** Earlier schedules, oldest first, so past days are still judged by the days planned at the time. */
  pastSchedules?: PastSchedule[]
  /** Day 1 of the trial. Starting over (an edit) moves this to that day. */
  startDate: DateKey
  /** The day the experiment was first created. Starting over doesn't change it. Missing on old copies. */
  createdOn?: DateKey
  where?: string
  why?: string
  tracking?: 'check' | 'picture' | 'metric'
  /** Metric habits: what is measured. */
  measure?: string
  /** Ombre habits (a Metric with a moving target). */
  ramp?: Ramp | null
  /** When in the day it happens, to group Home. Missing = any time. */
  timeOfDay?: TimeOfDay | null
  /** Picture habits: photos per scheduled day that make it done (1–6). Set once, at the start. */
  photoTarget?: number
  /** Picture habits: the photos. */
  photos?: PhotoMark[]
  logs: Record<DateKey, DayLog>
  decision?: Decision | null
}

/** Every trial lasts 65 days. */
export const TRIAL_DAYS = 65
/** The sliding window: the last 7 resolved scheduled days. */
export const WINDOW = 7
/** At most 3 new experiments may start per calendar week (Monday start). Starting one over isn't new. */
export const WEEKLY_START_LIMIT = 3

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function toUtcMs(day: DateKey): number {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtcMs(ms: number): DateKey {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(day: DateKey, n: number): DateKey {
  return fromUtcMs(toUtcMs(day) + n * DAY_MS)
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: DateKey, b: DateKey): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS)
}

export function weekday(day: DateKey): Weekday {
  return new Date(toUtcMs(day)).getUTCDay()
}

export function dayOfMonth(day: DateKey): number {
  return Number(day.slice(8, 10))
}

/** The Monday on or before `day`. */
export function weekStart(day: DateKey): DateKey {
  return addDays(day, -((weekday(day) + 6) % 7))
}

/**
 * The local calendar day that `instant` falls on in `timeZone` (an IANA name such as
 * 'America/New_York', from profiles.timezone). This is the 12 am cutoff: the day changes
 * at local midnight.
 */
export function localDateKey(instant: Date, timeZone: string): DateKey {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)
  const get = (type: string) => parts.find((p) => p.type === type)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** 'Tue, Nov 10' */
export function formatDay(day: DateKey): string {
  return `${DAY_NAMES[weekday(day)]}, ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${dayOfMonth(day)}`
}

/** 'Tuesday, Nov 10' */
export function formatDayLong(day: DateKey): string {
  return `${DAY_NAMES_LONG[weekday(day)]}, ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${dayOfMonth(day)}`
}

/** 'Nov 10' */
export function formatDayShort(day: DateKey): string {
  return `${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${dayOfMonth(day)}`
}

// ---------------------------------------------------------------------------
// Schedule and status
// ---------------------------------------------------------------------------

/** Day 65 of the trial. */
export function lastDay(ex: Experiment): DateKey {
  return addDays(ex.startDate, TRIAL_DAYS - 1)
}

/**
 * The last scheduled day of the trial: the last day on or before day 65 that is due, by the schedule
 * that applied then. Day 65 itself when it's a scheduled day (or when no day is). This is the day whose
 * yes opens the celebration: a Mon and Thu habit whose day 65 is a Wednesday ends on the Monday.
 */
export function lastScheduledDay(ex: Experiment): DateKey {
  const last = lastDay(ex)
  for (let d = last; d >= ex.startDate; d = addDays(d, -1)) {
    if (isDue(ex, d)) return d
  }
  return last
}

/** The days of the week that applied on `day`: an earlier schedule if it was still running, else today's. */
export function scheduleOn(ex: Pick<Experiment, 'scheduleDays' | 'pastSchedules'>, day: DateKey): Weekday[] {
  return ex.pastSchedules?.find((p) => day <= p.until)?.days ?? ex.scheduleDays
}

export function isDue(ex: Pick<Experiment, 'scheduleDays' | 'pastSchedules'>, day: DateKey): boolean {
  return scheduleOn(ex, day).includes(weekday(day))
}

/** The first day new schedule days apply: today, or tomorrow once today is logged (a logged day stays). */
export function newDaysStart(ex: Experiment, today: DateKey): DateKey {
  return dayLog(ex, today) ? addDays(today, 1) : today
}

/**
 * Change the days of the week and keep the history: days before newDaysStart() are still judged by the
 * schedule that applied then, so no past result changes.
 */
export function changeDays(ex: Experiment, days: Weekday[], today: DateKey): Pick<Experiment, 'scheduleDays' | 'pastSchedules'> {
  const until = addDays(newDaysStart(ex, today), -1)
  const past = ex.pastSchedules ?? []
  // Changed twice before the first change took effect, or on day 1: there is nothing more to remember.
  const covered = until < ex.startDate || past.some((p) => p.until >= until)
  return { scheduleDays: [...days], pastSchedules: covered ? past : [...past, { until, days: [...ex.scheduleDays] }] }
}

/** Scheduled days from day 1 up to today (or day 65, whichever comes first), oldest first. */
export function occasions(ex: Experiment, today: DateKey): DateKey[] {
  const last = lastDay(ex)
  const stop = last < today ? last : today
  const out: DateKey[] = []
  for (let d = ex.startDate; d <= stop; d = addDays(d, 1)) {
    if (isDue(ex, d)) out.push(d)
  }
  return out
}

/**
 * The grace period: until the end of the next day, yesterday can be logged if it was a scheduled day of
 * the trial and was left blank (a picture habit: still short of its photos). Only a blank day: a logged
 * "no" never becomes yes, and nothing older than yesterday can be touched.
 * Returns yesterday's date when it can be logged, else null.
 */
export function canLogYesterday(ex: Experiment, today: DateKey): DateKey | null {
  if (ex.decision) return null
  const y = addDays(today, -1)
  if (y < ex.startDate || y > lastDay(ex) || !isDue(ex, y) || dayLog(ex, y)) return null
  return y
}

/**
 * Logs from before day 1: what was saved before the experiment was started over (the old rule). They
 * never count; they're kept so you can see what didn't work. Notes newest first.
 */
export function earlierLogs(ex: Experiment): { yes: number; no: number; first: DateKey | null; notes: { day: DateKey; done: boolean; text: string; value?: number }[] } {
  const days = Object.keys(ex.logs)
    .filter((d) => d < ex.startDate)
    .sort()
  return {
    yes: days.filter((d) => ex.logs[d].done).length,
    no: days.filter((d) => !ex.logs[d].done).length,
    first: days[0] ?? null,
    notes: days
      .filter((d) => ex.logs[d].note?.trim() || typeof ex.logs[d].value === 'number')
      .reverse()
      .map((d) => {
        const { done, note, value } = ex.logs[d]
        return { day: d, done, text: note?.trim() ?? '', ...(typeof value === 'number' ? { value } : {}) }
      }),
  }
}

/** Picture habits: photos on a day, all of them (shown with the day, even late ones). */
export function photosOn(ex: Experiment, day: DateKey): number {
  return (ex.photos ?? []).filter((p) => p.day === day).length
}

/**
 * Picture habits: photos that count toward a day. Those added to the app that day or the next (the grace
 * period, as for check-ins). One added later is kept with its day but never rewrites the record.
 */
export function photosCounted(ex: Experiment, day: DateKey): number {
  const next = addDays(day, 1)
  return (ex.photos ?? []).filter((p) => p.day === day && (p.addedOn === day || p.addedOn === next)).length
}

export function photoTarget(ex: Experiment): number {
  return Math.min(6, Math.max(1, ex.photoTarget ?? 1))
}

/**
 * The day's log as the rules read it. Check-in: what was logged. Picture: done once the photos that
 * count reach the target, or missed once "no" was chosen; until then nothing, so a past day is missed and today is pending, exactly
 * like a check-in day with no log. Every rule below reads days through this.
 */
export function dayLog(ex: Experiment, day: DateKey): DayLog | undefined {
  if (ex.tracking !== 'picture' || ex.logs[day]?.skipped) return ex.logs[day]
  if (photosCounted(ex, day) < photoTarget(ex)) return undefined
  // Done only thanks to photos added the next day: marked, like a check-in logged the next day.
  const onTheDay = (ex.photos ?? []).filter((p) => p.day === day && p.addedOn === day).length
  return { done: true, note: ex.logs[day]?.note ?? '', ...(onTheDay < photoTarget(ex) ? { late: true } : {}) }
}

/**
 * A scheduled day is done if logged yes, missed if logged no, missed if it is in the past
 * with no log, and pending if it is today with no log. (Picture habits: see dayLog.)
 */
export function status(ex: Experiment, day: DateKey, today: DateKey): DayStatus {
  const log = dayLog(ex, day)
  if (log) return log.done ? 'done' : 'missed'
  return day < today ? 'missed' : 'pending'
}

/**
 * New = fewer than 7 resolved scheduled days. Otherwise, by misses in the window:
 * more than 3 is Inconsistent, 2 to 3 is Semimature, 1 or none is Mature.
 */
export function tierFor(resolvedCount: number, missesInWindow: number): Tier {
  if (resolvedCount < WINDOW) return 'new'
  if (missesInWindow > 3) return 'inconsistent'
  if (missesInWindow >= 2) return 'semi'
  return 'mature'
}

export const TIER_NAMES: Record<Tier, string> = {
  new: 'New Habit',
  inconsistent: 'Inconsistent Habit',
  semi: 'Semimature Habit',
  mature: 'Mature Habit',
}

/** The four Home sections, in order, with the rule line shown under each heading. */
export const TIERS: { id: Tier; name: string; rule: string }[] = [
  { id: 'new', name: 'New Habits', rule: `< ${WINDOW} scheduled days tracked` },
  { id: 'inconsistent', name: 'Inconsistent Habits', rule: `> 3 misses / last ${WINDOW}` },
  { id: 'semi', name: 'Semimature Habits', rule: `2–3 misses / last ${WINDOW}` },
  { id: 'mature', name: 'Mature Habits', rule: `≤ 1 miss / last ${WINDOW}` },
]

export function scheduleLabel(days: Weekday[]): string {
  const set = [...new Set(days)].sort((a, b) => a - b).join(',')
  if (set === '0,1,2,3,4,5,6') return 'Every day'
  if (set === '1,2,3,4,5') return 'Weekdays'
  if (set === '0,6') return 'Weekends'
  const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d))
  return ordered.length ? ordered.map((d) => DAY_NAMES[d]).join(' · ') : 'No days picked'
}

/** The next scheduled day after today within the next week and within the trial, or null. */
export function nextDue(ex: Experiment, today: DateKey): DateKey | null {
  const last = lastDay(ex)
  for (let n = 1; n <= 7; n++) {
    const d = addDays(today, n)
    if (d > last) return null
    if (isDue(ex, d)) return d
  }
  return null
}

// ---------------------------------------------------------------------------
// The measure (Metric habits)
// ---------------------------------------------------------------------------

/** A day's number, with its target if it had one: '20', '3/5', or '2 · max 3' for an Ombre going down. */
export const numberText = (value: number, target?: number | null, down = false) => (typeof target !== 'number' ? String(value) : down ? `${value} · max ${target}` : `${value}/${target}`)
/** A day's number in words: 'Pages read: 20'. */
export const valueText = (measure: string, value: number, target?: number | null, down = false) => `${measure}: ${numberText(value, target, down)}`

/** Two decimals at most, so 0.1 + 0.2 is 0.3. */
export const round2 = (n: number) => Math.round(n * 100) / 100
/** The largest number a day can take. */
export const MAX_VALUE = 9999

/**
 * What was typed, as a number: digits with at most two decimals. A comma counts as the decimal point
 * (the iPhone keypad shows one in some regions). `text` is what the field should show, so '2.' can be typed.
 */
export function parseNumber(typed: string): { text: string; value: number | null } {
  const m = /^(\d{0,4})\d*(\.\d{0,2})?/.exec(typed.replace(/,/g, '.').replace(/[^\d.]/g, ''))!
  const text = m[1] + (m[2] ?? '')
  return { text, value: /\d/.test(text) ? Number(text) : null }
}

/**
 * What is still missing before a day can be logged, or null when it's ready. Logging always takes a
 * moment's thought: a Metric habit's yes needs its number; anything else needs a note.
 */
export function logMissing(ex: Experiment, done: boolean | null, note: string, value: number | null): 'choice' | 'number' | 'note' | null {
  if (done === null) return 'choice'
  if (ex.tracking === 'metric' && done) return value === null ? 'number' : null
  return note.trim() ? null : 'note'
}

/**
 * Changing the note of a day that is already logged: whether the note may be left empty. The same rule as
 * logging it (logMissing): a Metric yes has its number, everything else needs its note. A picture habit's
 * note is only needed on a day "no" was chosen.
 */
export function noteRequired(ex: Experiment, day: DateKey): boolean {
  const log = ex.logs[day]
  if (!log) return false
  if (ex.tracking === 'picture') return !!log.skipped
  return logMissing(ex, log.done, '', log.value ?? null) === 'note'
}

// ---------------------------------------------------------------------------
// Ombre: a target that goes up or down
// ---------------------------------------------------------------------------

export type RampForm = Omit<Ramp, 'from'>
/** The same numbers while they are being typed. */
export type RampDraft = { [K in 'start' | 'step' | 'every' | 'max']: number | null } & { down?: boolean }

/** Whether it goes down: it stops below where it starts. Then a day reaches its target by staying at or under it. */
export const goesDown = (r: RampForm) => r.max !== null && (r.max < r.start || (r.max === r.start && !!r.down))

/** The target after `i` moves, never past the stop. */
export function rampLevel(r: RampForm, i: number): number {
  const v = round2(goesDown(r) ? r.start - r.step * i : r.start + r.step * i)
  return goesDown(r) ? Math.max(r.max!, v) : Math.min(r.max ?? MAX_VALUE, v)
}

/** 'Target 3', or 'At most 2' going down. */
export const targetText = (target: number, down: boolean) => `${down ? 'At most' : 'Target'} ${target}`

/** Whether these numbers make a ramp: a real step, and a whole number of days. */
export function validRamp(r: RampDraft): r is RampForm {
  return r.start !== null && r.start >= 0 && r.step !== null && r.step > 0 && r.every !== null && Number.isInteger(r.every) && r.every >= 1 && r.every <= TRIAL_DAYS && (r.max === null || r.max >= 0)
}

/**
 * Where an Ombre stands going into `day`: the target, how many more days at target until it moves, and
 * what to (null at the stop). Only days that reached their target move it. A miss, a blank or a number on
 * the wrong side holds it where it is, and it never moves back. Null before the ramp begins. For the
 * staircase: the days at target so far, the days that moved it, and the day this ramp began.
 */
export function rampAt(ex: Experiment, day: DateKey): { target: number; left: number; next: number | null; hits: number; moved: DateKey[]; from: DateKey } | null {
  const r = ex.ramp
  if (ex.tracking !== 'metric' || !r) return null
  const from = r.from > ex.startDate ? r.from : ex.startDate
  if (day < from) return null
  const down = goesDown(r)
  const level = (hits: number) => rampLevel(r, Math.floor(hits / r.every))
  let hits = 0
  const moved: DateKey[] = []
  for (const d of Object.keys(ex.logs).sort()) {
    if (d < from || d >= day) continue
    const { done, value, target } = ex.logs[d]
    if (!done || typeof value !== 'number') continue
    const goal = target ?? level(hits)
    if (down ? value > goal : value < goal) continue
    hits++
    if (hits % r.every === 0) moved.push(d)
  }
  const target = level(hits)
  const next = level(hits + r.every)
  return { target, left: r.every - (hits % r.every), next: next !== target ? next : null, hits, moved, from }
}

/** Ombre: the target for a day. Once logged, it is the one saved with the log. */
export function targetOn(ex: Experiment, day: DateKey): number | null {
  return ex.logs[day]?.target ?? rampAt(ex, day)?.target ?? null
}

/** Where an Ombre stands now: today's target, or the coming one once today is logged. */
export const rampNow = (ex: Experiment, today: DateKey) => rampAt(ex, newDaysStart(ex, today))

/**
 * Change an Ombre's numbers. The new ones apply from the first day not logged yet, starting at
 * `form.start`; earlier days keep the target they were logged with. Unchanged numbers keep the progress.
 */
export function changeRamp(ex: Experiment, form: RampForm, today: DateKey): Ramp {
  const now = rampNow(ex, today)
  const r = ex.ramp
  const same = now && r && form.start === now.target && form.step === r.step && form.every === r.every && form.max === r.max && goesDown(form) === goesDown(r)
  return same ? r : newRamp(form, newDaysStart(ex, today))
}

/** A ramp to save, from the numbers in the form. */
export const newRamp = (form: RampForm, from: DateKey): Ramp => ({ start: form.start, step: form.step, every: form.every, max: form.max, ...(goesDown(form) ? { down: true } : {}), from })

export interface MeasureDay {
  day: DateKey
  /** blank = done, but no number (from before the habit was a Metric). */
  kind: 'number' | 'blank' | 'missed' | 'today'
  value: number | null
}

export interface MeasureStats {
  /** Every scheduled day so far, oldest first. */
  days: MeasureDay[]
  hasBlank: boolean
  /** The average of the last 7 numbers. '—' before any. */
  average: string
  /** How many numbers the average covers. */
  lastLine: string
  /** The first 7 numbers, to compare, once there are 14. */
  firstLine: string
  max: number
}

/** One decimal under 10 or when the numbers have decimals, where it shows; whole numbers otherwise. */
const roundAvg = (n: number, decimals: boolean) => String(n < 10 || decimals ? Math.round(n * 10) / 10 : Math.round(n))

/** The measure over time, from the days that were done and given a number. */
export function measureStats(ex: Experiment, today: DateKey): MeasureStats | null {
  if (ex.tracking !== 'metric' || !ex.measure) return null
  const days = occasions(ex, today).map((day): MeasureDay => {
    const s = status(ex, day, today)
    if (s !== 'done') return { day, kind: s === 'pending' ? 'today' : 'missed', value: null }
    const value = ex.logs[day]?.value ?? null
    return { day, kind: value === null ? 'blank' : 'number', value }
  })
  const values = days.filter((d) => d.value !== null).map((d) => d.value!)
  const last = values.slice(-WINDOW)
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
  const avg = (v: number[]) => roundAvg(sum(v) / v.length, values.some((x) => !Number.isInteger(x)))
  const n = values.length
  return {
    days,
    hasBlank: days.some((d) => d.kind === 'blank'),
    average: n === 0 ? '—' : avg(last),
    lastLine: n === 0 ? '' : last.length === 1 ? 'Last time' : `Last ${last.length} times`,
    firstLine: n < 2 * WINDOW ? '' : `First ${WINDOW}: ${avg(values.slice(0, WINDOW))} a day`,
    max: Math.max(1, ...values),
  }
}

// ---------------------------------------------------------------------------
// Time of day (how Home groups Today)
// ---------------------------------------------------------------------------

export const TIMES: { id: TimeOfDay | null; name: string }[] = [
  { id: 'morning', name: 'Morning' },
  { id: 'afternoon', name: 'Afternoon' },
  { id: 'evening', name: 'Evening' },
  { id: null, name: 'Any time' },
]

export interface TimeGroup {
  id: TimeOfDay | null
  name: string
  items: Analysis[]
  logged: number
}

/** Today's experiments by time of day, empty groups left out. Null when none has a time: one plain list. */
export function groupByTime(list: Analysis[]): TimeGroup[] | null {
  if (!list.some((a) => a.ex.timeOfDay)) return null
  return TIMES.map(({ id, name }) => {
    const items = list.filter((a) => (a.ex.timeOfDay ?? null) === id)
    return { id, name, items, logged: items.filter((a) => a.loggedToday).length }
  }).filter((g) => g.items.length > 0)
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export interface Occasion {
  day: DateKey
  status: DayStatus
}

/** One slot of the 7-slot strip. 'today' is the outlined pending slot; 'empty' is not yet tracked. */
export interface Segment {
  kind: 'done' | 'missed' | 'today' | 'empty'
  label: string
}

export interface TrendPoint {
  day: DateKey
  /** Sliding-window percentage as of this day. */
  pct: number
  /** True while fewer than 7 days fed the average (drawn in the paler colour). */
  warmingUp: boolean
}

export interface Phase {
  label: 'Initiation' | 'Momentum' | 'Integration'
  firstDay: number
  lastDay: number
  /** How much of this phase has passed, 0 to 100. */
  fill: number
  current: boolean
}

export interface Note {
  day: DateKey
  result: 'done' | 'missed'
  text: string
  /** Logged the next day. */
  late?: boolean
  /** Metric habits: the day's number (null when there wasn't one). */
  value?: number | null
  /** Ombre habits: the target that day. */
  target?: number | null
}

export interface Analysis {
  ex: Experiment
  title: string
  tier: Tier
  tierName: string
  /** Resolved (done or missed) scheduled days so far. */
  tracked: number
  resolved: Occasion[]
  /** The last 7 resolved scheduled days. */
  window: Occasion[]
  misses: number
  /** Window percentage. Only shown once the habit is no longer New. */
  pct: number
  /** 'n/7' for a New habit, otherwise 'pct%'. */
  pctLabel: string
  /** 'n/7 tracked' for a New habit, otherwise 'pct%'. */
  standingText: string
  heroLine: string
  segments: Segment[]
  /** Up to 6 resolved days before today, for the Log screen strip. */
  logBase: { done: boolean; label: string }[]
  dayNum: number
  dayLine: string
  phase: 'Initiation phase' | 'Momentum phase' | 'Integration phase' | 'Decision'
  phases: Phase[]
  journeyRight: string
  /** Longest run of done days. */
  best: number
  doneTotal: number
  /** Resolved days that were logged the next day, in the grace period. */
  lateTotal: number
  dueTotal: number
  /** Done over all resolved days, e.g. '84%', or '—' before anything is tracked. */
  overallPct: string
  trend: TrendPoint[]
  dueToday: boolean
  loggedToday: boolean
  todayResult: 'Yes' | 'No' | ''
  /** Metric habit: a yes also takes a number. */
  metric: boolean
  /** Metric habit: today's number in words, or ''. */
  todayValue: string
  /** Ombre habit: today's target, else null. */
  target: number | null
  /** Ombre habit: it goes down, so the target is a most, not a least. */
  down: boolean
  /** Ombre habit: the target from the next day to log on, and what comes after it. */
  ramp: ReturnType<typeof rampAt>
  /** Picture habit: photos log it, not Yes/No. */
  picture: boolean
  /** Picture habit: photos per day that make it done. */
  photoTarget: number
  /** Picture habit: photos that count toward today so far (for the "2/3" counter). */
  photosToday: number
  /** Picture habit: all photos, and on how many days ("41 photos over 14 days"). */
  photoCount: number
  photoDays: number
  /** Due today, not logged yet, trial still running. */
  dueNow: boolean
  notDue: boolean
  /** Today is the last scheduled day of the trial (day 65, or the last due day before it) and it has not been logged. */
  finalDay: boolean
  canEdit: boolean
  nextDue: DateKey | null
  /** Day 65 has passed, or the last scheduled day has been logged. Tracking stops. */
  complete: boolean
  /** Today is the last scheduled day, it's logged and nothing is decided yet: that log can still be changed or cleared. */
  finalOpen: boolean
  readyToDecide: boolean
  decided: boolean
  decisionLine: string
  decisionText: string
  /** The 3 most recent notes, newest first. */
  notes: Note[]
  /** Every note, newest first. A Metric habit's "Day by day": also the days with only a number. */
  allNotes: Note[]
}

export function analyze(ex: Experiment, today: DateKey): Analysis {
  const all: Occasion[] = occasions(ex, today).map((day) => ({ day, status: status(ex, day, today) }))
  const resolved = all.filter((o) => o.status !== 'pending')
  const pending = all.find((o) => o.status === 'pending') ?? null

  const window = resolved.slice(-WINDOW)
  const doneInWindow = window.filter((o) => o.status === 'done').length
  const misses = window.length - doneInWindow
  const pct = window.length ? Math.round((100 * doneInWindow) / window.length) : 0
  const tier = tierFor(resolved.length, misses)
  const isNew = tier === 'new'

  const segments: Segment[] = window.map((o) => ({
    kind: o.status === 'done' ? 'done' : 'missed',
    label: String(dayOfMonth(o.day)),
  }))
  if (pending && segments.length < WINDOW) segments.push({ kind: 'today', label: 'today' })
  while (segments.length < WINDOW) segments.push({ kind: 'empty', label: '' })

  let best = 0
  let run = 0
  for (const o of resolved) {
    run = o.status === 'done' ? run + 1 : 0
    if (run > best) best = run
  }
  const doneTotal = resolved.filter((o) => o.status === 'done').length

  const trend: TrendPoint[] = resolved.map((o, i) => {
    const w = resolved.slice(Math.max(0, i - WINDOW + 1), i + 1)
    return {
      day: o.day,
      pct: Math.round((100 * w.filter((x) => x.status === 'done').length) / w.length),
      warmingUp: i < WINDOW - 1,
    }
  })

  const rawDay = daysBetween(ex.startDate, today) + 1
  const dayNum = Math.min(TRIAL_DAYS, rawDay)
  // The trial is over once its last scheduled day is logged; left blank, it runs to the end of day 65.
  const final = lastScheduledDay(ex)
  const complete = rawDay > TRIAL_DAYS || !!dayLog(ex, final)
  const finalDay = final === today && !complete
  const phase: Analysis['phase'] = complete
    ? 'Decision'
    : dayNum <= 21
      ? 'Initiation phase'
      : dayNum <= 43
        ? 'Momentum phase'
        : 'Integration phase'
  const phases: Phase[] = (
    [
      [1, 21, 'Initiation'],
      [22, 43, 'Momentum'],
      [44, 65, 'Integration'],
    ] as const
  ).map(([first, last, label]) => {
    const len = last - first + 1
    const fill = Math.max(0, Math.min(1, (dayNum - first + 1) / len))
    return {
      label,
      firstDay: first,
      lastDay: last,
      fill: Math.round(fill * 100),
      current: !complete && dayNum >= first && dayNum <= last,
    }
  })

  const todayLog = dayLog(ex, today)
  const dueToday = all.some((o) => o.day === today)
  const loggedToday = !!todayLog
  const dueNow = dueToday && !loggedToday && !complete
  const notDue = !dueToday && !loggedToday && !complete
  const nd = nextDue(ex, today)
  const dec = ex.decision ?? null
  const finalOpen = final === today && loggedToday && !dec

  const allNotes: Note[] = resolved
    .filter((o) => ex.logs[o.day]?.note || (ex.tracking === 'metric' && typeof ex.logs[o.day]?.value === 'number'))
    .reverse()
    .map((o) => ({
      day: o.day,
      result: o.status === 'done' ? 'done' : 'missed',
      text: ex.logs[o.day].note ?? '',
      ...(dayLog(ex, o.day)?.late ? { late: true } : {}),
      ...(ex.tracking === 'metric' ? { value: ex.logs[o.day].value ?? null } : {}),
      ...(typeof ex.logs[o.day].target === 'number' ? { target: ex.logs[o.day].target } : {}),
    }))

  const standing = isNew ? `${resolved.length}/${WINDOW}` : `${pct}%`

  return {
    ex,
    title: ex.title,
    tier,
    tierName: TIER_NAMES[tier],
    tracked: resolved.length,
    resolved,
    window,
    misses,
    pct,
    pctLabel: standing,
    standingText: standing + (isNew ? ' tracked' : ''),
    heroLine: isNew
      ? `tracked so far. The average starts at ${WINDOW}.`
      : `Missed ${misses}/${window.length} recent scheduled days`,
    segments,
    logBase: resolved
      .filter((o) => o.day !== today)
      .slice(-(WINDOW - 1))
      .map((o) => ({ done: o.status === 'done', label: String(dayOfMonth(o.day)) })),
    dayNum,
    dayLine: `Day ${dayNum}/${TRIAL_DAYS}`,
    phase,
    phases,
    journeyRight: complete
      ? 'Trial over'
      : dueNow
        ? 'Due today'
        : loggedToday
          ? 'Logged today'
          : nd
            ? `Next: ${formatDay(nd)}`
            : '',
    best,
    doneTotal,
    lateTotal: resolved.filter((o) => dayLog(ex, o.day)?.late).length,
    dueTotal: resolved.length,
    overallPct: resolved.length ? `${Math.round((100 * doneTotal) / resolved.length)}%` : '—',
    trend,
    dueToday,
    loggedToday,
    todayResult: todayLog ? (todayLog.done ? 'Yes' : 'No') : '',
    metric: ex.tracking === 'metric' && !!ex.measure,
    todayValue: ex.tracking === 'metric' && ex.measure && todayLog?.done && typeof todayLog.value === 'number' ? valueText(ex.measure, todayLog.value, todayLog.target, !!ex.ramp && goesDown(ex.ramp)) : '',
    target: targetOn(ex, today),
    down: !!ex.ramp && goesDown(ex.ramp),
    ramp: rampNow(ex, today),
    picture: ex.tracking === 'picture',
    photoTarget: photoTarget(ex),
    photosToday: photosCounted(ex, today),
    photoCount: (ex.photos ?? []).length,
    photoDays: new Set((ex.photos ?? []).map((p) => p.day)).size,
    dueNow,
    notDue,
    finalDay,
    canEdit: loggedToday && (!complete || finalOpen),
    nextDue: nd,
    complete,
    finalOpen,
    readyToDecide: complete && !dec,
    decided: !!dec,
    decisionLine: dec ? `${dec.outcome === 'keep' ? 'Kept' : 'Dropped'} on ${formatDay(dec.date)}` : '',
    decisionText: dec ? dec.summary || 'No notes written.' : '',
    notes: allNotes.slice(0, 3),
    allNotes,
  }
}

/**
 * The line on the Home row after a log: '43% → 29%' when the standing changed,
 * otherwise the new standing.
 */
export function logFlash(before: Analysis | undefined, after: Analysis): string {
  return before && before.pctLabel !== after.pctLabel
    ? `${before.pctLabel} → ${after.pctLabel}`
    : after.standingText
}

/** What the Log screen previews for today's answer (`choice` is null before Yes or No is picked). */
export function logPreview(a: Analysis, choice: boolean | null): { isNew: boolean; yesPct: number; noPct: number; line: string } {
  const base = a.logBase
  const doneBase = base.filter((b) => b.done).length
  const pctWith = (v: boolean) => Math.round((100 * (doneBase + (v ? 1 : 0))) / (base.length + 1))
  const isNew = base.length + 1 < WINDOW
  const line = isNew
    ? choice === null
      ? `${base.length}/${WINDOW} tracked so far`
      : `${base.length + 1}/${WINDOW} tracked`
    : choice === null
      ? `Yes → ${pctWith(true)}% · Not today → ${pctWith(false)}%`
      : `${a.loggedToday ? '' : `${a.pct}% → `}${pctWith(choice)}%`
  return { isNew, yesPct: pctWith(true), noPct: pctWith(false), line }
}

/** How many experiments started this calendar week (Monday start), and whether another may start. */
export function weeklyStarts(
  exps: Pick<Experiment, 'startDate' | 'createdOn'>[],
  today: DateKey,
): { started: number; limitReached: boolean; nextWeekStart: DateKey; line: string } {
  const ws = weekStart(today)
  const started = exps.filter((e) => (e.createdOn ?? e.startDate) >= ws).length
  const limitReached = started >= WEEKLY_START_LIMIT
  const nextWeekStart = addDays(ws, 7)
  return {
    started,
    limitReached,
    nextWeekStart,
    line: limitReached
      ? `${WEEKLY_START_LIMIT}/${WEEKLY_START_LIMIT} started this week. Next one can start ${formatDay(nextWeekStart)}.`
      : `${started}/${WEEKLY_START_LIMIT} new experiments started this week`,
  }
}
