/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { FilesDocument, FilesLearned } from '../files-contract/types.generated'
import { documentFacts, filesDocument, learned, searchable } from './files-document.fixtures'
import { isSearchable, metadataOfLearned } from './learned'

const DOC_ID = '0f1e2d3c-4b5a-4968-8776-655443322110'

function read(extra: Partial<FilesLearned>): Extract<FilesDocument, { state: 'searchable' }> {
  const document = filesDocument(DOC_ID, searchable({ learned: { ...learned(), ...extra } }))
  if (!isSearchable(document)) throw new Error('fixture is not searchable')
  return document
}

describe('metadataOfLearned', () => {
  const understood = {
    ...documentFacts('Einreichplan Erdgeschoss', 'Grundriss', ['Brandschutz']),
    document_type: 'submission_drawing' as const,
    title: 'Grundriss EG',
    parties: [{ name: 'Huber Architektur', role: 'architect' as const }],
    dates: [{ date: '2026-03-02', kind: 'plan_date' as const, quote: 'Datum: 02.03.2026' }],
    place: { address: 'Hauptstraße 1', municipality: 'Linz', state: 'Oberösterreich' },
    facts: [{ key: 'building_class' as const, value: 'GK 3', unit: null, page: 1, quote: 'Gebäudeklasse 3' }],
  }

  it('keeps the dossier reading learned: type, title, parties, dates, place and facts', () => {
    const meta = metadataOfLearned(read({ document: learned(understood).document }))

    expect(meta.dossier).toEqual({
      documentType: 'submission_drawing',
      title: 'Grundriss EG',
      summary: 'Einreichplan Erdgeschoss',
      parties: [{ role: 'architect', name: 'Huber Architektur' }],
      dates: [{ kind: 'plan_date', date: '2026-03-02' }],
      place: { address: 'Hauptstraße 1', municipality: 'Linz', state: 'Oberösterreich' },
      facts: [{ key: 'building_class', value: 'GK 3', unit: null, page: 1, quote: 'Gebäudeklasse 3' }],
    })
  })

  it('keeps the plan number, index and date of the sheet read', () => {
    const meta = metadataOfLearned(
      read({ sheet: { page: 1, document_number: 'EP-101', revision: 'C', revision_date: '2026-03-02', scale: '1:100', title: 'Grundriss EG' } })
    )

    expect(meta.revisionFacts).toEqual({ documentNumber: 'EP-101', revision: 'C', revisionDate: '2026-03-02', scale: '1:100', title: 'Grundriss EG', page: 1 })
  })

  it('keeps what the document refers to, and when, where and with what a photo was taken', () => {
    const references = [{ kind: 'document' as const, key: 'building_description', label: 'Baubeschreibung', pages: [2, 5] }]
    const capture = { captured_at: '2026-08-27T10:15:30+02:00', position: { latitude: 48.208367, longitude: 16.366667 }, camera: 'Canon EOS R6' }
    const meta = metadataOfLearned(read({ references, capture }))

    expect(meta.docReferences).toEqual(references)
    expect(meta.capture).toEqual({ capturedAt: '2026-08-27T10:15:30+02:00', latitude: 48.208367, longitude: 16.366667, camera: 'Canon EOS R6' })
    expect(metadataOfLearned(read({ capture: { camera: 'Canon EOS R6' } })).capture).toEqual({ camera: 'Canon EOS R6' })
  })

  it('reads an answer of a file service that tells neither references nor a photo record', () => {
    const meta = metadataOfLearned(read({}))

    expect(meta.docReferences).toBeUndefined()
    expect(meta.capture).toBeUndefined()
  })

  it('names the kinds of content read', () => {
    const drawn = learned()
    drawn.coverage = { ...drawn.coverage, drawings: 1, drawings_read: 1 }

    expect(metadataOfLearned(read(drawn)).contentTypes).toEqual(['text', 'drawing'])
  })

  it('counts the pages that could not be opened as pages not read, and says why', () => {
    const opened = learned()
    opened.coverage = { ...opened.coverage, unreadable: 3 }

    expect(metadataOfLearned(read(opened)).coverage).toMatchObject({ pages: 5, notRead: 3, reasons: { unreadable: 3 } })
  })

  it('learns no dossier and no plan facts from a reading that found none', () => {
    const meta = metadataOfLearned(read({}))

    expect(meta.dossier).toBeUndefined()
    expect(meta.revisionFacts).toBeUndefined()
  })
})
