import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { changeFactsOf, changeItemOf, changeKindOf, changeTitle, movedBy } from './change-items'
import type { BackendChange } from './revision-items-backend'

const en = translatorFor(filesCopy, 'en')
const de = translatorFor(filesCopy, 'de')

const found = (overrides: Partial<BackendChange> = {}): BackendChange => ({
  page: 1,
  x: 0.97,
  y: 0.4,
  w: 0.08,
  h: 0.05,
  label: '',
  before_box: { x: 0.9, y: 0.4, w: 0.08, h: 0.05 },
  change: { figures: [], more_figures: 0, lines: 'changed', markup: null },
  area: null,
  guard: null,
  move: null,
  ...overrides,
})

const value = (before: string | null, after: string | null, kind: 'changed' | 'added' | 'removed' = 'changed') => ({
  figures: [{ kind, before, after }],
  more_figures: 0,
  lines: null,
  markup: null,
})

describe('changeTitle', () => {
  it.each([
    ['a value in an area', found({ area: 'Corridor', change: value('+6.15', '+6.12') }), 'Corridor +6.12, was +6.15'],
    ['a value nowhere named', found({ change: value('1.80 m', '2.10 m') }), '2.10 m, was 1.80 m'],
    ['a label removed', found({ area: 'Unit 10', change: value('Shaft', null, 'removed') }), 'Unit 10: Shaft removed'],
    ['a label added', found({ change: value(null, 'EI2 30-C', 'added') }), 'EI2 30-C added'],
    ['a piece moved, at the sheet’s scale', found({ area: 'Unit 9', move: { shift_mm: { x: 1, y: 0 }, shift_m: { x: 0.1, y: 0 }, scale: 100 } }), 'Unit 9: moved by 10 cm'],
    ['linework only', found({ area: 'Stair' }), 'Stair: lines changed'],
  ])('%s', (_, change, title) => {
    expect(changeTitle(en, change, 'en')).toBe(title)
  })

  it('says it in German for a German reader', () => {
    expect(changeTitle(de, found({ area: 'TOP 4', change: value('1.80', '2.10') }), 'de')).toBe('TOP 4: 2.10, war 1.80')
  })
})

describe('movedBy', () => {
  it('says metres beyond a metre, and millimetres on paper where the scale is not known', () => {
    expect(movedBy({ shift_mm: { x: 30, y: 40 }, shift_m: { x: 3, y: 4 }, scale: 100 }, 'en')).toBe('5 m')
    expect(movedBy({ shift_mm: { x: 3, y: 4 }, shift_m: null, scale: null }, 'en')).toBe('5 mm')
  })
})

describe('changeFactsOf', () => {
  it('names the kind for noting by kind, with the guard the comparison found', () => {
    expect(changeKindOf(found({ move: { shift_mm: { x: 1, y: 0 }, shift_m: null, scale: null } }))).toBe('moved')
    expect(changeKindOf(found({ change: value('a', 'b') }))).toBe('value')
    expect(changeKindOf(found())).toBe('drawing')
    expect(changeFactsOf(found({ area: 'Unit 4', guard: 'fire_rating', change: value('EI 30', 'EI 60') }), 4)).toEqual({
      revision: 4,
      guard: 'fire_rating',
      kind: 'value',
      area: 'Unit 4',
      before: 'EI 30',
      after: 'EI 60',
      beforeBox: null,
    })
  })

  it('keeps where a moved piece stood before as the dashed line, kept on the page', () => {
    const move = { before: { x: 0.95, y: 0.2, w: 0.1, h: 0.05 }, shift_mm: { x: 1, y: 0 }, shift_m: null, scale: null }
    expect(changeFactsOf(found({ move }), 4).beforeBox).toEqual({ x: 0.95, y: 0.2, w: 0.05, h: 0.05 })
    expect(changeFactsOf(found({ move: { ...move, before: undefined } }), 4).beforeBox).toBeNull()
  })
})

describe('changeItemOf', () => {
  it('is an item of kind change at the place, kept on the sheet, everyone in the review seeing it, traced to its comparison', () => {
    const item = changeItemOf(found({ area: 'Unit 4', change: value('1.80', '2.10') }), 3, {
      t: en,
      locale: 'en',
      revision: 4,
      olderRevision: 3,
      comparisonId: 'cmp-1',
    })
    expect(item).toMatchObject({
      kind: 'change',
      shape: 'region',
      page: 1,
      x: 0.97,
      sharedWith: ['*'],
      foundIn: 'cmp-1',
      foundAt: 3,
      title: 'Unit 4 2.10, was 1.80',
      body: '"1.80" now "2.10"',
      basis: 'Revision 3 laid over this one, page 1',
      assigneeUserId: null,
    })
    expect(item.w).toBeCloseTo(0.03)
  })
})
