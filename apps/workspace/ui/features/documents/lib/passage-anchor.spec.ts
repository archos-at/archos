import { describe, expect, it } from 'vitest'
import { quoteOf } from '@/lib/annotations/passage-wire'
import { findPassage, rangeOf, spanOf } from './passage-anchor'

const TEXT = 'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.\nIm Dachgeschoss beträgt die Raumhöhe 2,20 m.'
const quote = (exact: string, prefix = '', suffix = '') => ({ exact, prefix, suffix })

describe('finding the words a mark quotes', () => {
  it('finds them where they stand', () => {
    const span = findPassage(TEXT, quote('2,50 m im Erdgeschoss'))
    expect(span && TEXT.slice(span.start, span.end)).toBe('2,50 m im Erdgeschoss')
  })

  it('tells words that stand twice apart by what stands around them', () => {
    const second = findPassage(TEXT, quote('Raumhöhe', 'beträgt die ', ' 2,20'))
    expect(second?.start).toBe(TEXT.lastIndexOf('Raumhöhe'))
    expect(findPassage(TEXT, quote('Raumhöhe', 'Die ', ' beträgt'))?.start).toBe(TEXT.indexOf('Raumhöhe'))
  })

  it('finds words the agent quoted from the Markdown source in the rendered page', () => {
    const rendered = 'Die Raumhöhe beträgt 2,50 m.'
    const span = findPassage(rendered, quote('Raumhöhe **beträgt**  2,50 m'))
    expect(span && rendered.slice(span.start, span.end)).toBe('Raumhöhe beträgt 2,50 m')
  })

  it('finds nothing when the words are no longer there, or were only signs', () => {
    expect(findPassage(TEXT, quote('Kellergeschoss'))).toBeNull()
    expect(findPassage(TEXT, quote(' — '))).toBeNull()
  })

  it('quotes a selection with up to 64 characters around it', () => {
    const start = TEXT.indexOf('2,20 m')
    expect(quoteOf(TEXT, { start, end: start + 6 })).toEqual({ exact: '2,20 m', prefix: TEXT.slice(start - 64, start), suffix: '.' })
  })
})

describe('the words on the page', () => {
  it('turn a selection across elements into a span and back into the same range', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>Baubeschreibung</h1><p>Die <strong>Raumhöhe</strong> beträgt 2,50 m.</p>'
    const range = document.createRange()
    range.setStart(root.querySelector('strong')!.firstChild!, 0)
    range.setEnd(root.querySelector('p')!.lastChild!, 8)

    const span = spanOf(root, range)
    expect(span && root.textContent!.slice(span.start, span.end)).toBe('Raumhöhe beträgt')
    expect(rangeOf(root, span!)?.toString()).toBe('Raumhöhe beträgt')
  })
})
