// The Ombre staircase. StairSetup (New Experiment, Edit): drag, tap or type the number at each end, with
// the slope under it. Climb (Analysis): the same stairs, filled in as far as the habit has got.
import { useRef, type PointerEvent } from 'react'
import { addDays, goesDown, lastDay, newDaysStart, round2, MAX_VALUE, TRIAL_DAYS, type Analysis, type DateKey, type RampDraft, type RampForm, type Weekday } from '../lib/consistency.ts'
import { dueDays, stairs, stairsLabel, stepLess, stepMore, type Stairs, type StairsInput } from '../lib/stairs.ts'
import { C, chip, ease, haptic, serif } from '../ui.tsx'
import { NumberInput } from './NumberInput.tsx'

export const NEW_RAMP: RampDraft = { start: 1, step: 1, every: 7, max: 5 }

/** Ombres from before Dec 28 could have no stop. They're drawn eight stairs up, like in Analysis. */
const drawnStop = (r: Pick<RampForm, 'start' | 'step' | 'max'>) => r.max ?? round2(Math.min(MAX_VALUE, r.start + 8 * r.step))

const shadeOf = (t: number) => `rgb(${[[169, 36], [196, 90], [164, 58]].map(([a, b]) => Math.round(a + (b - a) * t)).join(', ')})`

function Staircase({ view, live }: { view: Stairs; live: boolean }) {
  const narrow = view.stairWidth - view.gap < 8
  const roomForDay = view.stairWidth - view.gap >= 34
  return (
    <>
      <div style={{ position: 'absolute', inset: '0 0 18px', display: 'flex', alignItems: 'flex-end', gap: view.gap }}>
        {view.steps.map((s, i) => (
          <div key={i} style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: s.state === 'now' ? 22 : 15, fontWeight: 500, lineHeight: 1.1, whiteSpace: 'nowrap', color: !live ? C.ink : s.state === 'now' ? C.greenText : C.ink2, ...serif }}>{s.label}</span>
            <span
              style={{
                width: '100%',
                height: s.height,
                boxSizing: 'border-box',
                borderRadius: narrow ? '2px 2px 0 0' : '6px 6px 2px 2px',
                background: s.state === 'unreached' ? 'transparent' : s.state === 'ahead' ? C.ground : shadeOf(s.shade),
                border: s.state === 'unreached' ? '1.5px dashed #A9A295' : 0,
                display: 'flex',
                flexWrap: 'wrap',
                alignContent: 'flex-end',
                justifyContent: 'center',
                gap: 3,
                padding: narrow ? 0 : '7px 4px',
                overflow: 'hidden',
                transition: `height 200ms ${ease}`,
              }}
            >
              {s.dots.map((on, k) => (
                <span key={k} style={{ width: 6, height: 6, boxSizing: 'border-box', borderRadius: 999, border: '1px solid #FFFFFF', background: on ? '#FFFFFF' : 'transparent' }} />
              ))}
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', gap: view.gap }}>
        {view.steps.map((s, i) => (
          <span key={i} style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: roomForDay ? 'center' : i === 0 ? 'flex-start' : 'flex-end', fontSize: 10, lineHeight: '14px', color: C.ink2, whiteSpace: 'nowrap' }}>
            {s.day}
          </span>
        ))}
      </div>
    </>
  )
}

function WhenLine({ view, centre }: { view: Stairs; centre?: boolean }) {
  if (!view.line) return null
  return (
    <div aria-live={centre ? 'polite' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: centre ? 'center' : 'left' }}>
      <span style={{ fontSize: 18, fontWeight: 500, color: view.reaches ? C.greenText : C.red }}>{view.line}</span>
      {view.sub && <span style={{ fontSize: 13, color: C.ink2 }}>{view.sub}</span>}
    </div>
  )
}

/** Analysis: how far up (or down) the staircase it is, and the day it gets there. */
export function Climb({ a, today }: { a: Analysis; today: DateKey }) {
  const { ex, ramp: now } = a
  if (!ex.ramp || !now) return null
  const ramp = { ...ex.ramp, max: drawnStop(ex.ramp) }
  const view = stairs({ ex, ramp, first: now.from, dayOne: ex.startDate, ahead: dueDays(ex, newDaysStart(ex, today), lastDay(ex)), hits: now.hits, moved: now.moved, live: true })
  return (
    <>
      <div role="img" aria-label={stairsLabel(ramp, now.target)} style={{ position: 'relative', height: 128 }}>
        <Staircase view={view} live />
      </div>
      {ex.ramp.max !== null && <WhenLine view={view} />}
    </>
  )
}

