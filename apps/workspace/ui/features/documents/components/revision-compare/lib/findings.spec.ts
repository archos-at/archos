/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { CompareMove, CompareOpening } from '@/lib/documents/revision-compare-types'
import type { CompareRegion } from '../types'
import { findingCount, findingsOf, heldMoves, movedKind, NO_FINDINGS, shiftParts } from './findings'
import type { PageAnswer } from './regions'

const opening = (over: Partial<CompareOpening> = {}): CompareOpening => ({
  page: 1,
  x: 0.4,
  y: 0.4,
  w: 0.003,
  h: 0.03,
  tag: 'WD 01',
  size: '80/210',
  side: 'older',
  counterpart: 'opening',
  ...over,
})

const move = (over: Partial<CompareMove> = {}): CompareMove => ({
  page: 1,
  before: { x: 0.26, y: 0.53, w: 0.02, h: 0.02 },
  after: { x: 0.29, y: 0.53, w: 0.02, h: 0.02 },
  shift_mm: { x: 11, y: 0 },
  shift_m: null,
  scale: null,
  ...over,
})

const answer = (over: Partial<PageAnswer> = {}): PageAnswer => ({ regions: [], summary: [], ...over })

describe('findingsOf', () => {
  it('puts the openings against a wall apart from those the other plan opens too, each keyed by page and place', () => {
    const found = findingsOf(
      new Map([[1, answer({ openings: [opening(), opening({ tag: 'WD 05', counterpart: 'wall' }), opening({ tag: 'WD 06' })] })]]),
    )

    expect(found.openings.apart.map(({ opening: o }) => o.tag)).toEqual(['WD 05'])
    expect(found.openings.matched.map(({ opening: o }) => o.tag)).toEqual(['WD 01', 'WD 06'])
    expect(new Set([...found.openings.apart, ...found.openings.matched].map(({ key }) => key)).size).toBe(3)
    expect(findingCount(found)).toBe(3)
  })

  it('takes each move with the page it was answered for, and counts the pages that have any', () => {
    const found = findingsOf(new Map([[2, answer({ moves: [move({ page: 9 })] })], [1, answer({ openings: [opening()] })]]))

    expect(found.moves.map(({ move: m }) => m.page)).toEqual([2])
    expect(found.pages).toBe(2)
  })

  it('finds nothing on a picture comparison', () => {
    expect(findingsOf(new Map([[1, answer()]]))).toBe(NO_FINDINGS)
  })
})

describe('shiftParts', () => {
  it('says the shift in metres of the building when the scale held, else on the sheet', () => {
    expect(shiftParts(move({ shift_m: { x: 1.1, y: 0 }, scale: 100 }))).toEqual({ unit: 'm', parts: [{ direction: 'right', value: 1.1 }] })
    expect(shiftParts(move())).toEqual({ unit: 'mm', parts: [{ direction: 'right', value: 11 }] })
  })

  it('names both axes the piece went along, up the sheet as up, and leaves out one it barely moved on', () => {
    expect(shiftParts(move({ shift_mm: { x: -3, y: -6 } })).parts).toEqual([
      { direction: 'left', value: 3 },
      { direction: 'up', value: 6 },
    ])
    expect(shiftParts(move({ shift_mm: { x: 0.2, y: 4 } })).parts).toEqual([{ direction: 'down', value: 4 }])
  })
})

describe('movedKind', () => {
  const region = (over: Partial<CompareRegion> = {}): CompareRegion => ({ page: 1, x: 0.25, y: 0.5, w: 0.1, h: 0.1, label: 'Tür', ...over })

  it('names what moved as the marked place around it, the one that matters most', () => {
    const regions = [
      region({ triage: { kind: 'label', sure: 0.9, matters: 0.2 } }),
      region({ triage: { kind: 'opening', sure: 0.9, matters: 0.9 } }),
    ]
    expect(movedKind(move(), regions)).toBe('opening')
  })

  it('names nothing from a place elsewhere, on another page, or without a kind', () => {
    expect(movedKind(move(), [region({ x: 0.8, triage: { kind: 'opening', sure: 1, matters: 1 } })])).toBeNull()
    expect(movedKind(move(), [region({ page: 2, triage: { kind: 'opening', sure: 1, matters: 1 } })])).toBeNull()
    expect(movedKind(move(), [region()])).toBeNull()
  })

  it('names nothing from a place the move only passes over, between its old and new place', () => {
    const far = move({ before: { x: 0.1, y: 0.53, w: 0.02, h: 0.02 }, after: { x: 0.7, y: 0.53, w: 0.02, h: 0.02 } })
    expect(movedKind(far, [region({ x: 0.4, triage: { kind: 'layout', sure: 1, matters: 1 } })])).toBeNull()
    expect(movedKind(far, [region({ x: 0.68, triage: { kind: 'opening', sure: 1, matters: 1 } })])).toBe('opening')
  })
})

describe('heldMoves', () => {
  const numbered = (number: number, over: Partial<CompareRegion>) => ({
    number,
    index: number - 1,
    region: { page: 1, x: 0.25, y: 0.5, w: 0.1, h: 0.1, label: 'Tür', ...over },
  })

  it('says a move in the most important change its old or new place meets, and lists the rest on their own', () => {
    const minor = numbered(1, { triage: { kind: 'label', sure: 0.9, matters: 0.2 } })
    const door = numbered(2, { triage: { kind: 'opening', sure: 0.9, matters: 0.9 } })
    const away = { key: 'move-1-1', move: move({ before: { x: 0.8, y: 0.1, w: 0.02, h: 0.02 }, after: { x: 0.85, y: 0.1, w: 0.02, h: 0.02 } }) }
    const near = { key: 'move-1-0', move: move() }

    const { held, loose } = heldMoves([near, away], [minor, door])

    expect([...held]).toEqual([[2, [near]]])
    expect(loose).toEqual([away])
  })

  it('holds no move of another page', () => {
    const found = { key: 'move-2-0', move: move({ page: 2 }) }

    expect(heldMoves([found], [numbered(1, {})]).loose).toEqual([found])
  })
})
