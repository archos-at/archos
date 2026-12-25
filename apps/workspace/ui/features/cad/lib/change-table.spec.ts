import { describe, expect, it } from 'vitest'
import type { CadChangeRow } from '@/lib/cad/wire'
import { withPlacesTogether } from './change-table'

const row = (field: string, before: unknown, after: unknown, guid = 'wall'): CadChangeRow =>
  ({ guid, elementId: guid, type: 'Wall', story: 0, action: 'modify', field, before, after }) as CadChangeRow
const told = (rows: CadChangeRow[]): unknown[] => withPlacesTogether(rows).map(({ guid, field, after }) => [guid, field, after])

describe('places on the card', () => {
  it('tells a wall of which both ends go the same way once, with how far it goes', () => {
    const across = [row('begCoordinate.x', 1, 4), row('begCoordinate.y', 0, 4), row('endCoordinate.x', 9, 12), row('endCoordinate.y', 0, 4)]
    expect(told(across)).toEqual([['wall', 'moveVector', 5]])
  })
})
