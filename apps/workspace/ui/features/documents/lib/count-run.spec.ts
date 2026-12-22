// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { decidedRun, fallsBackToRoom, keptRun } from './count-run'
import type { ShownHit, SymbolCount } from './sheet-pointing'

const run = { run: 1, revision: 0, saved: false, savedAs: null }

describe('a kept count', () => {
  it('is no longer kept once a place is decided, so Keep saves the revised count', () => {
    const kept = keptRun(run, { run: 1, revision: 0 }, 'ann_1')
    expect(kept).toMatchObject({ saved: true, savedAs: 'ann_1' })
    expect(decidedRun(kept)).toMatchObject({ saved: false, savedAs: 'ann_1', revision: 1 })
  })

  it('marks only the count that started the save as kept', () => {
    expect(keptRun({ ...run, run: 2 }, { run: 1, revision: 0 }, 'ann_1')).toEqual({ ...run, run: 2 })
    expect(keptRun({ ...run, revision: 1 }, { run: 1, revision: 0 }, 'ann_1')).toMatchObject({ saved: false, savedAs: 'ann_1' })
  })
})

describe('a tap that falls back to the room', () => {
  const view = (read: boolean | null): SymbolCount => ({ kind: 'door', lookedFor: null, meaning: null, example: [0, 0, 1, 1], hits: [], kinds: [], read, exampleInLegend: false, notLookedAt: 0, leftOut: 0, unread: [] })
  const only: ShownHit[] = [{ box: [0.1, 0.1, 0.02, 0.02], sure: true, accepted: false, place: null, index: 0 }]
  const tapped = { asked: false, fallbackRoom: 3, revision: 0 }

  it('shows the room when the first answer found only the tapped symbol', () => {
    expect(fallsBackToRoom(tapped, true, view(true), only)).toBe(true)
  })

  it('never after a place was decided', () => {
    expect(fallsBackToRoom({ ...tapped, revision: 1 }, true, view(true), only)).toBe(false)
  })

  it('never replaces a failed or unread count, which keeps its Try again', () => {
    expect(fallsBackToRoom(tapped, true, null, [])).toBe(false)
    expect(fallsBackToRoom(tapped, true, view(false), [])).toBe(false)
  })

  it('never for words asked, or before the answer is in', () => {
    expect(fallsBackToRoom({ ...tapped, asked: true }, true, view(true), only)).toBe(false)
    expect(fallsBackToRoom(tapped, false, view(true), only)).toBe(false)
  })
})
