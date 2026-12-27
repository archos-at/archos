// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import type { AnswerView } from '@/lib/drawing-reviews/changes-wire'
import {
  carriedMeta,
  changesHeader,
  changesState,
  detectsFrom,
  failureReasons,
  axisSpan,
  groupChanges,
  lensSplit,
  touchedIds,
} from './revision-changes'

const item = (id: string, fields: Partial<AnnotationView> = {}) => ({ id, kind: 'defect', status: 'open', ...fields }) as AnnotationView
const change = (id: string, area: string | null, guard: 'level' | 'dimension' | 'fire_rating' | null = null, noted: string[] = []) =>
  item(id, {
    kind: 'change',
    change: { revision: 4, guard, kind: 'value', area, before: null, after: null },
    notedBy: noted.map((personId) => ({ personId, name: null, notedAt: '2026-12-16T09:00:00Z' })),
  })
const answer = (annotationId: string, state: AnswerView['state']): AnswerView => ({ annotationId, state, placed: null })

const ANNOTATIONS = [
  item('11', { doneBy: 'anna', doneByName: 'Anna Berger' }),
  item('13', { doneBy: 'anna', doneByName: 'Anna Berger' }),
  item('15'),
  item('17'),
  item('18'),
  change('23', 'Unit 4'),
  change('24', 'Corridor', 'level', ['jakob']),
  change('25', 'Unit 9'),
  change('26', 'Unit 10'),
]
const CHANGES = {
  answers: [answer('11', 'changed_here'), answer('13', 'changed_here'), answer('15', 'no_change_here'), answer('17', 'not_found')],
  revision: { number: 4, olderNumber: 3, uploadedBy: 'anna', uploadedByName: 'Anna Berger', uploadedAt: '2026-12-15T09:00:00Z' },
}

describe('changesHeader (v11)', () => {
  it('counts every change the revision made, asked or not, and what the reader still notes', () => {
    expect(changesHeader(ANNOTATIONS, CHANGES, 'me')).toEqual({ changes: 6, toNote: 4, olderNumber: 3 })
    expect(changesHeader(ANNOTATIONS, CHANGES, 'jakob')).toMatchObject({ toNote: 3 })
  })
})

describe('the lens', () => {
  it('narrows a list to what the revision touched and counts the rest, so no open work drops out of a count', () => {
    const waiting = ANNOTATIONS.filter((annotation) => annotation.kind !== 'change')
    const { inLens, also } = lensSplit(waiting, touchedIds(ANNOTATIONS, CHANGES))
    expect(inLens.map((mark) => mark.id)).toEqual(['11', '13', '15', '17'])
    expect(also.map((mark) => mark.id)).toEqual(['18'])
    expect(inLens.length + also.length).toBe(waiting.length)
  })
})

describe('carriedMeta (v3, v20)', () => {
  it.each([
    ['11', 'doneChangedHere', 'quiet', false],
    ['15', 'noChangeHere', 'quiet', false],
    ['17', 'notFound', 'warning', true],
  ])('item %s reads %s', (id, key, tone, placeAgain) => {
    const annotation = ANNOTATIONS.find((one) => one.id === id)!
    expect(carriedMeta(annotation, CHANGES.answers, 'aligned')).toEqual({ key, values: {}, tone, placeAgain })
  })

  it('warns in ochre when a done correction left the sheet unchanged at its place', () => {
    expect(carriedMeta(item('15', { doneBy: 'anna' }), CHANGES.answers, 'aligned')).toMatchObject({ key: 'doneNoChange', tone: 'warning' })
  })

  it('follows a pin the revision drew elsewhere', () => {
    expect(carriedMeta(item('13'), [answer('13', 'drawn_elsewhere')], 'aligned')).toMatchObject({ key: 'drawnElsewhere' })
  })

  it('says "not checked" for a done item while the revision could not be compared, and nothing for one not done', () => {
    expect(carriedMeta(ANNOTATIONS[0], CHANGES.answers, 'failed')).toEqual({ key: 'notChecked', values: { name: 'Anna Berger' }, tone: 'quiet', placeAgain: false })
    expect(carriedMeta(item('18'), CHANGES.answers, 'failed')).toBeNull()
  })
})

describe('groupChanges (v21)', () => {
  const many = [change('1', 'Unit 4'), change('2', 'Unit 4', 'fire_rating'), change('3', 'Corridor'), change('4', null), change('5', 'Unit 4'), change('6', 'Unit 1')]

  it('groups by area, the biggest first, the unnamed places last, counting what needs a look', () => {
    const groups = groupChanges(many, 'area')
    expect(groups.map((group) => [group.area, group.items.length, group.guarded])).toEqual([
      ['Unit 4', 3, 1],
      ['Corridor', 1, 0],
      ['Unit 1', 1, 0],
      [null, 1, 0],
    ])
  })

  it('groups by kind, a guard naming the kind', () => {
    expect(groupChanges(many, 'kind').map((group) => [group.kind, group.items.length])).toEqual([
      ['value', 5],
      ['fire_rating', 1],
    ])
  })
})

describe('the alignment, in words', () => {
  it('spans the grid numbers then letters', () => {
    expect(axisSpan(['A', '7', '1', 'D', '3', 'B'])).toEqual({ numbers: '1–7', letters: 'A–D' })
    expect(axisSpan([])).toEqual({ numbers: null, letters: null })
  })

  it('says the smallest shift seen in the building where the scale holds, else on paper', () => {
    expect(detectsFrom({ detectsFromMm: 1, scale: 100 })).toEqual({ value: 10, unit: 'cm' })
    expect(detectsFrom({ detectsFromMm: 1, scale: 1000 })).toEqual({ value: 1, unit: 'm' })
    expect(detectsFrom({ detectsFromMm: 1, scale: null })).toEqual({ value: 1, unit: 'mm_paper' })
  })

  it('names each reason once, and only for pages that failed', () => {
    const grid = { reason: 'axes_unread' as const, side: 'newer' as const, count: null }
    expect(
      failureReasons([
        { state: 'failed', reasons: [grid] },
        { state: 'failed', reasons: [grid, { reason: 'page_size', side: null, count: null }] },
        { state: 'aligned', reasons: [{ reason: 'few_shared', side: null, count: 2 }] },
      ])
    ).toEqual([grid, { reason: 'page_size', side: null, count: null }])
  })

  it('is failed while any page failed, pending while one runs', () => {
    expect(changesState([])).toBe('none')
    expect(changesState([{ state: 'aligned' }, { state: 'pending' }])).toBe('pending')
    expect(changesState([{ state: 'pending' }, { state: 'failed' }])).toBe('failed')
  })
})
