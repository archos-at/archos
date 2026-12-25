import { expect, it } from 'vitest'
import { titleOf } from './change-title'
import type { CadChangeRow } from './wire'

const windows = (count: number, from = 1): CadChangeRow[] =>
  Array.from({ length: count }, (_, at) => ({
    guid: `aaaaaaaa-0000-4000-8000-${String(from + at).padStart(12, '0')}`,
    type: 'Window', elementId: `F-${from + at}`, story: 1, action: 'set', field: 'WindowDoor_SillHeightFromAnchor', before: 0.6, after: 0.9,
  }))

it('counts in the title of a change the elements it writes, never those the person left out or Archicad works out along with it', () => {
  const along = windows(4, 20).map((row) => ({ ...row, action: 'modify' as const, field: 'WindowDoor_HeadHeightFromAnchor', follows: true as const }))
  const leftOut = windows(3, 8).map((row) => ({ ...row, guid: row.guid?.toUpperCase() ?? null }))
  const title = titleOf({ input: { title: '{count} Fenster bekommen 90 cm Parapethöhe' }, changes: [...windows(10), ...along], leftOutRows: leftOut })
  expect(title).toBe('7 Fenster bekommen 90 cm Parapethöhe')
})
