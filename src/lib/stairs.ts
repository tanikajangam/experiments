// The Ombre staircase: one stair per target, from the start to the stop, and the day it gets there.
// Pure, like consistency.ts: no React, no clock. Drawn by src/screens/Stairs.tsx.
import { addDays, daysBetween, formatDay, goesDown, isDue, rampLevel, type DateKey, type Experiment, type RampForm } from './consistency.ts'

/** The width the stairs are laid out for: a card on a 390 px phone. */
const WIDTH = 310
/** Most stairs drawn. A longer climb shows an even spread of them, always with the first and last. */
const MOST = 60
/** Past this many stairs the "Day 12" labels are left out (the user's choice, Dec 28). */
const DAY_LABELS_UP_TO = 10

export interface StairsInput {
  /** The days it is due, for counting ahead. */
  ex: Pick<Experiment, 'scheduleDays' | 'pastSchedules'>
  ramp: RampForm & { max: number }
  /** The first day of this climb, and day 1 of the trial. */
  first: DateKey
  dayOne: DateKey
  /** The scheduled days left, oldest first. A stair that would start after the last is never reached. */
  ahead: DateKey[]
  /** Days at target so far, and the days that moved the target. */
  hits: number
  moved: DateKey[]
  /** Analysis: shows the stair it is on now. Otherwise it's being set up. */
  live: boolean
}

export interface Stair {
  value: number
  /** The number above it, or '' where there's no room. */
  label: string
  /** The day it starts, e.g. 'Day 6', or ''. */
  day: string
  height: number
  /** 0 at the first stair, 1 at the last: pale to dark. */
  shade: number
  state: 'past' | 'now' | 'ahead' | 'unreached'
  /** One per day at target, true once done. Empty when they don't fit. */
  dots: boolean[]
}

export interface Stairs {
  steps: Stair[]
  /** How many there really are. */
  count: number
  gap: number
  stairWidth: number
  startHeight: number
  stopHeight: number
  /** 'Reaches 5 on day 25', and the date under it. */
  line: string
  sub: string
  /** False when day 65 comes first. */
  reaches: boolean
}

