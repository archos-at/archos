// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { citedAndOpenedPage, type CitationTarget } from './index'

const stored = { type: 'stored', id: 'doc-1', filename: 'Baubeschreibung.docx', contentType: null } as const

describe('a citation that opens says which page it was cited at and which it opened at (#1872)', () => {
  test('an office file opened on page 1 for a passage cited on page 4 shows the gap', () => {
    const target: CitationTarget = { kind: 'document', title: 'Baubeschreibung', fileName: stored.filename, page: 1, document: stored }
    expect(citedAndOpenedPage({ locus: { page: 4 } }, target)).toEqual({ cited_page: 4, opened_page: 1, has_passage: false })
  })

  test('a passage opened where it was cited carries both pages and that it has words to find', () => {
    const target: CitationTarget = {
      kind: 'document',
      title: 'Gutachten',
      fileName: 'Gutachten.pdf',
      page: 7,
      snippet: 'Die Frist beträgt vier Wochen',
      document: { ...stored, filename: 'Gutachten.pdf' },
    }
    expect(citedAndOpenedPage({ locus: { page: 7 } }, target)).toEqual({ cited_page: 7, opened_page: 7, has_passage: true })
  })

  test('a law text or a link opens at no page', () => {
    const target: CitationTarget = { kind: 'ris', title: 'Bauordnung', url: 'https://www.ris.bka.gv.at/x' }
    expect(citedAndOpenedPage({}, target)).toEqual({ cited_page: null, opened_page: null, has_passage: false })
  })
})
