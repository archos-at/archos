import { describe, expect, it } from 'vitest'
import { titleOf, type TitledChange } from './change-title'
import { revertTitle } from './change-undo'
import type { CadChangeRow } from './wire'

const SILL = 'WindowDoor_SillHeightFromAnchor'
const windows = (count: number, from = 1): CadChangeRow[] =>
  Array.from({ length: count }, (_, at) => ({
    guid: `aaaaaaaa-0000-4000-8000-${String(from + at).padStart(12, '0')}`,
    type: 'Window', elementId: `F-${from + at}`, story: 1, action: 'set', field: SILL, before: 0.6, after: 0.9,
  }))
const sills = (over: Partial<TitledChange> = {}): TitledChange => ({
  input: { title: '{count} Fenster im 1. OG bekommen 90 cm Parapethöhe' },
  changes: windows(10),
  leftOutRows: [],
  ...over,
})

describe('the title of a change', () => {
  it('counts the elements the change writes, never those the person left out', () => {
    expect(titleOf(sills())).toBe('10 Fenster im 1. OG bekommen 90 cm Parapethöhe')
    const leftOut = windows(3, 8).map((row) => ({ ...row, guid: row.guid?.toUpperCase() ?? null }))
    expect(titleOf(sills({ leftOutRows: leftOut }))).toBe('7 Fenster im 1. OG bekommen 90 cm Parapethöhe')
  })

  it('counts an element with several values once', () => {
    const both = windows(2).flatMap((row) => [row, { ...row, field: 'WindowDoor_Width', before: 1, after: 1.2 }])
    expect(titleOf(sills({ changes: both }))).toBe('2 Fenster im 1. OG bekommen 90 cm Parapethöhe')
  })

  it('names the step that takes it back with the same number', () => {
    expect(revertTitle(sills({ leftOutRows: windows(3, 8) }))).toBe('↩ 7 Fenster im 1. OG bekommen 90 cm Parapethöhe')
  })

  it('keeps a title that names no number as the agent wrote it', () => {
    expect(titleOf(sills({ input: { title: 'Parapethöhe 90 cm im 1. OG' }, leftOutRows: windows(3, 8) }))).toBe('Parapethöhe 90 cm im 1. OG')
  })
})
