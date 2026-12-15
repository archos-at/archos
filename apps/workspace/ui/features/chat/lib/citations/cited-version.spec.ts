import { describe, expect, test } from 'vitest'
import type { DocumentVersionView } from '@/lib/documents/lifecycle-types'
import type { CitationSource } from '../../types'
import { buildCitationModel } from './index'
import { CITED_AS_TODAY, citedVersionOf, citedVersionStanding, type CitedVersion } from './cited-version'

const DOCUMENT = 'bbbbbbbb-0000-4000-8000-00000000000b'
const V2 = 'cccccccc-0000-4000-8000-000000000002'
const V3 = 'cccccccc-0000-4000-8000-000000000003'
const V4 = 'cccccccc-0000-4000-8000-000000000004'
const PDF = 'application/pdf'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const CITED: CitedVersion = { documentId: DOCUMENT, id: V2, number: 2 }

const version = (
  id: string,
  versionNumber: number,
  state: DocumentVersionView['state'],
  bytesReadable = true,
  contentType: string | null = PDF
) => ({ id, versionNumber, state, bytesReadable, contentType }) as DocumentVersionView

describe('which version a citation opens, and whether it says a newer one exists', () => {
  test('a citation of the current version opens as today and says nothing', () => {
    const listing = { publishedVersionId: V2, versions: [version(V2, 2, 'published')] }
    expect(citedVersionStanding(CITED, listing)).toEqual(CITED_AS_TODAY)
  })

  test('a citation of a superseded version opens that version and says a newer one exists', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published'), version(V2, 2, 'superseded')],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: V2, newerThanCited: true, draftCited: false })
  })

  test('an older spreadsheet opens as today, since only a PDF or an image shows inline, and still says a newer one exists', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published', true, XLSX), version(V2, 2, 'superseded', true, XLSX)],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: null, newerThanCited: true, draftCited: false })
  })

  test('a version without its own content type is judged by the document’s', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published', true, null), version(V2, 2, 'superseded', true, null)],
    }
    expect(citedVersionStanding(CITED, listing, 'image/png').openVersionId).toBe(V2)
    expect(citedVersionStanding(CITED, listing, 'text/markdown').openVersionId).toBeNull()
  })

  test('the newer version is not mentioned when the reader may not open it', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published', false), version(V2, 2, 'superseded')],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: V2, newerThanCited: false, draftCited: false })
  })

  test('a quoted draft opens the published version and says it was a draft, not that it is outdated', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published'), version(V2, 2, 'draft', false)],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: null, newerThanCited: false, draftCited: true })
  })

  test('a quoted draft newer than the published version says it was a draft', () => {
    const cited = { documentId: DOCUMENT, id: V4, number: 4 }
    const listing = {
      publishedVersionId: V3,
      versions: [version(V4, 4, 'in_review'), version(V3, 3, 'published')],
    }
    expect(citedVersionStanding(cited, listing)).toEqual({ openVersionId: null, newerThanCited: false, draftCited: true })
  })

  test('a quoted draft of a document with nothing signed off opens as today and says it was a draft', () => {
    expect(citedVersionStanding(CITED, { publishedVersionId: null, versions: [version(V2, 2, 'draft')] })).toEqual({
      ...CITED_AS_TODAY,
      draftCited: true,
    })
  })

  test('a quoted draft the reader may not see in the version list says nothing', () => {
    const listing = { publishedVersionId: V3, versions: [version(V3, 3, 'published')] }
    expect(citedVersionStanding(CITED, listing).draftCited).toBe(false)
  })
})

describe('the cited version a citation carries', () => {
  const source = (overrides: Partial<CitationSource>): CitationSource => ({
    id: 'c-1',
    content: '[KB] Plan.pdf, p.2',
    timestamp: new Date('2026-12-01T10:00:00Z'),
    citationKey: 'Plan.pdf, p.2',
    fileName: 'Plan.pdf',
    kind: 'project',
    page: 2,
    isCited: true,
    ...overrides,
  })

  const refOf = (citations: CitationSource[], number = 1) => {
    const [document] = buildCitationModel({ citations })
    return { document: document!, locus: document!.loci.find((locus) => locus.number === number) }
  }

  test('is read from the line of a stored document', () => {
    const ref = refOf([source({ number: 1, storedDocumentId: DOCUMENT, line: { version: { id: V2, number: 2 } } })])
    expect(citedVersionOf(ref)).toEqual(CITED)
  })

  test('is absent for a citation stored before versions were cited', () => {
    expect(citedVersionOf(refOf([source({ number: 1, storedDocumentId: DOCUMENT })]))).toBeNull()
  })

  test('is absent when the document has no stored id to open it by', () => {
    expect(citedVersionOf(refOf([source({ number: 1, line: { version: { id: V2, number: 2 } } })]))).toBeNull()
  })

  test('one answer citing v2 and v3 of one file opens each at its own version', () => {
    const citations = [
      source({ id: 'c-1', number: 1, storedDocumentId: DOCUMENT, line: { version: { id: V2, number: 2 } } }),
      source({ id: 'c-2', number: 2, storedDocumentId: DOCUMENT, line: { version: { id: V3, number: 3 } } }),
    ]
    expect(citedVersionOf(refOf(citations, 1))).toEqual(CITED)
    expect(citedVersionOf(refOf(citations, 2))).toEqual({ documentId: DOCUMENT, id: V3, number: 3 })
    expect(refOf(citations).document.line?.version).toBeUndefined()
  })
})
