/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { CompareRegion } from '../types'
import { changeBeside, groupByPage, mergeAnswers, numberRegions, regionToPixels, regionsOnPage } from './regions'

const region = (over: Partial<CompareRegion> = {}): CompareRegion => ({
  page: 1,
  x: 0.25,
  y: 0.5,
  w: 0.5,
  h: 0.25,
  label: 'Wand',
  ...over,
})

describe('regionToPixels', () => {
  it('maps page shares to pixels on the page as drawn', () => {
    expect(regionToPixels(region(), { width: 800, height: 400 })).toEqual({
      left: 200,
      top: 200,
      width: 400,
      height: 100,
    })
  })
})

describe('numberRegions / regionsOnPage', () => {
  const all = numberRegions([region({ page: 1 }), region({ page: 2 }), region({ page: 1 })])

  it('numbers page by page, in the order given where nothing was triaged', () => {
    expect(all.map((entry) => [entry.number, entry.region.page, entry.index])).toEqual([
      [1, 1, 0],
      [2, 1, 2],
      [3, 2, 1],
    ])
  })

  it('keeps a region\'s number when only its page is shown', () => {
    expect(regionsOnPage(all, 1).map((entry) => entry.number)).toEqual([1, 2])
    expect(regionsOnPage(all, 2).map((entry) => entry.number)).toEqual([3])
    expect(regionsOnPage(all, 3)).toEqual([])
  })

  it('numbers what matters most first on a page, an untriaged change counted as mattering', () => {
    const triage = (matters: number) => ({ kind: 'sheet' as const, sure: 0.9, matters })
    const ranked = numberRegions([
      region({ label: 'Plankopf', triage: triage(0.1) }),
      region({ label: 'Tür', triage: triage(0.7) }),
      region({ label: 'Wand' }),
      region({ label: 'Maß', triage: triage(0.95) }),
    ])
    expect(ranked.map(({ number, region: r }) => [number, r.label])).toEqual([
      [1, 'Wand'],
      [2, 'Maß'],
      [3, 'Tür'],
      [4, 'Plankopf'],
    ])
  })
})

describe('mergeAnswers: marking a second page keeps the first', () => {
  it('adds page 2 to page 1 instead of replacing it, numbered in page order whatever was asked first', () => {
    const answers = new Map([
      [2, { regions: [region({ page: 2, label: 'Treppe' })], summary: [] }],
      [1, { regions: [region({ label: 'Wand' }), region({ label: 'Tür' })], summary: [] }],
    ])
    const merged = numberRegions(mergeAnswers(answers))
    expect(merged.map(({ number, region: r }) => [number, r.page, r.label])).toEqual([
      [1, 1, 'Wand'],
      [2, 1, 'Tür'],
      [3, 2, 'Treppe'],
    ])
  })

  it('holds a box to the page it was asked for', () => {
    const merged = mergeAnswers(new Map([[3, { regions: [region({ page: 1 })], summary: [] }]]))
    expect(merged[0]?.page).toBe(3)
  })
})

describe('groupByPage', () => {
  const numbered = numberRegions([
    region({ page: 1, label: 'Wand versetzt' }),
    region({ page: 2, label: 'Treppe' }),
    region({ page: 1, label: 'Tür gedreht' }),
  ])

  it('groups by page in page order and keeps the numbers', () => {
    const groups = groupByPage(numbered)
    expect(groups.map((group) => [group.page, group.rows.map((row) => row.number)])).toEqual([
      [1, [1, 2]],
      [2, [3]],
    ])
  })

  it('pairs each sentence with the box it was said of when importance reorders the boxes', () => {
    const ranked = numberRegions([
      region({ label: 'Plankopf', triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } }),
      region({ label: 'Wand', triage: { kind: 'layout', sure: 0.9, matters: 0.9 } }),
    ])
    const groups = groupByPage(ranked, new Map([[1, ['Index C statt B.', 'Die Wand ist versetzt.']]]))
    expect(groups[0]?.rows.map((row) => [row.number, row.region.label, row.sentence])).toEqual([
      [1, 'Wand', 'Die Wand ist versetzt.'],
      [2, 'Plankopf', 'Index C statt B.'],
    ])
  })

  it('pairs one sentence per box when the counts match, so nothing is said twice', () => {
    const groups = groupByPage(numbered, new Map([[1, ['Die Wand steht 60 cm weiter rechts.', 'Der Anschlag ist gedreht.']]]))
    expect(groups[0]?.rows.map((row) => row.sentence)).toEqual([
      'Die Wand steht 60 cm weiter rechts.',
      'Der Anschlag ist gedreht.',
    ])
    expect(groups[0]?.notes).toEqual([])
  })

  it('keeps unpaired sentences as notes and drops the ones that only repeat a label', () => {
    const groups = groupByPage(numbered, new Map([[1, ['Wand versetzt', 'Zwei Dinge geändert.', 'Ein drittes.']]]))
    expect(groups[0]?.rows.every((row) => row.sentence === undefined)).toBe(true)
    expect(groups[0]?.notes).toEqual(['Zwei Dinge geändert.', 'Ein drittes.'])
  })

  it('gives a page with sentences and no boxes its own group', () => {
    const groups = groupByPage([], new Map([[4, ['keine sichtbare Änderung']]]))
    expect(groups).toEqual([{ page: 4, rows: [], notes: ['keine sichtbare Änderung'] }])
  })
})

describe('changeBeside', () => {
  const numbered = numberRegions([region(), region({ page: 3 }), region({ page: 3, x: 0.1 }), region({ page: 5 })])
  const from = (page: number, pinned: number | null = null) => ({ page, pinned })

  it('goes on from the change in hand, and round past either end', () => {
    expect(changeBeside(numbered, from(1, 2), 1)).toBe(3)
    expect(changeBeside(numbered, from(1, 2), -1)).toBe(1)
    expect(changeBeside(numbered, from(5, 4), 1)).toBe(1)
    expect(changeBeside(numbered, from(1, 1), -1)).toBe(4)
  })

  it('starts from the page on screen when no change is in hand', () => {
    expect(changeBeside(numbered, from(2), 1)).toBe(2)
    expect(changeBeside(numbered, from(4), -1)).toBe(3)
    expect(changeBeside(numbered, from(6), 1)).toBe(1)
  })

  it('has nowhere to go without changes', () => {
    expect(changeBeside([], from(1), 1)).toBeNull()
  })
})
