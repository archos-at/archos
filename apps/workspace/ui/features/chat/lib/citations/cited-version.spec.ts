import { describe, expect, test } from 'vitest'
import type { DocumentVersionView } from '@/lib/documents/lifecycle-types'
import type { CitationSource } from '../../types'
import { buildCitationModel } from './index'
import { CITED_AS_TODAY, citedVersionOf, citedVersionStanding, type CitedVersion } from './cited-version'

const DOCUMENT = 'bbbbbbbb-0000-4000-8000-00000000000b'
const V2 = 'cccccccc-0000-4000-8000-000000000002'
const V3 = 'cccccccc-0000-4000-8000-000000000003'
const V4 = 'cccccccc-0000-4000-8000-000000000004'

const CITED: CitedVersion = { documentId: DOCUMENT, id: V2, number: 2 }

const version = (id: string, versionNumber: number, state: DocumentVersionView['state'], bytesReadable = true) =>
  ({ id, versionNumber, state, bytesReadable }) as DocumentVersionView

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
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: V2, newerThanCited: true })
  })

  test('the newer version is not mentioned when the reader may not open it', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published', false), version(V2, 2, 'superseded')],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: V2, newerThanCited: false })
  })

  test('a quoted draft the reader may not open falls back to the current file, and still says a newer one exists', () => {
    const listing = {
      publishedVersionId: V3,
      versions: [version(V3, 3, 'published'), version(V2, 2, 'draft', false)],
    }
    expect(citedVersionStanding(CITED, listing)).toEqual({ openVersionId: null, newerThanCited: true })
  })

  test('a quoted draft newer than the current version is opened but is not called outdated', () => {
    const cited = { documentId: DOCUMENT, id: V4, number: 4 }
    const listing = {
      publishedVersionId: V3,
      versions: [version(V4, 4, 'superseded'), version(V3, 3, 'published')],
    }
    expect(citedVersionStanding(cited, listing)).toEqual({ openVersionId: V4, newerThanCited: false })
  })

  test('a document with nothing signed off opens as today', () => {
    expect(citedVersionStanding(CITED, { publishedVersionId: null, versions: [version(V2, 2, 'draft')] })).toEqual(
      CITED_AS_TODAY
    )
  })
})

describe('the cited version a document carries', () => {
  const documentOf = (overrides: Partial<CitationSource>) =>
    buildCitationModel({
      citations: [
        {
          id: 'c-1',
          content: '[KB] Plan.pdf, p.2',
          timestamp: new Date('2026-12-01T10:00:00Z'),
          citationKey: 'Plan.pdf, p.2',
          fileName: 'Plan.pdf',
          kind: 'project',
          isCited: true,
          ...overrides,
        },
      ],
    })[0]!

  test('is read from the line of a stored document', () => {
    const doc = documentOf({ storedDocumentId: DOCUMENT, line: { version: { id: V2, number: 2 } } })
    expect(citedVersionOf(doc)).toEqual(CITED)
  })

  test('is absent for a citation stored before versions were cited', () => {
    expect(citedVersionOf(documentOf({ storedDocumentId: DOCUMENT }))).toBeNull()
  })

  test('is absent when the document has no stored id to open it by', () => {
    expect(citedVersionOf(documentOf({ line: { version: { id: V2, number: 2 } } }))).toBeNull()
  })
})
