/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Root } from 'mdast'
import { CITE_TAG, UNVERIFIED_TAG, cardBodyOf, remarkAnswerMarks } from './answer-marks'
import type { CardSource } from './ask-of-result'

const source = (number: number | undefined, citation: string): CardSource => ({
  documentId: `d-${citation}`,
  name: citation,
  ...(number !== undefined && { number }),
  kind: 'building_law',
  url: `https://app.example.test/${citation}`,
  citation,
})

const marked = (markdown: string, numbers: number[]) => {
  const tree = unified().use(remarkParse).parse(markdown) as Root
  remarkAnswerMarks(new Set(numbers))()(tree)
  return JSON.stringify(tree)
}

describe('cardBodyOf', () => {
  it('takes the trailing source list off the text, and numbers each source from the answer or, missing there, from the list', () => {
    const body = cardBodyOf(
      ['REI 90 [1], 40 m [2].', '', '## Sources', '', '[1] OIB 2, Pkt. 3.9.1 — https://a.test/1', '[2] Konzept, S. 4 — https://a.test/2'].join('\n'),
      [source(1, 'OIB-Richtlinie 2, Pkt. 3.9.1'), source(undefined, 'Web')],
    )
    expect(body.markdown).toBe('REI 90 [1], 40 m [2].')
    expect(body.references.get(1)).toMatchObject({ label: 'OIB-Richtlinie 2, Pkt. 3.9.1', url: 'https://app.example.test/OIB-Richtlinie 2, Pkt. 3.9.1' })
    expect(body.references.get(2)).toEqual({ number: 2, label: 'Konzept, S. 4', url: 'https://a.test/2' })
    expect(body.unnumbered.map((entry) => entry.citation)).toEqual(['Web'])
  })
})

describe('remarkAnswerMarks', () => {
  it('turns a known number into a marker kept with its word and punctuation, and leaves an unknown one as text', () => {
    const tree = marked('unter den 40 m [2]. Siehe [7].', [2])
    expect(tree).toContain(`"tagName":"${CITE_TAG}"`)
    expect(tree).toContain('"value":"m"')
    expect(tree).toContain('"value":"."')
    expect(tree).toContain('whitespace-nowrap')
    expect(tree).toContain('Siehe [7].')
  })

  it('marks the door’s plain words for an unverified citation or quote', () => {
    const tree = marked('verbindlich (citation not verified) und (quote not found verbatim in the source).', [])
    expect(tree.match(new RegExp(`"hName":"${UNVERIFIED_TAG}"`, 'g'))).toHaveLength(2)
    expect(tree).toContain('"dataKind":"citation"')
    expect(tree).toContain('"dataKind":"quote"')
  })

  it('leaves a link’s text alone', () => {
    expect(marked('[Quelle [1]](https://a.test)', [1])).not.toContain(CITE_TAG)
  })
})
