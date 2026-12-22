// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { CitationSource } from '../../types'
import { buildCitationModel } from './build'
import { readingInWords } from './reading-passage'

describe('a reading of a drawing is said in words', () => {
  test('the sentence about the place, with no confidence, kind, level or „Summary:“', () => {
    const words = readingInWords(
      'Gelesen: 0,80 (dimension, high)\nSummary: An der Türöffnung zum Bad 0.05 ist die Maßzahl 0,80 angegeben.'
    )
    expect(words).toBe('An der Türöffnung zum Bad 0.05 ist die Maßzahl 0,80 angegeben.')
  })

  test('a value the sentence does not say follows it', () => {
    const words = readingInWords(
      'Gelesen: 0.05 Bad (label, high)\nGelesen: 2,30 (dimension, high)\nGelesen: 0,80 (dimension, high)\n' +
        'Summary: An der Tür von Raum 0.05 Bad ist keine Türbreite eingetragen; die nahe Maßkette zeigt 2,30.'
    )
    expect(words).toBe(
      'An der Tür von Raum 0.05 Bad ist keine Türbreite eingetragen; die nahe Maßkette zeigt 2,30.\n0,80'
    )
  })

  test('a value said only inside a longer number is still unsaid', () => {
    expect(readingInWords('Gelesen: 0,80 (dimension, high)\nSummary: Die Maßkette zeigt 10,805.')).toBe(
      'Die Maßkette zeigt 10,805.\n0,80'
    )
    expect(readingInWords('Gelesen: 0,80 (dimension, high)\nSummary: Die Tür ist 0,80.')).toBe('Die Tür ist 0,80.')
  })

  test('without a sentence, the values read, each once', () => {
    expect(readingInWords('Gelesen: Raum 1.04: 4,25 m (dimension, high)\nGelesen: 3 Türen (count, medium)')).toBe(
      'Raum 1.04: 4,25 m; 3 Türen'
    )
  })

  test('a passage of a document is not a reading and stays as it was written', () => {
    expect(readingInWords('§ 119. Gelesen: der Absatz (siehe oben).')).toBeUndefined()
    expect(readingInWords('Gelesen: 0,80 (dimension, high)\nDer Rest der Seite.')).toBeUndefined()
    expect(readingInWords('')).toBeUndefined()
  })
})

describe('the citation model keeps that a passage is a reading', () => {
  const citation = (snippet: string): CitationSource => ({
    id: 'c1',
    content: '[KB] EG_Grundriss_Index_B.pdf, p.1',
    timestamp: new Date(0),
    origin: 'kb',
    kind: 'project',
    citationKey: 'EG_Grundriss_Index_B.pdf, p.1',
    fileName: 'EG_Grundriss_Index_B.pdf',
    page: 1,
    number: 1,
    isCited: true,
    snippet,
  })

  test('a reading arrives in words and marked as read off', () => {
    const [doc] = buildCitationModel({
      citations: [citation('Gelesen: 0,80 (dimension, high)\nSummary: Die Tür ist mit 0,80 bemaßt.')],
    })
    expect(doc!.loci[0]).toMatchObject({ snippet: 'Die Tür ist mit 0,80 bemaßt.', reading: true })
  })

  test('a quoted passage carries no such mark', () => {
    const [doc] = buildCitationModel({ citations: [citation('Die Fluchtweglänge beträgt höchstens 40 m.')] })
    expect(doc!.loci[0]!.reading).toBeUndefined()
    expect(doc!.loci[0]!.snippet).toBe('Die Fluchtweglänge beträgt höchstens 40 m.')
  })
})
