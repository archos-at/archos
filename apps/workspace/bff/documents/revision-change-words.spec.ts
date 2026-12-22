// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { changeWords, factsWords, wordedRegions } from './revision-change-words'

const t = (key: string, values?: Record<string, string | number>): string =>
  values ? `${key}(${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(',')})` : key

describe('a change read from the drawings, in the reader’s words', () => {
  it('words a changed dimension and the lines around it', () => {
    const change = { figures: [{ kind: 'changed' as const, before: '3,51', after: '3,26' }], more_figures: 0, lines: 'changed' as const, markup: null }
    expect(changeWords(t, change)).toBe('Compare.figureChanged(before=3,51,after=3,26), compare.lines.changed')
  })

  it('names a markup over the PDF as one, whatever else it carries', () => {
    expect(changeWords(t, { figures: [], more_figures: 0, lines: null, markup: 'stamp' })).toBe('compare.markupAdded')
  })

  it('leaves a region the picture comparison labelled as it is', () => {
    const region = { page: 1, x: 0, y: 0, w: 0.1, h: 0.1, label: 'Wand verschoben' }
    expect(wordedRegions(t, [region])).toEqual([region])
  })

  it('words the counts of a comparison', () => {
    expect(factsWords(t, { places: 0, unmarked: 0, shifted: false, anchors: 9, markups: 1 })).toEqual([
      'compare.factsSame',
      'compare.factsMarkups(count=1)',
    ])
    expect(factsWords(t, { places: 14, unmarked: 2, shifted: true, anchors: 9, markups: 0 })).toEqual([
      'compare.factsPlaces(count=14)',
      'compare.factsShifted(count=9)',
      'compare.factsUnmarked(count=2)',
    ])
  })
})
