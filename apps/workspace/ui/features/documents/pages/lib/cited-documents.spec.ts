import { describe, expect, it } from 'vitest'
import type { CitedSource } from '@/lib/pages/cited-sources-wire'
import { citationKey, type PageCitation } from '@/lib/text/page-citations'
import { NO_CITATION } from './page-citations'
import { isInDoubt, sourcesOfDocument, sourcesOfPage } from './cited-documents'
import { viewerOf } from './cited-viewer'

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'
const cited = (...citations: Partial<PageCitation>[]) =>
  citations.map((stated, index) => {
    const citation = { ...NO_CITATION, label: 'Quelle', ...stated }
    return { number: index + 1, key: citationKey(citation), citation }
  })

const found = (citation: PageCitation, facts: Partial<CitedSource>): [string, CitedSource] => {
  const key = citationKey(citation)
  const { page, clause, quote } = citation
  return [key, { key, title: citation.label, kind: 'project', documentId: null, fileName: null, collection: null, shelf: null, projectId: null, href: null, publicUrl: null, page, clause, quote, standing: 'verbatim', ...facts }]
}

const stored = (fileName: string, facts: Partial<CitedSource> = {}) => {
  const list = cited({ document: DOC, page: 4, quote: 'Die Wand trägt.' })
  const sources = sourcesOfPage(list, new Map([found(list[0]!.citation, { documentId: DOC, fileName, href: `/app/files?doc=${DOC}`, ...facts })]))
  return [...sources.byKey.values()][0]!
}

describe('the sources of a page', () => {
  it('are one document for all places cited in it, in the order of their numbers', () => {
    const list = cited({ url: 'https://example.at/a' }, { document: DOC, page: 4 }, { document: 'leitfaden.pdf', clause: '3.1' }, { document: DOC, page: 9 })
    const sources = sourcesOfPage(list, new Map(list.filter(({ citation }) => citation.document === DOC).map(({ citation }) => found(citation, { documentId: DOC, fileName: 'Statik.pdf', title: 'Statik' }))))
    expect(sources.documents.map((document) => sourcesOfDocument(sources, document).map(({ number }) => number))).toEqual([[1], [2, 4], [3]])
    expect(sources.documents.map(({ tint }) => tint)).toEqual(['auto', 'project', 'law'])
  })

  it('keep the words of each citation apart where two quote one sheet', () => {
    const list = cited({ document: 'leitfaden.pdf', page: 2, quote: 'Erstens.' }, { document: 'leitfaden.pdf', page: 2, quote: 'Zweitens.' })
    expect([...sourcesOfPage(list, new Map()).byKey.values()].map(({ ref }) => ref.locus?.snippet)).toEqual(['Erstens.', 'Zweitens.'])
  })

  it('have no colour while a document is known by its id alone', () => {
    const list = cited({ document: DOC }, { document: 'leitfaden.pdf' }, { url: 'https://example.at/a' })
    expect([...sourcesOfPage(list, new Map()).byKey.values()].map(({ isKnown }) => isKnown)).toEqual([false, true, true])
  })

  it('are in doubt where the words are gone or the document cannot be opened', () => {
    expect((['verbatim', 'unread', 'unquoted', 'absent', 'no-document'] as const).filter((standing) => isInDoubt(stored('a.pdf', { standing })))).toEqual(['absent', 'no-document'])
  })
})

describe('what shows a cited source', () => {
  const file = `/api/documents/${DOC}/file`

  it.each([
    ['Statik.pdf', { kind: 'sheets', src: file, isPicture: false, drawnFrom: null }],
    ['Ansicht.jpg', { kind: 'sheets', src: file, isPicture: true, drawnFrom: null }],
    ['Bescheid.docx', { kind: 'sheets', src: file, isPicture: false, drawnFrom: DOC }],
    ['Notiz.md', { kind: 'text', documentId: DOC, fileName: 'Notiz.md' }],
    ['Haus.ifc', { kind: 'place', href: `/app/files?doc=${DOC}` }],
  ])('is for %s what the chat shows it with', (fileName, viewer) => {
    expect(viewerOf(stored(fileName))).toEqual(viewer as ReturnType<typeof viewerOf>)
  })

  it('is the file of the base knowledge, the text of a law or the address itself', () => {
    const list = cited({ document: 'leitfaden 1.pdf' }, { url: 'https://www.ris.bka.gv.at/x' }, { url: 'https://example.at/a' })
    expect([...sourcesOfPage(list, new Map()).byKey.values()].map(viewerOf)).toEqual([
      { kind: 'sheets', src: '/api/knowledge-base/documents/leitfaden%201.pdf', isPicture: false, drawnFrom: null },
      { kind: 'law', url: 'https://www.ris.bka.gv.at/x' },
      { kind: 'address', url: 'https://example.at/a' },
    ])
  })

  it('is nothing for a document nobody found', () => {
    expect(viewerOf(stored('Statik.pdf', { documentId: null, standing: 'no-document' }))).toBeNull()
    expect([...sourcesOfPage(cited({ document: DOC }), new Map()).byKey.values()].map(viewerOf)).toEqual([null])
  })
})