/** Every scheduled day from one date to another. */
export function dueDays(ex: StairsInput['ex'], from: DateKey, to: DateKey): DateKey[] {
  const out: DateKey[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (isDue(ex, d)) out.push(d)
  return out
}

/** The nth scheduled day after `day`. Stops looking after a week with none. */
function dueAfter(ex: StairsInput['ex'], day: DateKey, n = 1): DateKey {
  let d = day
  for (let left = n, empty = 0; left > 0 && empty < 7; ) {
    d = addDays(d, 1)
    if (isDue(ex, d)) {
      left--
      empty = 0
    } else empty++
  }
  return d
}

export function stairs({ ex, ramp, first, dayOne, ahead, hits, moved, live }: StairsInput): Stairs {
  const { start, step, every, max } = ramp
  // Rounded before the ceiling: 1.1 / 0.1 is 11.000000000000002.
  const n = max === start ? 1 : Math.ceil(Math.round((1e6 * Math.abs(max - start)) / step) / 1e6) + 1
  const shown = Math.min(n, MOST)
  const gap = n > 20 ? 1 : 3
  const slot = WIDTH / shown
  const width = slot - gap
  const passed = Math.floor(hits / every)
  const now = Math.min(passed, n - 1)
  const reached = Math.min(n - 1, Math.max(passed, Math.floor((hits + ahead.length - 1) / every)))

  const low = Math.min(start, max)
  const high = Math.max(start, max)
  const heightOf = (v: number) => Math.round((live ? 88 : 120) * (high === low ? 0.5 : 0.3 + (0.7 * (v - low)) / (high - low)))
  /** The day stair i starts, if every day ahead reaches its target. */
  const dayOf = (i: number): DateKey | null => {
    if (i === 0) return first
    const need = i * every - hits
    return need <= 0 ? dueAfter(ex, moved[i - 1]) : (ahead[need] ?? null)
  }
  const dayNumber = (d: DateKey) => daysBetween(dayOne, d) + 1
  /** Setting up: the room the number at each end takes, so no label sits under it. */
  const clear = (v: number) => Math.max(42, String(v).length * 11 + 19) + 14
  const perRow = Math.floor((width - 8) / 9)

  const steps = Array.from({ length: shown }, (_, c): Stair => {
    const i = shown === 1 ? 0 : Math.round((c * (n - 1)) / (shown - 1))
    const value = rampLevel(ramp, i)
    const height = heightOf(value)
    const day = dayOf(i)
    const last = i === n - 1
    const state = i > reached ? 'unreached' : live && i > now ? 'ahead' : live && i === now ? 'now' : 'past'
    const middle = (c + 0.5) * slot
    const roomy = live
      ? state === 'now' || (width >= 22 && (c === 0 || last || width >= 26))
      : c > 0 && !last && width >= 20 && (width >= 53 || (middle > clear(start) && middle < WIDTH - clear(max)))
    const fits = state === 'now' || slot >= String(value).length * 8 + 2
    const dots = last || every > 14 || perRow < 1 || Math.ceil(every / perRow) * 9 + 8 > height || state === 'ahead' || state === 'unreached' ? 0 : every
    return {
      value,
      label: roomy && fits ? String(value) : '',
      day: day && n <= DAY_LABELS_UP_TO && (width >= 34 || c === 0 || last) ? `Day ${dayNumber(day)}` : '',
      height,
      shade: n === 1 ? 1 : i / (n - 1),
      state,
      dots: Array.from({ length: dots }, (_, k) => live && i * every + k < hits),
    }
  })

  const goal = rampLevel(ramp, n - 1)
  const end = dayOf(n - 1)
  const there = n > 1 && passed >= n - 1
  let line = ''
  let sub = ''
  if (there) line = `Reached ${goal} on day ${dayNumber(end!)}`
  else if (ahead.length === 0) line = ''
  else if (n === 1) line = `Stays at ${goal}`
  else if (end) {
    line = `Reaches ${goal} on day ${dayNumber(end)}`
    sub = `${formatDay(end)}, if you hit every target`
  } else {
    line = `Only gets to ${rampLevel(ramp, reached)} by day 65`
    const more = (n - 1) * every - hits - ahead.length + 1
    if (more < 1000) sub = `${goal} would take until day ${dayNumber(dueAfter(ex, ahead[ahead.length - 1], more))}`
  }
  return { steps, count: n, gap, stairWidth: slot, startHeight: heightOf(start), stopHeight: heightOf(max), line, sub, reaches: end !== null }
}

/** The staircase in words, for a screen reader. */
export const stairsLabel = (ramp: RampForm & { max: number }, now: number) =>
  `Going ${goesDown(ramp) ? 'down' : 'up'} from ${ramp.start} to ${ramp.max}, now at ${now}`

/** One tap when logging: 1, or smaller when the targets are decimals. */
export function tapSize(ramp: Pick<RampForm, 'start' | 'step'> | null | undefined): number {
  if (!ramp) return 1
  const whole = (v: number, unit: number) => Math.abs(v / unit - Math.round(v / unit)) < 1e-6
  return [1, 0.5, 0.25, 0.1, 0.05].find((u) => whole(ramp.start, u) && whole(ramp.step, u)) ?? 0.01
}

/** The − and + beside "Up by": whole numbers, then 0.5, 0.25 and 0.1 under 1. */
export const stepLess = (v: number) => (v > 1 ? Math.ceil(v) - 1 : ([0.5, 0.25, 0.1].find((x) => x < v) ?? v))
export const stepMore = (v: number) => (v >= 1 ? Math.floor(v) + 1 : [0.1, 0.25, 0.5, 1].find((x) => x > v)!)