interface SetupProps {
  /** Starts the ids of its inputs, e.g. 'exp'. */
  id: string
  ramp: RampDraft
  onChange: (r: RampDraft) => void
  days: Weekday[]
  /** The first day these numbers count, day 1 of the trial and its last day. */
  first: DateKey
  dayOne?: DateKey
  last?: DateKey
  /** Edit: days already done at the target it's on. */
  hits?: number
}

const clamp = (v: number) => round2(Math.min(MAX_VALUE, Math.max(0, v)))

/** How far a finger moves for one step, and how far off the middle a tap still counts as the number. */
const DRAG_PX = 16
const BOX = 58

export function StairSetup({ id, ramp, onChange, days, first, dayOne = first, last = addDays(first, TRIAL_DAYS - 1), hits = 0 }: SetupProps) {
  const size = ramp.step || 1
  const start = ramp.start ?? ramp.max ?? 0
  const stop = ramp.max ?? (ramp.start === null ? start : drawnStop({ start, step: size, max: null }))
  const every = Math.min(TRIAL_DAYS, Math.max(1, ramp.every ?? 1))
  const down = goesDown({ start, step: size, every, max: stop, down: ramp.down })
  const ex = { scheduleDays: days, pastSchedules: [] }
  const input: StairsInput = { ex, ramp: { start, step: size, every, max: stop, down }, first, dayOne, ahead: dueDays(ex, first, last), hits, moved: [], live: false }
  const view = stairs(input)

  /** The way it was going is kept, so meeting in the middle doesn't turn it round. */
  const change = (patch: Partial<RampDraft>) => onChange({ start: ramp.start, step: ramp.step, every: ramp.every, max: ramp.max, down, ...patch })
  const flip = (toDown: boolean) => {
    haptic('tick')
    if (toDown === down) return
    if (start !== stop) return change({ start: stop, max: start, down: toDown })
    change(toDown ? { start: clamp(start + 4 * size), max: stop, down: true } : { start, max: clamp(stop + 4 * size), down: false })
  }
  const ends = { start: { name: 'Start at', value: start }, max: { name: 'Stop at', value: stop } }

  return (
    <div role="group" aria-label="Target" style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 4, padding: '14px 16px 16px', background: C.card, borderRadius: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {([['Go up', false], ['Go down', true]] as const).map(([name, way]) => (
          <button key={name} type="button" aria-pressed={down === way} onClick={() => flip(way)} style={{ minHeight: 44, borderRadius: 999, borderWidth: 1.5, borderStyle: 'solid', fontSize: 13, fontWeight: 500, cursor: 'pointer', ...chip(down === way) }}>
            {name}
          </button>
        ))}
      </div>

      <div style={{ position: 'relative', height: 216 }}>
        <Staircase view={view} live={false} />
        {(['start', 'max'] as const).map((k) => (
          <End
            key={k}
            id={`${id}-ramp-${k}`}
            name={ends[k].name}
            side={k === 'start' ? 'left' : 'right'}
            typed={ramp[k]}
            value={ends[k].value}
            size={size}
            at={view.count === 1 ? '0px' : `max(0px, calc(${50 / view.steps.length}% - 21px))`}
            bottom={(k === 'start' ? view.startHeight : view.stopHeight) + 24}
            onChange={(v) => change({ [k]: v })}
          />
        ))}
      </div>

      {ramp.max !== null && ramp.start !== null && <WhenLine view={view} centre />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
        <Slope id={`${id}-ramp-step`} name={down ? 'Down by' : 'Up by'} typed={ramp.step} less={stepLess(size)} more={stepMore(size)} onChange={(step) => change({ step })} />
        <Slope id={`${id}-ramp-every`} name="After days at target" whole typed={ramp.every} less={Math.max(1, every - 1)} more={Math.min(TRIAL_DAYS, every + 1)} onChange={(v) => change({ every: v })} />
      </div>
    </div>
  )
}

const numberStyle = { border: 0, padding: 0, borderRadius: 6, background: 'transparent', textAlign: 'center', lineHeight: 1, fontWeight: 500, boxSizing: 'border-box', ...serif } as const

/** The number at one end: drag it, tap its arrows, or tap it to type. */
function End({ id, name, side, typed, value, size, at, bottom, onChange }: { id: string; name: string; side: 'left' | 'right'; typed: number | null; value: number; size: number; at: string; bottom: number; onChange: (v: number | null) => void }) {
  const drag = useRef<{ y: number; from: number; last: number; moved: boolean } | null>(null)
  // The finger's pointerup already did it; the click that follows is the same tap.
  const handled = useRef(false)
  const light = side === 'left'
  const nudge = (d: number) => {
    haptic('tick')
    onChange(clamp(value + d * size))
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    handled.current = false
    drag.current = { y: e.clientY, from: value, last: value, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current
    if (!g) return
    const steps = Math.round((g.y - e.clientY) / DRAG_PX)
    if (steps) g.moved = true
    const next = clamp(g.from + steps * size)
    if (next === g.last) return
    g.last = next
    haptic('tick')
    onChange(next)
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current
    drag.current = null
    if (!g) return
    handled.current = true
    if (g.moved) return
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    if (y < BOX / 3) return nudge(1)
    if (y > (2 * BOX) / 3) return nudge(-1)
    const box = e.currentTarget.querySelector('input')
    box?.focus()
    box?.select()
  }
  /** A keyboard or screen reader presses the arrows without a pointer. */
  const press = (d: number) => () => {
    if (!handled.current) nudge(d)
  }
  const arrow = (d: 1 | -1) => (
    <button
      type="button"
      aria-label={`${name} ${value}: ${d === 1 ? 'up' : 'down'}`}
      onClick={press(d)}
      style={{ position: 'absolute', [d === 1 ? 'top' : 'bottom']: -25, left: -2, right: -2, height: 44, border: 0, padding: '7px 0', background: 'transparent', color: 'inherit', cursor: 'pointer', touchAction: 'none', display: 'flex', alignItems: d === 1 ? 'flex-end' : 'flex-start', justifyContent: 'center' }}
    >
      <svg aria-hidden="true" width="12" height="7" viewBox="0 0 14 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }}>
        <path d={d === 1 ? 'M2 6.5 7 1.5l5 5' : 'M2 1.5l5 5 5-5'} />
      </svg>
    </button>
  )

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      onClick={() => (handled.current = false)}
      style={{
        position: 'absolute',
        [side]: at,
        bottom,
        minWidth: 42,
        height: BOX,
        boxSizing: 'border-box',
        padding: '0 5px',
        borderRadius: 13,
        border: `1.5px solid ${light ? '#A9A295' : C.greenDark}`,
        background: light ? C.cream : C.greenDark,
        color: light ? C.ink : '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'ns-resize',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        transition: `bottom 200ms ${ease}`,
      }}
    >
      {arrow(1)}
      <NumberInput
        id={id}
        label={name}
        value={typed}
        onChange={onChange}
        onArrow={nudge}
        placeholder="–"
        style={{ ...numberStyle, pointerEvents: 'none', width: Math.max(28, String(typed ?? '').length * 11 + 10), fontSize: 20, color: 'inherit' }}
      />
      {arrow(-1)}
    </div>
  )
}

function Slope({ id, name, typed, less, more, whole, onChange }: { id: string; name: string; typed: number | null; less: number; more: number; whole?: boolean; onChange: (v: number | null) => void }) {
  const button = (to: number, sign: string, word: string) => (
    <button
      type="button"
      aria-label={`${word}: ${name}`}
      onClick={() => {
        haptic('tick')
        onChange(to)
      }}
      style={{ width: 44, height: 44, flexShrink: 0, padding: 0, borderRadius: 999, border: `1.5px solid ${C.rule}`, background: 'transparent', color: C.ink, fontSize: 20, cursor: 'pointer' }}
    >
      {sign}
    </button>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
      <label htmlFor={id} style={{ fontSize: 13, fontWeight: 500 }}>
        {name}
      </label>
      <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {button(less, '−', 'Less')}
        <NumberInput id={id} value={typed} onChange={onChange} whole={whole} placeholder="–" style={{ ...numberStyle, flex: 1, minWidth: 0, width: '100%', fontSize: 24, color: C.ink }} />
        {button(more, '+', 'More')}
      </div>
    </div>
  )
}
