// Dec 28: the Ombre staircase, going down, and the day it gets there.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { addDays, analyze, rampAt, type DayLog, type Ramp, type RampDraft, type RampForm } from './lib/consistency.ts'
import { dueDays, stairs, stepLess, stepMore, tapSize } from './lib/stairs.ts'
import { StairSetup } from './screens/Stairs.tsx'
import { store, type StoredExperiment } from './store.ts'

const TODAY = '2026-11-10' // a Tuesday
const START = '2026-11-01'
const ALL = [0, 1, 2, 3, 4, 5, 6]
const DOWN: Ramp = { start: 4, step: 1, every: 2, max: 1, from: START }
const coffee = (values: (number | null)[], ramp: Partial<Ramp> = {}): StoredExperiment => ({
  id: 'c', title: 'Less coffee', scheduleDays: ALL, startDate: START, where: '', why: '', tracking: 'metric', measure: 'Cups', ramp: { ...DOWN, ...ramp },
  logs: Object.fromEntries(values.map((v, i): [string, DayLog] => [addDays(START, i), v === null ? { done: false, note: 'no' } : { done: true, note: '', value: v }])),
})
const after = (values: (number | null)[], ramp?: Partial<Ramp>) => rampAt(coffee(values, ramp), addDays(START, values.length))!
const first = () => store.getState().experiments[0]

const plan = (ramp: RampForm, days = ALL) => {
  const ex = { scheduleDays: days, pastSchedules: [] }
  return stairs({ ex, ramp: { ...ramp, max: ramp.max! }, first: TODAY, dayOne: TODAY, ahead: dueDays(ex, TODAY, addDays(TODAY, 64)), hits: 0, moved: [], live: false })
}

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = () => {}
  window.history.replaceState(null, '', '/')
})
afterEach(() => vi.useRealTimers())

describe('Ombre going down', () => {
  it('a day at or under the target counts; over it, a miss or a blank holds', () => {
    expect([[], [4], [4, 2], [4, 4, 3, 3], [5, 5, 5], [4, null, 4], [4, 5]].map((v) => after(v).target)).toEqual([4, 4, 3, 2, 4, 3, 4])
  })
  it('stops at the stop, zero included, even when a step would pass it', () => {
    expect(after([0, 0, 0, 0, 0, 0, 0, 0])).toMatchObject({ target: 1, next: null })
    expect(after([4, 1], { step: 3, every: 1, max: 0 })).toMatchObject({ target: 0, next: null })
    expect(after([0], { start: 0.3, step: 0.1, every: 1, max: 0 }).target).toBe(0.2)
  })
  it('never changes the score, and says the target is a most', () => {
    const ex = coffee([4, 9, 4, 3])
    expect(analyze(ex, TODAY).resolved).toEqual(analyze({ ...ex, ramp: null }, TODAY).resolved)
    expect(analyze({ ...ex, logs: { ...ex.logs, [TODAY]: { done: true, note: '', value: 2, target: 3 } } }, TODAY)).toMatchObject({ down: true, todayValue: 'Cups: 2 · max 3' })
  })
  it('edited once it is at its goal, it still goes down', () => {
    store.reset({ experiments: [coffee([4, 4, 3, 3, 2, 2, 1])] })
    store.editExperiment('c', { title: 'Less coffee', days: ALL, where: '', why: '', measure: 'Cups', startOver: false, ramp: { start: 1, step: 1, every: 5, max: 1, down: true } }, TODAY)
    expect(first().ramp).toEqual({ start: 1, step: 1, every: 5, max: 1, down: true, from: TODAY })
    expect(analyze(first(), TODAY).down).toBe(true)
  })
})

describe('the staircase', () => {
  it('has a stair per target and says the day it gets there', () => {
    const v = plan({ start: 1, step: 1, every: 5, max: 5 })
    expect(v.steps.map((s) => s.value)).toEqual([1, 2, 3, 4, 5])
    expect(v.steps.map((s) => s.day)).toEqual(['Day 1', 'Day 6', 'Day 11', 'Day 16', 'Day 21'])
    expect(v).toMatchObject({ line: 'Reaches 5 on day 21', sub: 'Mon, Nov 30, if you hit every target', reaches: true })
    expect(plan({ start: 4, step: 1, every: 5, max: 1 }).steps.map((s) => s.value)).toEqual([4, 3, 2, 1])
  })
  it('counts only scheduled days', () => {
    expect(plan({ start: 1, step: 1, every: 5, max: 2 }, [1, 2, 3, 4, 5]).line).toBe('Reaches 2 on day 8') // Tue to Tue
  })
  it('says how far it gets when day 65 comes first', () => {
    const v = plan({ start: 1, step: 1, every: 20, max: 5 })
    expect(v).toMatchObject({ line: 'Only gets to 4 by day 65', sub: '5 would take until day 81', reaches: false })
    expect(v.steps.map((s) => s.state)).toEqual(['past', 'past', 'past', 'past', 'unreached'])
  })
  it('decimals: 1 to 2.1 by 0.1 is 12 stairs, not 13; past 10 the day labels go', () => {
    const v = plan({ start: 1, step: 0.1, every: 1, max: 2.1 })
    expect(v.count).toBe(12)
    expect(v.steps.every((s) => s.day === '')).toBe(true)
    expect(plan({ start: 0, step: 0.01, every: 1, max: 9999 }).steps).toHaveLength(60)
  })
  it('no days picked, or nothing to climb, is still drawn', () => {
    expect(plan({ start: 1, step: 1, every: 5, max: 5 }, []).line).toBe('')
    expect(plan({ start: 3, step: 1, every: 5, max: 3 })).toMatchObject({ count: 1, line: 'Stays at 3' })
  })
  it('steps in the sizes the target moves in', () => {
    expect([tapSize(null), tapSize({ start: 1, step: 1 }), tapSize({ start: 2, step: 0.5 }), tapSize({ start: 0.3, step: 0.1 }), tapSize({ start: 1, step: 0.33 })]).toEqual([1, 1, 0.5, 0.1, 0.01])
    expect([3, 1.5, 1, 0.5, 0.25, 0.1].map(stepLess)).toEqual([2, 1, 0.5, 0.25, 0.1, 0.1])
    expect([0.1, 0.25, 0.5, 1, 1.5].map(stepMore)).toEqual([0.25, 0.5, 1, 2, 2])
  })
})

