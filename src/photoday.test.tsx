// The photo day page starts as high as every other screen (the Dec 11 tweak: TOP, not the
// prototype's 48 px). jsdom drops TOP's calc(env(...)) value, so this checks the old fixed 48 px is gone.
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { analyze } from './lib/consistency.ts'
import { PhotoDay } from './screens/PhotoDay.tsx'
import type { StoredExperiment } from './store.ts'

const TODAY = '2026-11-10'
const ex: StoredExperiment = {
  id: 'meals-pic',
  title: 'Eat 3 meals a day',
  scheduleDays: [0, 1, 2, 3, 4, 5, 6],
  startDate: '2026-11-02',
  tracking: 'picture',
  photoTarget: 3,
  photos: [],
  logs: {},
}
const nothing = () => {}

it('nothing above the back button on the photo day page is a fixed 48 px', () => {
  render(<PhotoDay a={analyze(ex, TODAY)} day={TODAY} today={TODAY} onBack={nothing} onCamera={nothing} onDelete={nothing} />)
  for (let el: HTMLElement | null = screen.getByRole('button', { name: 'Back' }); el; el = el.parentElement) {
    expect(el.style.paddingTop).not.toBe('48px')
    expect(el.style.marginTop).not.toBe('48px')
  }
})
