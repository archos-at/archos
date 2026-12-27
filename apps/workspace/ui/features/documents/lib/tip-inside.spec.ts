// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { tipInside } from './tip-inside'

const PANEL = { left: 700, top: 60, right: 1020, bottom: 760 }

describe('tipInside', () => {
  it('leaves a tip that fits where it hangs', () => {
    expect(tipInside({ left: 800, top: 400, right: 960, bottom: 424 }, PANEL)).toEqual({ dx: 0, above: false })
  })

  it('moves a tip that runs past the panel’s right edge back inside, 8px from it (t6-5-ready-dark-tablet-side320)', () => {
    expect(tipInside({ left: 840, top: 400, right: 1060, bottom: 424 }, PANEL)).toEqual({ dx: -48, above: false })
  })

  it('never moves it past the left edge: a tip wider than the panel keeps its start in view', () => {
    expect(tipInside({ left: 720, top: 400, right: 1100, bottom: 424 }, PANEL).dx).toBe(-12)
  })

  it('stands over its pin when it would run past the bottom', () => {
    expect(tipInside({ left: 800, top: 740, right: 960, bottom: 764 }, PANEL).above).toBe(true)
  })
})
