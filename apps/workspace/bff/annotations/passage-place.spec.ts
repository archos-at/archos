/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { goesWithThePage, placeMarkPassages } from './passage-place'
import { createAnnotationRequestSchema } from './types'
import { passageOfRow } from './passage-wire'

const markdown = { filename: 'Baubeschreibung.md', contentType: 'text/markdown' }
const plan = { filename: 'Grundriss EG.pdf', contentType: 'application/pdf' }
const quote = { exact: 'Raumhöhe 2,50 m', prefix: 'die ', suffix: ' im' }

const reason = (place: () => unknown) => {
  try {
    place()
    return 'ran'
  } catch (error) {
    return (error as { details?: { reason?: string } }).details?.reason
  }
}

describe('a mark that goes with its page', () => {
  const page = { filename: 'Besprechung.md', contentType: 'text/markdown', authoredBy: 'user', scope: 'project' }

  it('is one on the words of a page', () => {
    expect(goesWithThePage(page, { anchor: 'passage' })).toBe(true)
  })

  it('is none on a sheet, on another text file or on a text the agent wrote', () => {
    expect(goesWithThePage(page, {})).toBe(false)
    expect(goesWithThePage({ ...page, filename: 'Raumliste.csv', contentType: 'text/csv' }, { anchor: 'passage' })).toBe(false)
    expect(goesWithThePage({ ...page, authoredBy: 'agent' }, { anchor: 'passage' })).toBe(false)
  })
})

describe('where a mark on a text file sits', () => {
  it('sets a mark on a text file on the words it quotes', () => {
    expect(placeMarkPassages(markdown, [quote])).toEqual([
      { anchor: 'passage', passageExact: 'Raumhöhe 2,50 m', passagePrefix: 'die ', passageSuffix: ' im' },
    ])
  })

  it('refuses a mark on a text file that quotes nothing, which no reader could find again', () => {
    expect(reason(() => placeMarkPassages(markdown, [quote, undefined]))).toBe('text-needs-passage')
  })

  it('refuses a passage on a file with pages, and leaves its page marks as they are', () => {
    expect(reason(() => placeMarkPassages(plan, [quote]))).toBe('not-a-text')
    expect(placeMarkPassages(plan, [undefined, undefined])).toEqual([{}, {}])
  })

  it('reads the row back as the quote it was set on, and a page mark as none', () => {
    expect(passageOfRow({ passageExact: 'Raumhöhe', passagePrefix: null, passageSuffix: null })).toEqual({ exact: 'Raumhöhe', prefix: '', suffix: '' })
    expect(passageOfRow({ passageExact: null, passagePrefix: null, passageSuffix: null })).toBeNull()
  })
})

describe('what a mark on a passage may be', () => {
  const pin = { page: 1, shape: 'point', x: 0.5, y: 0.5, kind: 'question', body: 'Stimmt die Höhe?', passage: quote }

  it('is a point on the first page', () => {
    expect(createAnnotationRequestSchema.safeParse(pin).success).toBe(true)
    expect(createAnnotationRequestSchema.safeParse({ ...pin, page: 2 }).success).toBe(false)
  })

  it('quotes words, not blank space', () => {
    expect(createAnnotationRequestSchema.safeParse({ ...pin, passage: { exact: '   ' } }).success).toBe(false)
  })

  it('is no finding and sits on no view as well', () => {
    expect(createAnnotationRequestSchema.safeParse({ ...pin, finding: 'deviation' }).success).toBe(false)
    expect(createAnnotationRequestSchema.safeParse({ ...pin, viewpoint: { components: { selection: ['IN0000000000000000WALL'] } } }).success).toBe(false)
  })
})
