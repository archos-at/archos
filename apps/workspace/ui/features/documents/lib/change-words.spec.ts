// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { room } from '../components/document-view/plan-rooms.fixtures'
import { changeWords, placeOf, placedPages } from './change-words'
import { changeRow } from './revision-change-list.fixtures'
import type { ChangePage } from './revision-change-list'

const inKitchen = { x: 0.2, y: 0.2, w: 0.04, h: 0.04 }
const outside = { x: 0.8, y: 0.8, w: 0.04, h: 0.04 }

describe('a change in words', () => {
  it('puts its place first and its value as before → after', () => {
    const change = changeRow('chg', { area: null, words: '2,30, war 1,20', figures: [{ kind: 'changed', before: '1,20', after: '2,30' }] })
    expect(changeWords(change, '0.05 Bad')).toBe('0.05 Bad · 1,20 → 2,30')
  })

  it('names the area the rule read before a room, and drops it from the rule’s own words', () => {
    const change = changeRow('chg', { area: 'Bad', words: 'Bad: Linien neu', figures: [] })
    expect(changeWords(change, '0.05 Bad')).toBe('Bad · Linien neu')
  })

  it('keeps a move, words already arrowed and words the model wrote as they are', () => {
    const moved = changeRow('a', { area: null, words: 'Um 1,1 m verschoben', shiftMm: { x: 1100, y: 0 }, figures: [{ kind: 'changed', before: '1', after: '2' }] })
    const arrowed = changeRow('b', { area: null, words: 'Tür 80 → 90 cm' })
    const model = changeRow('c', { area: null, words: 'Tür im Bad breiter', wordsBy: 'model' })
    expect(changeWords(moved, null)).toBe('Um 1,1 m verschoben')
    expect(changeWords(arrowed, null)).toBe('Tür 80 → 90 cm')
    expect(changeWords(model, '0.05 Bad')).toBe('Tür im Bad breiter')
  })
})

describe('the place of a change', () => {
  it('is the read room its middle lies in, as the stamp names it', () => {
    expect(placeOf({ newerBox: inKitchen }, [room()])).toBe('1.01 Küche')
    expect(placeOf({ newerBox: outside }, [room()])).toBeNull()
  })

  it('is set before each change of a page that has read rooms', () => {
    const page = { page: 1, changes: [changeRow('chg', { area: null, newerBox: inKitchen, words: 'Linien neu', figures: [] })] }
    const [placed] = placedPages([page as unknown as ChangePage], [{ page: 1, rooms: [room()] } as never])
    expect(placed?.changes[0]?.words).toBe('1.01 Küche · Linien neu')
  })
})
