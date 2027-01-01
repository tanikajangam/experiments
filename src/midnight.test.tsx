// Log keeps the day it was opened for: a log sent after midnight never lands on the new day.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { store, type StoredExperiment } from './store.ts'

const TODAY = '2026-11-10' // a Tuesday; yesterday is Monday Nov 9
const Y = '2026-11-09'

const retainer = (over: Partial<StoredExperiment> = {}): StoredExperiment => ({
  id: 'retainer',
  title: 'Wear my retainer',
  scheduleDays: [1, 2, 4, 5, 6],
  startDate: '2026-11-02',
  tracking: 'check',
  logs: {},
  ...over,
})

describe('Log keeps the day it was opened for', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    window.history.replaceState(null, '', '/')
    // Yesterday (Nov 9) is already logged, so only today's row is on Home.
    store.reset({ experiments: [retainer({ logs: { [Y]: { done: true, note: 'x' } } })] })
  })
  const logs = () => store.getState().experiments[0].logs

  it('opened at 11:59 pm and sent at 12:01 am, the note is saved on the day it was opened for', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 23, 59))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Wore it all night' } })
    vi.setSystemTime(new Date(2026, 10, 11, 0, 1))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(logs()[TODAY]).toEqual({ done: true, late: true, note: 'Wore it all night' })
    expect(logs()['2026-11-11']).toBeUndefined()
    expect(store.getState().problem?.message).toContain('saved for yesterday')
  })

  it('a yes for day 65, sent after midnight, still opens the celebration', () => {
    store.reset({ experiments: [retainer({ startDate: '2026-09-07', logs: { [Y]: { done: true, note: 'x' } } })] }) // day 65 is Tue, Nov 10
    vi.setSystemTime(new Date(2026, 10, 10, 23, 59))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Last one' } })
    vi.setSystemTime(new Date(2026, 10, 11, 0, 1))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(logs()[TODAY]).toEqual({ done: true, late: true, note: 'Last one' })
    expect(screen.getByText('You actually did it.')).toBeInTheDocument()
  })

  it('sent before midnight, it is an ordinary log', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 23, 58))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'On time' } })
    vi.setSystemTime(new Date(2026, 10, 10, 23, 59))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(logs()[TODAY]).toEqual({ done: true, note: 'On time' })
    expect(store.getState().problem).toBeNull()
  })

  it('a log already made is not changed after midnight, and it says why', () => {
    store.reset({ experiments: [retainer({ logs: { [Y]: { done: true, note: 'x' }, [TODAY]: { done: false, note: 'Forgot' } } })] })
    vi.setSystemTime(new Date(2026, 10, 10, 23, 59))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit today’s log: Wear my retainer' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    vi.setSystemTime(new Date(2026, 10, 11, 0, 1))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(logs()[TODAY]).toEqual({ done: false, note: 'Forgot' })
    expect(logs()['2026-11-11']).toBeUndefined()
    expect(store.getState().problem?.message).toContain('past midnight')
  })

  it('two days on, nothing is saved and it says why', () => {
    vi.setSystemTime(new Date(2026, 10, 10, 23, 59))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Done today: Wear my retainer' }))
    fireEvent.change(screen.getByLabelText('A note for future you'), { target: { value: 'Too late' } })
    vi.setSystemTime(new Date(2026, 10, 12, 9, 0))
    fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
    expect(logs()[TODAY]).toBeUndefined()
    expect(logs()['2026-11-12']).toBeUndefined()
    expect(store.getState().problem?.message).toContain('past midnight')
  })
})
