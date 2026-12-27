/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { pages: vi.fn() } }))
vi.mock('../permits/service', () => ({ storePermitRecord: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../sheets/service', () => ({ storePageMap: vi.fn().mockResolvedValue(undefined) }))

import { storePermitRecord } from '../permits/service'
import type { FilesDocument, FilesLearned, FilesTypeTag } from '../files-contract/types.generated'
import { documentFacts, filesDocument, learned, searchable } from './files-document.fixtures'
import { isSearchable } from './learned'
import { storePermitRecordOf } from './learned-records'

const DOC_ID = '0f1e2d3c-4b5a-4968-8776-655443322110'

function read(extra: Partial<FilesLearned>): Extract<FilesDocument, { state: 'searchable' }> {
  const document = filesDocument(DOC_ID, searchable({ learned: { ...learned(), ...extra } }))
  if (!isSearchable(document)) throw new Error('fixture is not searchable')
  return document
}

const typedAs = (tag: FilesTypeTag) => read({ document: learned(documentFacts('Ein Dokument', tag)).document })

describe('storePermitRecordOf', () => {
  beforeEach(() => {
    vi.mocked(storePermitRecord).mockClear()
  })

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
