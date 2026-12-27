// Decimals on a Metric habit's number: the rule, and typing, stepping and saving on Log.
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import App from './App.tsx'
import { parseNumber } from './lib/consistency.ts'
import { store } from './store.ts'

it('reads what the iPhone keypad types: a point or a comma, two decimals at most', () => {
  expect(['2.5', '2,5', '2.', '.5', '2.567', '1.2.3', '12a', '', '.', '123456'].map((t) => parseNumber(t).value)).toEqual([2.5, 2.5, 2, 0.5, 2.56, 1.2, 12, null, null, 1234])
  expect(parseNumber('2.').text).toBe('2.')
})

it('Log asks for the decimal keypad, and typing, + and saving keep the decimals and the earlier logs', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 10, 13, 0))
  const logs = { '2026-11-09': { done: true, note: 'Before', value: 25 } }
  store.reset({ experiments: [{ id: 'w', title: 'Water', scheduleDays: [0, 1, 2, 3, 4, 5, 6], startDate: '2026-11-09', where: '', why: '', tracking: 'metric', measure: 'Litres', logs }] })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Done today: Water' }))
  const input = screen.getByLabelText('Litres')
  expect(input).toHaveAttribute('inputmode', 'decimal')
  fireEvent.change(input, { target: { value: '2.' } })
  expect(input).toHaveValue('2.')
  fireEvent.change(input, { target: { value: '2.1' } })
  fireEvent.click(screen.getByRole('button', { name: 'One more' }))
  expect(input).toHaveValue('3.1')
  fireEvent.click(screen.getByRole('button', { name: 'Log it' }))
  expect(store.getState().experiments[0].logs).toMatchObject({ ...logs, '2026-11-10': { done: true, value: 3.1 } })
  vi.useRealTimers()
})
