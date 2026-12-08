/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { pages: vi.fn() } }))
vi.mock('../permits/service', () => ({ storePermitRecord: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../sheets/service', () => ({ storePageMap: vi.fn().mockResolvedValue(undefined) }))

import { storePermitRecord } from '../permits/service'
import type { FilesDocument, FilesLearned, FilesTypeTag } from '../files-contract.generated'
import { documentFacts, filesDocument, learned, searchable } from './files-document.fixtures'
import { isSearchable, metadataOfLearned, storePermitRecordOf } from './learned'

const DOC_ID = '0f1e2d3c-4b5a-4968-8776-655443322110'

function read(extra: Partial<FilesLearned>): Extract<FilesDocument, { state: 'searchable' }> {
  const document = filesDocument(DOC_ID, searchable({ learned: { ...learned(), ...extra } }))
  if (!isSearchable(document)) throw new Error('fixture is not searchable')
  return document
}

const typedAs = (tag: FilesTypeTag) => read({ document: learned(documentFacts('Ein Dokument', tag)).document })

describe('storePermitRecordOf', () => {
  beforeEach(() => vi.mocked(storePermitRecord).mockClear())

  it('stores the permit reading found, in the table the search reads', async () => {
    await storePermitRecordOf('org_1', read({
      permit: {
        kind: 'approval',
        authority: 'Magistrat Linz',
        issued_on: '2026-03-02',
        reference: 'BZ-12/2026',
        requirements: [{ kind: 'condition', content: 'Stellplätze nachweisen', page: 2 }],
      },
    }))

    expect(storePermitRecord).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: 'org_1',
      documentId: DOC_ID,
      collection: 'proj_one',
      model: 'files',
      record: expect.objectContaining({
        authority: 'Magistrat Linz',
        issuedOn: '2026-03-02',
        reference: 'BZ-12/2026',
        requirements: [{ kind: 'condition', content: 'Stellplätze nachweisen', evidence: null, legalBasis: null, page: 2 }],
      }),
    }))
  })

  it('erases the record of a document reading typed as another kind', async () => {
    await storePermitRecordOf('org_1', typedAs('Grundriss'))

    expect(storePermitRecord).toHaveBeenCalledWith(expect.objectContaining({ documentId: DOC_ID, record: null }))
  })

  it.each(['Bescheid', 'Sonstiges'] as const)('keeps the record when reading found no permit in a document typed %s', async (tag) => {
    await storePermitRecordOf('org_1', typedAs(tag))

    expect(storePermitRecord).not.toHaveBeenCalled()
  })

  it('keeps the record when reading typed nothing', async () => {
    await storePermitRecordOf('org_1', read({}))

    expect(storePermitRecord).not.toHaveBeenCalled()
  })
})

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

  it('names the kinds of content read', () => {
    const drawn = learned()
    drawn.coverage = { ...drawn.coverage, drawings: 1, drawings_read: 1 }

    expect(metadataOfLearned(read(drawn)).contentTypes).toEqual(['text', 'drawing'])
  })

  it('learns no dossier and no plan facts from a reading that found none', () => {
    const meta = metadataOfLearned(read({}))

    expect(meta.dossier).toBeUndefined()
    expect(meta.revisionFacts).toBeUndefined()
  })
})
