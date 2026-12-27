import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import {
  askedBy,
  carriedHere,
  changePages,
  comparedSummary,
  foundNoChange,
  cropOf,
  revisionName,
  listedChanges,
  marksOn,
  pageWord,
} from './revision-change-list'
import { changeRow, changesResponse, comparisonRow } from './revision-change-list.fixtures'

const reason = (code: 'too_different' | 'scanned' | 'page_missing' | 'few_shared' | 'not_a_drawing', count: number | null = null) => ({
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
    expect(comparedSummary(pages)).toEqual({
      state: 'compared',
      changes: 3,
      guarded: 1,
      declared: { before: 'A', after: 'B' },
      everythingCompared: false,
      broke: false,
    })
  })

  it('counts the changes a page left out of the list, as the inbox does', () => {
    const pages = changePages(changesResponse([comparisonRow(1, { leftOut: 4 })], [changeRow('a')]))
    expect(comparedSummary(pages).changes).toBe(5)
  })

  it('says a sheet was not compared when no page could be laid on the other', () => {
    const failed = comparisonRow(1, { state: 'failed', reasons: [reason('not_a_drawing')] })
    expect(comparedSummary(changePages(changesResponse([failed], [])))).toMatchObject({ state: 'notCompared', changes: 0 })
  })

  it('finds no change only when every page was laid on the other and nothing was counted', () => {
    const aligned = changePages(changesResponse([comparisonRow(1), comparisonRow(2)], []))
    expect(foundNoChange(comparedSummary(aligned))).toBe(true)
    const oneFailed = changePages(
      changesResponse([comparisonRow(1), comparisonRow(2, { state: 'failed', reasons: [reason('not_a_drawing')] })], [])
    )
    expect(foundNoChange(comparedSummary(oneFailed))).toBe(false)
    const leftOut = changePages(changesResponse([comparisonRow(1, { leftOut: 2 })], []))
    expect(foundNoChange(comparedSummary(leftOut))).toBe(false)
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

describe('revisionName', () => {
  it('prefers the printed Index, then the number', () => {
    expect(revisionName('B', 2)).toEqual({ index: 'B' })
    expect(revisionName(null, 2)).toEqual({ number: 2 })
    expect(revisionName('', null)).toBeNull()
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

  it('finds the copy a carry across documents made of the Anmerkung the older Fassung asked', () => {
    const copy = anmerkung('copy-on-newer', {
      number: 12,
      carriedFrom: { annotationId: 'a-7', documentId: 'doc-older', number: 7, documentName: 'EG_A.pdf' },
    })
    const change = { page: 1, newerBox: { x: 0.4, y: 0.3, w: 0.05, h: 0.04 } }
    const answer = { annotationId: 'a-7', state: 'changed_here' as const, placed: { page: 1, x: 0.42, y: 0.3, w: 0.05, h: 0.05 } }
    expect(askedBy(change, [answer], [copy])?.id).toBe('copy-on-newer')
  })
})

describe('cropOf', () => {
  const square = { width: 1000, height: 1000 }
  const frame = { width: 136, height: 160 }
  const holds = (outer: { x: number; y: number; w: number; h: number }, inner: typeof outer) =>
    outer.x <= inner.x + 1e-9 &&
    outer.y <= inner.y + 1e-9 &&
    outer.x + outer.w >= inner.x + inner.w - 1e-9 &&
    outer.y + outer.h >= inner.y + inner.h - 1e-9

  it('grows a small box to a readable window that stays on the page', () => {
    const { window } = cropOf({ x: 0.98, y: 0.0, w: 0.01, h: 0.01 }, square, frame)
    expect(window.h).toBeCloseTo(0.08)
    expect(window.x + window.w).toBeLessThanOrEqual(1)
    expect(window.y).toBe(0)
  })

  it('keeps a margin of context around a large box', () => {
    const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.3 }
    const { window } = cropOf(box, square, frame)
    expect(window.x).toBeCloseTo(0.12)
    expect(window.w).toBeCloseTo(0.56)
    expect(holds(window, box)).toBe(true)
  })

  it('shows all of a tall change inside the frame, narrower rather than cut', () => {
    const box = { x: 0.5, y: 0.1, w: 0.02, h: 0.6 }
    const crop = cropOf(box, square, frame)
    expect(holds(crop.window, box)).toBe(true)
    expect(crop.height).toBeCloseTo(frame.height)
    expect(crop.width).toBeLessThanOrEqual(frame.width)
    expect(crop.width / crop.height).toBeCloseTo(crop.window.w / crop.window.h)
  })

  it('gives a flat change room above and below, never a sliver', () => {
    const box = { x: 0.1, y: 0.5, w: 0.6, h: 0.005 }
    const crop = cropOf(box, square, frame)
    expect(holds(crop.window, box)).toBe(true)
    expect(crop.width).toBeCloseTo(frame.width)
    expect(crop.height).toBeGreaterThanOrEqual(frame.width / 2 - 1e-9)
  })

  it('draws the page at its own proportions on a landscape sheet', () => {
    const crop = cropOf({ x: 0.4, y: 0.4, w: 0.05, h: 0.05 }, { width: 1684, height: 1190 }, frame)
    expect(crop.width / crop.height).toBeCloseTo((crop.window.w * 1684) / (crop.window.h * 1190))
    expect(crop.width).toBeLessThanOrEqual(frame.width + 1e-9)
    expect(crop.height).toBeLessThanOrEqual(frame.height + 1e-9)
  })
})
