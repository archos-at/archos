import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import {
  askedBy,
  carriedHere,
  changePages,
  comparedSummary,
  cropWindow,
  fassungName,
  listedChanges,
  marksOn,
  pageWord,
} from './revision-change-list'
import { changeRow, changesResponse, comparisonRow } from './revision-change-list.fixtures'

const reason = (code: 'too_different' | 'scanned' | 'page_missing' | 'few_shared', count: number | null = null) => ({
  reason: code,
  side: null,
  count,
})

describe('changePages', () => {
  it('lists each page in page order, its changes in reading order, and none on a page that did not align', () => {
    const pages = changePages(
      changesResponse(
        [comparisonRow(2, { state: 'failed', reasons: [reason('too_different', 23)] }), comparisonRow(1)],
        [
          changeRow('c-late', { foundAt: 3 }),
          changeRow('c-early', { foundAt: 0 }),
          changeRow('c-redrawn', { page: 2, foundAt: 0 }),
        ]
      )
    )

    expect(pages.map((page) => [page.page, page.word, page.changes.map((change) => change.id)])).toEqual([
      [1, 'aligned', ['c-early', 'c-late']],
      [2, 'redrawn', []],
    ])
    expect(listedChanges(pages).map((change) => change.id)).toEqual(['c-early', 'c-late'])
    expect(marksOn(pages, 2)).toEqual([])
    expect(marksOn(pages, 3)).toEqual([])
  })

  it('names why a page holds no changes', () => {
    expect(pageWord({ state: 'pending', reasons: [] })).toBe('pending')
    expect(pageWord({ state: 'failed', reasons: [reason('scanned')] })).toBe('scan')
    expect(pageWord({ state: 'failed', reasons: [reason('page_missing')] })).toBe('new_sheet')
    expect(pageWord({ state: 'failed', reasons: [reason('few_shared')] })).toBe('failed')
  })
})

describe('comparedSummary', () => {
  it('counts the listed changes and the Brandschutz ones, with the Index the title blocks print', () => {
    const pages = changePages(
      changesResponse(
        [comparisonRow(1), comparisonRow(2, { state: 'failed', reasons: [reason('too_different', 40)] })],
        [changeRow('a'), changeRow('b', { guard: 'fire_rating', foundAt: 1 }), changeRow('c', { guard: 'level', foundAt: 2 })]
      )
    )
    expect(comparedSummary(pages)).toEqual({ state: 'compared', changes: 3, guarded: 1, declared: { before: 'A', after: 'B' } })
  })

  it('is pending while any page is, and a scan when every page is one', () => {
    expect(comparedSummary(changePages(changesResponse([comparisonRow(1), comparisonRow(2, { state: 'pending' })], []))).state).toBe(
      'pending'
    )
    const scan = comparisonRow(1, { state: 'failed', reasons: [reason('scanned')], declared: null })
    expect(comparedSummary(changePages(changesResponse([scan], [])))).toMatchObject({ state: 'scan', declared: { before: null, after: null } })
    expect(comparedSummary([]).state).toBe('none')
  })
})

describe('fassungName', () => {
  it('prefers the printed Index, then the number', () => {
    expect(fassungName('B', 2)).toEqual({ index: 'B' })
    expect(fassungName(null, 2)).toEqual({ number: 2 })
    expect(fassungName('', null)).toBeNull()
  })
})

const anmerkung = (id: string, fields: Partial<AnnotationView> = {}) => ({ id, status: 'open', number: 7, ...fields }) as AnnotationView

describe('carriedHere and askedBy', () => {
  it('keeps only open Anmerkungen the arrival carried', () => {
    const marks = [
      anmerkung('carried', { canUndoCarry: true, carryPlace: 'placed' }),
      anmerkung('closed', { canUndoCarry: true, status: 'resolved' }),
      anmerkung('own'),
    ]
    expect(carriedHere(marks).map((mark) => mark.id)).toEqual(['carried'])
  })

  it('finds the open Anmerkung the comparison answered with a change at the place of this one, and nothing once it is settled', () => {
    const marks = [anmerkung('a-7'), anmerkung('a-8', { status: 'resolved' }), anmerkung('a-9')]
    const at = (annotationId: string, state: 'changed_here' | 'no_change_here', x: number, page = 1) => ({
      annotationId,
      state,
      placed: { page, x, y: 0.3, w: 0.05, h: 0.05 },
    })
    const change = { page: 1, newerBox: { x: 0.4, y: 0.3, w: 0.05, h: 0.04 } }
    expect(askedBy(change, [at('a-7', 'changed_here', 0.42)], marks)?.number).toBe(7)
    expect(askedBy(change, [at('a-8', 'changed_here', 0.42)], marks)).toBeNull()
    expect(askedBy(change, [at('a-9', 'no_change_here', 0.42)], marks)).toBeNull()
    expect(askedBy(change, [at('a-7', 'changed_here', 0.7)], marks)).toBeNull()
    expect(askedBy(change, [at('a-7', 'changed_here', 0.42, 2)], marks)).toBeNull()
  })
})

describe('cropWindow', () => {
  it('grows a small box to a readable window that stays on the page', () => {
    const window = cropWindow({ x: 0.98, y: 0.0, w: 0.01, h: 0.01 })
    expect(window.w).toBeCloseTo(0.08)
    expect(window.x + window.w).toBeLessThanOrEqual(1)
    expect(window.y).toBe(0)
  })

  it('keeps a margin of context around a large box', () => {
    const window = cropWindow({ x: 0.2, y: 0.2, w: 0.4, h: 0.2 })
    expect(window.x).toBeCloseTo(0.12)
    expect(window.w).toBeCloseTo(0.56)
  })
})
