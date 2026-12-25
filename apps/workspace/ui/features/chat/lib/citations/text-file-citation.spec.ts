// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CitationSource } from '../../types'
import { toQuoteList, toTechnicalText } from '../source-citation'
import { buildCitationModel } from './build'
import { encodeCitationLink, parseCitationLink, resolveCitationLink } from './deep-link'
import { citationNumbers, documentClauses, documentPages, refPage } from './model'
import { resolveCitationTarget } from './target'
import { referencesByNumber } from './views'

const STORED = '55555555-5555-4555-8555-555555555555'

const cited = (fileName: string, number: number, page: number, overrides: Partial<CitationSource> = {}): CitationSource => ({
  id: `c${number}`,
  content: '',
  timestamp: new Date(0),
  title: fileName,
  fileName,
  citationKey: `${fileName}, p.${page}`,
  storedDocumentId: STORED,
  shelf: 'project',
  kind: 'project',
  page,
  number,
  isCited: true,
  snippet: `**Passage** ${number}`,
  ...overrides,
})

const documentOf = (...citations: CitationSource[]) => buildCitationModel({ citations })[0]!

const stored = (filename: string, contentType: string | null) => ({ storedDocuments: [{ id: STORED, filename, contentType, shelf: 'project' as const }] })

describe('the passages of a cited Markdown file', () => {
  it('stand apart by the place they were read at, and name no page', () => {
    const document = documentOf(cited('Protokoll.md', 1, 1), cited('Protokoll.md', 2, 2, { clause: '3.1' }))

    expect(document.loci.map(({ key, snippet }) => [key, snippet])).toEqual([
      ['p:1', '**Passage** 1'],
      ['p:2~3.1', '**Passage** 2'],
    ])
    expect(citationNumbers(document)).toEqual([1, 2])
    expect(documentPages(document)).toEqual([])
    expect(refPage({ document, locus: document.loci[0] })).toBeUndefined()
    expect(documentClauses(document)).toEqual(['3.1'])
    expect(document.loci.map((locus) => locus.page)).toEqual([undefined, undefined])
  })

  it('keep the page a PDF is cited by', () => {
    expect(documentPages(documentOf(cited('Protokoll.pdf', 1, 1), cited('Protokoll.pdf', 2, 2)))).toEqual([1, 2])
  })

  it('are found again by the link that was copied before', () => {
    const document = documentOf(cited('Protokoll.md', 1, 1), cited('Protokoll.md', 2, 2))
    const second = referencesByNumber([document]).get(2)!
    const link = parseCitationLink(encodeCitationLink(second))
    expect(link).toEqual({ documentId: document.id, locusKey: 'p:2' })
    expect(resolveCitationLink(link, [document])?.locus?.snippet).toBe('**Passage** 2')
  })

  it('are copied without a page and in plain words', () => {
    const document = documentOf(cited('Protokoll.md', 1, 7))
    const ref = { document, locus: document.loci[0] }
    expect(toTechnicalText(ref, new Date(0))).not.toContain('7')
    expect(toQuoteList([ref], new Date(0))).toContain('Passage 1')
    expect(toQuoteList([ref], new Date(0))).not.toMatch(/\*|7/)
  })
})

describe('where a cited text file opens', () => {
  it.each([
    ['Protokoll.md', 'text/markdown'],
    ['Protokoll.md', 'text/x-markdown; charset=utf-8'],
    ['Mail.txt', 'text/plain'],
    ['Räume.csv', 'text/csv'],
    ['Notiz ohne Endung', 'text/plain'],
  ])('opens %s (%s) as a document at its words, without a page', (fileName, contentType) => {
    const document = documentOf(cited(fileName, 1, 2))
    const target = resolveCitationTarget(document, { locus: document.loci[0], ...stored(fileName, contentType) })
    expect(target).toMatchObject({ kind: 'document', snippet: '**Passage** 1', document: { type: 'stored', id: STORED, contentType } })
    expect(target).toHaveProperty('page', undefined)
  })

  it('names the file that replaced it', () => {
    const supersededBy = { id: 'newer', filename: 'Protokoll v2.md' }
    const [row] = stored('Protokoll.md', 'text/markdown').storedDocuments
    expect(resolveCitationTarget(documentOf(cited('Protokoll.md', 1, 2)), { storedDocuments: [{ ...row!, supersededBy }] })).toMatchObject({ kind: 'document', supersededBy })
  })

  it('still hands out a drawing nothing here can show as a download', () => {
    const target = resolveCitationTarget(documentOf(cited('Schnitt.dwg', 1, 2)), stored('Schnitt.dwg', 'image/vnd.dwg'))
    expect(target.kind).toBe('download')
  })
})
