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

  it('tells the end of a wall that alone moves as an end', () => {
    expect(told([row('endCoordinate.x', 4, 4.5)])).toEqual([['wall', 'endCoordinate', 0.5]])
    expect(told([row('begCoordinate.x', 0, 1), row('endCoordinate.x', 4, 6)])).toEqual([['wall', 'begCoordinate', 1], ['wall', 'endCoordinate', 2]])
  })

  it('tells what stands at one point as a whole, each element for itself, and leaves the rest as it is', () => {
    const layer = row('ModelView_LayerName', 'A', 'B')
    const rows = [row('position.x', 0, 3, 'one'), row('position.y', 0, 4, 'one'), row('position.x', 1, 2, 'two'), layer]
    expect(told(rows)).toEqual([['one', 'moveVector', 5], ['two', 'moveVector', 1], ['wall', 'ModelView_LayerName', 'B']])
  })
})