describe('setting up the staircase', () => {
  let now: RampDraft
  function Setup({ from }: { from: RampDraft }) {
    const [r, setR] = useState(from)
    now = r
    return <StairSetup id="t" ramp={r} onChange={setR} days={ALL} first={TODAY} />
  }
  const box = (name: string) => screen.getByLabelText(name).parentElement!
  const drag = (name: string, by: number) => {
    fireEvent.pointerDown(box(name), { clientY: 200 })
    fireEvent.pointerMove(box(name), { clientY: 200 - by })
    fireEvent.pointerUp(box(name), { clientY: 200 - by })
  }

  it('the arrows work from a keyboard, and once per tap from a finger', () => {
    render(<Setup from={{ start: 1, step: 1, every: 5, max: 5 }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Stop at 5: up' }))
    expect(now.max).toBe(6)
    // jsdom puts every box at the top, so 0 is the up arrow. A tap ends in pointerup and then a click.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Stop at 6: up' }), { clientY: 0 })
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Stop at 6: up' }), { clientY: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Stop at 7: up' }))
    expect(now.max).toBe(7)
    fireEvent.click(screen.getByRole('button', { name: 'Start at 1: down' }))
    expect(now.start).toBe(0)
    fireEvent.keyDown(screen.getByLabelText('Start at'), { key: 'ArrowUp' })
    expect(now.start).toBe(1)
  })
  it('dragging moves a number by the step, and past the other end it turns round', () => {
    render(<Setup from={{ start: 1, step: 0.5, every: 5, max: 3 }} />)
    drag('Stop at', 32)
    expect(now.max).toBe(4)
    expect(screen.getByRole('button', { name: 'Go up' })).toHaveAttribute('aria-pressed', 'true')
    drag('Start at', 16 * 8)
    expect(now).toMatchObject({ start: 5, max: 4 })
    expect(screen.getByRole('button', { name: 'Go down' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Down by')).toBeInTheDocument()
  })
  it('Go down swaps the ends, and works when they are the same', () => {
    render(<Setup from={{ start: 1, step: 1, every: 5, max: 5 }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Go down' }))
    expect(now).toMatchObject({ start: 5, max: 1 })
    expect(screen.getByText('Reaches 1 on day 21')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Start at'), { target: { value: '1' } })
    expect(screen.getByRole('button', { name: 'Go down' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Go up' }))
    expect(now).toMatchObject({ start: 1, max: 5 })
  })
  it('takes decimals, but only whole days', () => {
    render(<Setup from={{ start: 1, step: 1, every: 5, max: 5 }} />)
    fireEvent.change(screen.getByLabelText('Stop at'), { target: { value: '2.' } })
    expect(screen.getByLabelText('Stop at')).toHaveValue('2.')
    fireEvent.change(screen.getByLabelText('Stop at'), { target: { value: '2.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Less: Up by' }))
    fireEvent.change(screen.getByLabelText('After days at target'), { target: { value: '3.5' } })
    expect(now).toMatchObject({ step: 0.5, max: 2.5, every: 3 })
  })
})

describe('on the screens', () => {
  const open = (ex: StoredExperiment) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
    store.reset({ experiments: [ex] })
    render(<App />)
  }
  it('starts one that goes down', () => {
    open(coffee([4, 4]))
    fireEvent.click(screen.getByRole('button', { name: /New Experiment/ }))
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'Less phone' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ombre' }))
    fireEvent.change(screen.getByLabelText('What will you measure?'), { target: { value: 'Hours' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go down' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start experiment' }))
    expect(store.getState().experiments[1].ramp).toEqual({ start: 5, step: 1, every: 7, max: 1, down: true, from: TODAY })
  })
  it('Home, Log and Analysis say at most; Analysis has the stairs and not the green chart', () => {
    open(coffee([4, 4, 3]))
    expect(screen.getByText(/At most 3/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Less coffee Day/ }))
    expect(screen.getByText('At most 3')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Going down from 4 to 1, now at 3' })).toBeInTheDocument()
    expect(screen.getByText('Reaches 1 on day 13')).toBeInTheDocument()
    expect(screen.queryByText('Sliding average over time')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Log today' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(screen.getByText('Target: at most 3')).toBeInTheDocument()
  })
  it('an old one with no stop still opens, saves other edits, and is asked nothing new', () => {
    open(coffee([1, 1, 2], { start: 1, max: null }))
    fireEvent.click(screen.getByRole('button', { name: /^Less coffee Day/ }))
    expect(screen.queryByText(/^Reaches/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change this experiment' }))
    expect(screen.getByLabelText('Stop at')).toHaveValue('')
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: 'New name' } })
    fireEvent.click(save)
    expect(first()).toMatchObject({ title: 'New name', ramp: { start: 1, max: null, from: START } })
  })
  it('other habits keep the green chart', () => {
    open({ ...coffee([1, 1]), ramp: null })
    fireEvent.click(screen.getByRole('button', { name: /^Less coffee Day/ }))
    expect(within(document.body).getByText('Sliding average over time')).toBeInTheDocument()
  })
})
