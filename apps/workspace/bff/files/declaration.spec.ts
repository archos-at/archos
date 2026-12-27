/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', async () => {
  const { FilesRefusal } = await vi.importActual<typeof import('./client')>('./client')
  return { FilesRefusal, files: { declareMany: vi.fn(), declare: vi.fn(), file: vi.fn() } }
})
vi.mock('./changes', () => ({ applyFilesStates: vi.fn().mockResolvedValue([]) }))
vi.mock('../analytics/ingest-events', () => ({ announceIngestStarted: vi.fn() }))
vi.mock('../documents/repository/ingest-state', () => ({
  listDeclarableDocuments: vi.fn(),
  stampDeclarations: vi.fn(),
}))
vi.mock('../documents/repository/failing', () => ({
  markDocumentIngestFailed: vi.fn().mockResolvedValue(true),
  markDocumentWithoutFile: vi.fn().mockResolvedValue(true),
}))
vi.mock('../documents/repository/mutations', () => ({
  markDocumentProcessing: vi.fn().mockResolvedValue(true),
  setDocumentBackgroundJob: vi.fn().mockResolvedValue(true),
}))
vi.mock('../base-knowledge/text-guard', () => ({
  heldAmong: vi.fn().mockResolvedValue(new Set()),
  copyMarkForIngest: vi.fn().mockResolvedValue(null),
}))
vi.mock('../budgets/ingest-allowance', () => ({ ingestAllowanceSpent: vi.fn().mockResolvedValue(false) }))
vi.mock('../cross-project/project-facts-mirror', () => ({ projectFactsForIngest: vi.fn().mockResolvedValue(null) }))
vi.mock('../documents/folder-path', () => ({ resolveDocumentFolderPath: vi.fn().mockResolvedValue('Pläne') }))
vi.mock('../documents/version-ingest', () => ({ agentProvenance: vi.fn() }))
vi.mock('../documents/version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findPublishedVersion: vi.fn() }))
vi.mock('../jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job-ifc' }) }))
vi.mock('../jobs-queue/repository', () => ({ findOpenJobId: vi.fn().mockResolvedValue(null) }))
vi.mock('../upload-screening/service', () => ({ filesScreeningFor: vi.fn().mockResolvedValue({ check: 'off' }) }))

import type { Document } from '@/lib/db/schema/documents'
import type { FilesDeclaredAs } from '@/lib/files-contract/types.generated'
import { makeDocument } from '@/test-utils/db-fixtures'
import { copyMarkForIngest, heldAmong } from '../base-knowledge/text-guard'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { projectFactsForIngest } from '../cross-project/project-facts-mirror'
import { announceIngestStarted } from '../analytics/ingest-events'
import { markDocumentIngestFailed, markDocumentWithoutFile } from '../documents/repository/failing'
import { listDeclarableDocuments, stampDeclarations, type DeclarableDocument } from '../documents/repository/ingest-state'
import { markDocumentProcessing, setDocumentBackgroundJob } from '../documents/repository/mutations'
import { agentProvenance } from '../documents/version-ingest'
import { findPublishedVersion } from '../documents/version-repository'
import { enqueueJob } from '../jobs-queue/enqueue'
import { filesScreeningFor } from '../upload-screening/service'
import { applyFilesStates } from './changes'
import { FilesRefusal, files } from './client'
import { declareDocuments, readAgainPlans } from './declaration'
import { FILE_ID, filesDocument } from './files-document.fixtures'

const ORG = 'org-1'
const DIGEST = '00000000-0000-4000-8000-0000000000d1'
const PUBLISHED = '00000000-0000-4000-8000-0000000000e1'

const ADDED = '2026-10-19T10:49:00.000Z'

function row(document: Partial<Document>, extra: Partial<Omit<DeclarableDocument, 'document'>> = {}): DeclarableDocument {
  return {
    document: makeDocument({
      id: 'doc-1',
      fileId: FILE_ID,
      filename: 'plan.pdf',
      collectionName: 'proj_one',
      status: 'uploaded',
      contentHash: 'sha256:aa',
      authoredBy: 'user',
      createdAt: new Date(ADDED),
      ...document,
    }),
    inTheBin: false,
    publishedFileId: null,
    publishedContentHash: null,
    publishedByAgent: false,
    digestFileId: null,
    ...extra,
  }
}

function declared(): FilesDeclaredAs[] {
  return vi.mocked(files.declareMany).mock.calls.flatMap(([, documents]) => documents)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(stampDeclarations).mockResolvedValue(new Map())
  vi.mocked(files.declareMany).mockImplementation(async (_organizationId, documents) =>
    documents.map((document) => filesDocument(document.id, { state: 'queued' }, { file: document.file }))
  )
})

describe('declareDocuments', () => {
  it('declares an upload searchable, on its own file, in its collection and folder, and applies the answer as a read', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({})])

    const answered = await declareDocuments(ORG, ['doc-1', 'doc-1'])

    expect(listDeclarableDocuments).toHaveBeenCalledWith(ORG, ['doc-1'])
    expect(declared()).toEqual([
      {
        id: 'doc-1',
        file: FILE_ID,
        scope: 'proj_one',
        name: 'plan.pdf',
        folder: 'Pläne',
        wanted: 'searchable',
        round: 0,
        reading: { priority: 'normal', facts: { added: ADDED, filed_mail: false, superseded: false, project: null }, screening: { check: 'off' } },
      },
    ])
    expect(stampDeclarations).toHaveBeenCalledWith(ORG, [
      {
        documentId: 'doc-1',
        metadata: { filesFile: FILE_ID, filesRound: 0, ingestContentHash: 'sha256:aa', filesReadDeclaredAt: expect.any(String) },
        reads: true,
      },
    ])
    expect(applyFilesStates).toHaveBeenCalledWith(ORG, answered, 'read', 'declared')
  })

  it('declares a name with a control character in it without that character, which the file service refuses in a name', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ filename: 'Stra\u00c3\u009fe\u0007.pdf' })])

    await declareDocuments(ORG, ['doc-1'])

    expect(declared().map((document) => document.name)).toEqual(['Stra\u00c3e.pdf'])
  })

  it('counts and announces a read the declaration starts, and none for a document only placed or kept', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([
      row({ id: 'new' }),
      row({ id: 'read', status: 'completed' }),
      row({ id: 'archived', lifecycle: 'archived' }),
    ])
    vi.mocked(stampDeclarations).mockResolvedValue(new Map([['new', 3]]))

    await declareDocuments(ORG, ['new', 'read', 'archived'])

    expect(
      vi.mocked(stampDeclarations).mock.calls[0][1].map(({ documentId, reads, metadata }) => ({
        documentId,
        reads,
        timed: 'filesReadDeclaredAt' in metadata,
      }))
    ).toEqual([
      { documentId: 'new', reads: true, timed: true },
      { documentId: 'read', reads: false, timed: false },
      { documentId: 'archived', reads: false, timed: false },
    ])
    expect(vi.mocked(announceIngestStarted).mock.calls).toEqual([[ORG, { documentId: 'new', filename: 'plan.pdf', attempt: 3, round: 0 }]])
  })

  it('announces no start for a declaration the file service did not take', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({})])
    vi.mocked(files.declareMany).mockRejectedValue(new Error('the file service is down'))

    await expect(declareDocuments(ORG, ['doc-1'])).rejects.toThrow('the file service is down')

    expect(announceIngestStarted).not.toHaveBeenCalled()
  })

  it.each([
    ['archived', row({ lifecycle: 'archived' })],
    ['in the bin', row({}, { inTheBin: true })],
    ['a BCF file', row({ filename: 'issues.bcf' })],
    ['a CAD drawing, which nothing reads', row({ filename: 'EG.dwg' })],
    ['a mail', row({ filename: 'Anfrage.eml' })],
    ['an agent draft never published', row({ authoredBy: 'agent', authoredByProducer: 'agent_document' })],
    ['stopped', row({ status: 'cancelled' })],
  ])('declares a document only kept when it is %s', async (_label, declarable) => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([declarable])

    await declareDocuments(ORG, ['doc-1'])

    expect(declared().map((document) => document.wanted)).toEqual(['kept'])
  })

  it('keeps an office shelf text whose licence holds it, and reads a stopped document again when asked', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'held', scope: 'office_shelf' }), row({ id: 'stopped', status: 'cancelled' })])
    vi.mocked(heldAmong).mockResolvedValue(new Set(['held']))

    await declareDocuments(ORG, ['held', 'stopped'], { readAgain: true })

    expect(declared().map(({ id, wanted }) => ({ id, wanted }))).toEqual([
      { id: 'held', wanted: 'kept' },
      { id: 'stopped', wanted: 'searchable' },
    ])
  })

  it('declares an office shelf text with the terms its licence sets', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ scope: 'office_shelf', status: 'completed' })])
    vi.mocked(copyMarkForIngest).mockResolvedValueOnce({ licenceClass: 'licensed', quoteMaxChars: 300, aiProcessingAttested: true, editionId: 'edition-1' })

    await declareDocuments(ORG, ['doc-1'])

    expect(declared()[0]?.reading.facts).toMatchObject({ licence: 'licensed', quote_limit: 300, ai_processing_attested: true, edition: 'edition-1' })
  })

  it('declares no office shelf text while its licence cannot be read, so it never goes out as free of one', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ scope: 'office_shelf', status: 'completed' })])
    vi.mocked(copyMarkForIngest).mockRejectedValueOnce(new Error('the database is away'))

    await expect(declareDocuments(ORG, ['doc-1'])).rejects.toThrow('the database is away')

    expect(files.declareMany).not.toHaveBeenCalled()
    expect(stampDeclarations).not.toHaveBeenCalled()
  })

  it('raises the round to read a document again, and only then', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ status: 'completed', metadata: { filesRound: 2 } })])

    await declareDocuments(ORG, ['doc-1'])
    await declareDocuments(ORG, ['doc-1'], { readAgain: true, priority: 'bulk' })

    expect(declared().map(({ round, reading }) => ({ round, priority: reading.priority }))).toEqual([
      { round: 2, priority: 'normal' },
      { round: 3, priority: 'bulk' },
    ])
  })

  it('sends the screening the office set, released bytes included', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ screeningReleasedHash: 'sha256:aa' })])
    vi.mocked(filesScreeningFor).mockResolvedValue({ check: 'released', sha256: 'aa' })

    await declareDocuments(ORG, ['doc-1'])

    expect(filesScreeningFor).toHaveBeenCalledWith(ORG, 'aa')
    expect(files.file).not.toHaveBeenCalled()
    expect(declared()[0].reading.screening).toEqual({ check: 'released', sha256: 'aa' })
  })

  it('releases the digest a released IFC model is declared with, as the service checks the release against the declared file', async () => {
    const released = { filename: 'haus.ifc', status: 'processing' as const, screeningReleasedHash: 'sha256:aa' }
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row(released, { digestFileId: DIGEST })])
    vi.mocked(files.file).mockResolvedValue({ id: DIGEST, sha256: 'dd', media: 'text/markdown', size: 4, created: '2026-12-09T00:00:00Z', home: 'project:proj' })

    await declareDocuments(ORG, ['doc-1'])

    expect(files.file).toHaveBeenCalledWith(ORG, DIGEST)
    expect(filesScreeningFor).toHaveBeenCalledWith(ORG, 'dd')
    expect(declared()).toEqual([expect.objectContaining({ file: DIGEST })])
  })

  it('releases nothing when the bytes released are not the bytes the document holds now', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ screeningReleasedHash: 'sha256:old' })])

    await declareDocuments(ORG, ['doc-1'])

    expect(filesScreeningFor).toHaveBeenCalledWith(ORG, null)
  })

  it('declares nothing when the screening policy cannot be read, and fails the documents it would have read', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({})])
    vi.mocked(filesScreeningFor).mockRejectedValueOnce(new Error('settings unreadable'))

    await expect(declareDocuments(ORG, ['doc-1'])).rejects.toThrow(/settings unreadable/)

    expect(files.declareMany).not.toHaveBeenCalled()
    expect(markDocumentIngestFailed).toHaveBeenCalledWith('doc-1', ORG, 'dispatch_failed', 'declaration')
  })

  it('fails what would be read once the month’s allowance is spent, and still declares what is only kept', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'new' }), row({ id: 'kept', lifecycle: 'archived' })])
    vi.mocked(ingestAllowanceSpent).mockResolvedValueOnce(true)

    await declareDocuments(ORG, ['new', 'kept'])

    expect(markDocumentIngestFailed).toHaveBeenCalledWith('new', ORG, 'allowance_spent', 'declaration')
    expect(declared().map((document) => document.id)).toEqual(['kept'])
  })

  it('keeps a read document as it is when the allowance is spent and the declaring says so, and still fails an unread one', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'read', status: 'completed' }), row({ id: 'new' })])
    vi.mocked(ingestAllowanceSpent).mockResolvedValueOnce(true)

    await declareDocuments(ORG, ['read', 'new'], { readAgain: true, priority: 'bulk', spentAllowanceKeepsTheReading: true })

    expect(markDocumentIngestFailed).toHaveBeenCalledTimes(1)
    expect(markDocumentIngestFailed).toHaveBeenCalledWith('new', ORG, 'allowance_spent', 'declaration')
    expect(files.declareMany).not.toHaveBeenCalled()
  })

  it('keeps a read IFC model as it is when the allowance is spent and the declaring says so, without extracting it again', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'model', filename: 'haus.ifc', status: 'completed' }, { digestFileId: 'digest-1' })])
    vi.mocked(ingestAllowanceSpent).mockResolvedValueOnce(true)

    await declareDocuments(ORG, ['model'], { readAgain: true, priority: 'bulk', spentAllowanceKeepsTheReading: true })

    expect(enqueueJob).not.toHaveBeenCalled()
    expect(markDocumentIngestFailed).not.toHaveBeenCalled()
  })

  it('fails only what it still meant to read when screening breaks after the allowance ran out', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'read', status: 'completed' }), row({ id: 'archived', lifecycle: 'archived' })])
    vi.mocked(ingestAllowanceSpent).mockResolvedValueOnce(true)
    vi.mocked(filesScreeningFor).mockRejectedValueOnce(new Error('settings unreadable'))

    await expect(
      declareDocuments(ORG, ['read', 'archived'], { readAgain: true, priority: 'bulk', spentAllowanceKeepsTheReading: true })
    ).rejects.toThrow(/settings unreadable/)

    expect(markDocumentIngestFailed).not.toHaveBeenCalled()
  })

  it('reads a read document again when the declaring asks, even though its status alone would not', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'read', status: 'completed' })])

    await declareDocuments(ORG, ['read'], { readAgain: true, priority: 'bulk' })

    expect(declared().map((document) => [document.id, document.reading.priority])).toEqual([['read', 'bulk']])
  })

  it('leaves a held document alone: only a release declares it again', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ status: 'quarantined' })])

    await expect(declareDocuments(ORG, ['doc-1'])).resolves.toEqual([])
    expect(files.declareMany).not.toHaveBeenCalled()
  })

  it('extracts an IFC model first, and declares its digest once it has one', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValueOnce([row({ filename: 'haus.ifc', projectId: null })])

    await declareDocuments(ORG, ['doc-1'])

    expect(files.declareMany).not.toHaveBeenCalled()
    expect(markDocumentProcessing).toHaveBeenCalledWith('doc-1', ORG)
    expect(enqueueJob).toHaveBeenCalledWith({
      kind: 'bim_extract',
      organizationId: ORG,
      payload: { projectId: null, documentId: 'doc-1', filename: 'haus.ifc', fileId: FILE_ID, priority: 'normal' },
    })
    expect(setDocumentBackgroundJob).toHaveBeenCalledWith('doc-1', ORG, 'job-ifc')

    vi.mocked(listDeclarableDocuments).mockResolvedValueOnce([row({ filename: 'haus.ifc', status: 'processing' }, { digestFileId: DIGEST })])
    await declareDocuments(ORG, ['doc-1'])

    expect(declared()).toEqual([expect.objectContaining({ file: DIGEST, wanted: 'searchable' })])
  })

  it('declares a published agent document on the published file, with its authorship and the hash judged for it', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([
      row({ authoredBy: 'agent', authoredByProducer: 'agent_document' }, { publishedFileId: PUBLISHED, publishedContentHash: 'sha256:pub' }),
    ])
    vi.mocked(findPublishedVersion).mockResolvedValue({ id: 'ver-1' } as Awaited<ReturnType<typeof findPublishedVersion>>)
    vi.mocked(agentProvenance).mockResolvedValue({ approved_by: 'Maria Huber', approved_at: '2026-12-01T00:00:00.000Z', producer: 'agent_document' })

    await declareDocuments(ORG, ['doc-1'])

    expect(declared()[0]).toMatchObject({
      file: PUBLISHED,
      wanted: 'searchable',
      reading: { facts: { written_by_agent: { approved_by: 'Maria Huber', producer: 'agent_document' } } },
    })
    expect(stampDeclarations).toHaveBeenCalledWith(ORG, [expect.objectContaining({ metadata: expect.objectContaining({ ingestContentHash: 'sha256:pub' }) })])
  })

  describe('a page', () => {
    const authorshipOfPage = async (document: Partial<Document>, publishedByAgent: boolean, approvedBy: string | null = null) => {
      vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ filename: 'Bauablauf.md', contentType: 'text/markdown', ...document }, { publishedFileId: PUBLISHED, publishedByAgent })])
      vi.mocked(findPublishedVersion).mockResolvedValue({ id: 'ver-2', approvedBy } as Awaited<ReturnType<typeof findPublishedVersion>>)
      vi.mocked(agentProvenance).mockResolvedValue({ approved_by: 'Maria Huber', approved_at: '2026-12-01T00:00:00.000Z', producer: null })
      await declareDocuments(ORG, ['doc-1'])
      return declared()[0].reading.facts?.written_by_agent
    }

    it('whose current text the agent wrote is told as written by it and approved by nobody', async () => {
      expect(await authorshipOfPage({}, true)).toEqual({ approved_by: null, approved_at: null, producer: null })
    })

    it('that a person approved in a review names them', async () => {
      expect(await authorshipOfPage({}, true, 'user_maria')).toMatchObject({ approved_by: 'Maria Huber' })
    })

    it('that a person edited since is theirs, and so is an uploaded file an agent revised', async () => {
      expect(await authorshipOfPage({}, false)).toBeUndefined()
      vi.mocked(files.declareMany).mockClear()
      expect(await authorshipOfPage({ filename: 'plan.pdf', contentType: 'application/pdf' }, true)).toBeUndefined()
    })
  })

  it('tells the service a document was filed from a mail, and the facts of its project', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ projectId: 'proj-1', metadata: { filingChoice: { mailOrigin: { messageId: 'm-1' } } } })])
    const project = {
      status: 'active' as const,
      facts: { federal_state: 'state-1', building_class: [3], construction_method: [], uses: ['residential'], work_type: [] },
    }
    vi.mocked(projectFactsForIngest).mockResolvedValue(project)

    await declareDocuments(ORG, ['doc-1'])

    expect(declared()[0].reading.facts).toEqual({ added: ADDED, filed_mail: true, superseded: false, project })
  })

  it.each([
    ['mail_origin', 'mailOrigin', { sent_at: '2026-10-19T08:12:00Z', from_name: 'Maria Huber', from_domain: 'example.com', sender_trust: 'external_unverified', locale: 'de' }],
    ['mail_thread', 'mailThread', { latest_sent_at: '2026-10-19T08:12:00Z', message_count: 3, locale: 'de' }],
  ] as const)('passes on the %s its filing kept', async (told, kept, facts) => {
    const metadata = { ingestContentHash: 'sha256:aa', filingChoice: { [kept]: facts } }
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ metadata })])

    await declareDocuments(ORG, ['doc-1'])

    expect(declared()[0].reading.facts).toMatchObject({ filed_mail: true, [told]: facts })
  })

  it('tells the service what a person decided: tags, topics, the chosen Dokumentart and that a newer Fassung replaced it', async () => {
    const metadata = {
      ingestContentHash: 'sha256:aa',
      personTags: ['Brandschutz'],
      personTopics: ['Fluchtweg'],
      supersededBy: 'doc-2',
      filingChoice: { documentType: 'Grundriss' },
    }
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ metadata })])

    await declareDocuments(ORG, ['doc-1'])

    expect(declared()[0].reading.facts).toMatchObject({
      tags: ['Brandschutz'],
      topics: ['Fluchtweg'],
      type_tag: 'Grundriss',
      superseded: true,
    })
  })

  it('declares one at a time after a refusal, and fails only a document whose bytes the service does not have', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'kept-bytes' }), row({ id: 'lost-bytes' })])
    vi.mocked(files.declareMany).mockRejectedValueOnce(
      new FilesRefusal('declare_many', 404, { error: 'no_such_file', message: 'no such file' })
    )
    vi.mocked(files.declare).mockImplementation(async (_organizationId, id, document) => {
      if (id === 'lost-bytes') throw new FilesRefusal('declare', 404, { error: 'no_such_file', message: 'no such file' })
      return filesDocument(id, { state: 'queued' }, { file: document.file })
    })

    const answered = await declareDocuments(ORG, ['kept-bytes', 'lost-bytes'])

    expect(answered.map((document) => document.id)).toEqual(['kept-bytes'])
    expect(markDocumentIngestFailed).toHaveBeenCalledWith('lost-bytes', ORG, 'bytes_missing', 'declaration')
  })

  it('fails a lone document whose bytes the service does not have, as it fails one of many, and says the declaration found it', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'lost-bytes' })])
    const refused = new FilesRefusal('declare', 404, { error: 'no_such_file', message: 'no such file' })
    vi.mocked(files.declareMany).mockRejectedValueOnce(refused)
    vi.mocked(files.declare).mockRejectedValueOnce(refused)

    await expect(declareDocuments(ORG, ['lost-bytes'])).resolves.toEqual([])

    expect(markDocumentIngestFailed).toHaveBeenCalledWith('lost-bytes', ORG, 'bytes_missing', 'declaration')
  })

  it('fails a document whose bytes never reached the file service as bytes_missing, found by the declaration, and sends the service no declaration without a file', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'gone-before-the-switch', status: 'completed', fileId: null }), row({ id: 'stored' })])

    const answered = await declareDocuments(ORG, ['gone-before-the-switch', 'stored'], { readAgain: true })

    expect(declared().map((document) => document.id)).toEqual(['stored'])
    expect(answered.map((document) => document.id)).toEqual(['stored'])
    expect(markDocumentWithoutFile).toHaveBeenCalledWith('gone-before-the-switch', ORG, 'declaration')
  })

  it('fails only the document the service refuses as a bad request, as refused, and declares the rest', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([row({ id: 'fine' }), row({ id: 'malformed' })])
    vi.mocked(files.declareMany).mockRejectedValueOnce(new FilesRefusal('declare_many', 422, { error: 'bad_request', message: 'documents[1]: invalid' }))
    vi.mocked(files.declare).mockImplementation(async (_organizationId, id, document) => {
      if (id === 'malformed') throw new FilesRefusal('declare', 422, { error: 'bad_request', message: 'invalid' })
      return filesDocument(id, { state: 'queued' }, { file: document.file })
    })

    const answered = await declareDocuments(ORG, ['fine', 'malformed'])

    expect(answered.map((document) => document.id)).toEqual(['fine'])
    expect(markDocumentIngestFailed).toHaveBeenCalledWith('malformed', ORG, 'refused', 'declaration')
  })
})

describe('readAgainPlans', () => {
  it('says how each document would be read again, whatever its failure, and starts nothing', async () => {
    vi.mocked(listDeclarableDocuments).mockResolvedValue([
      row({ id: 'unreadable', status: 'failed', ingestFailureCategory: 'deterministic', ingestRetryable: false }),
      row({ id: 'model', filename: 'haus.ifc', status: 'failed' }),
      row({ id: 'stopped', status: 'cancelled' }),
      row({ id: 'held', status: 'quarantined' }),
      row({ id: 'gone', status: 'failed', fileId: null }),
      row({ id: 'archived', status: 'completed', lifecycle: 'archived' }),
      row({ id: 'licensed', status: 'completed', scope: 'office_shelf' }),
    ])
    vi.mocked(heldAmong).mockResolvedValue(new Set(['licensed']))

    const plans = await readAgainPlans(ORG, ['unreadable', 'model', 'stopped', 'held', 'gone', 'archived', 'licensed'])

    expect(Object.fromEntries([...plans].map(([id, plan]) => [id, [plan.status, plan.way]]))).toEqual({
      unreadable: ['failed', 'reads'],
      model: ['failed', 'reads'],
      stopped: ['cancelled', 'reads'],
      held: ['quarantined', 'quarantined'],
      gone: ['failed', 'no_file'],
      archived: ['completed', 'kept'],
      licensed: ['completed', 'kept'],
    })
    expect(heldAmong).toHaveBeenCalledWith(ORG, ['licensed'])
    expect(files.declareMany).not.toHaveBeenCalled()
    expect(enqueueJob).not.toHaveBeenCalled()
    expect(markDocumentWithoutFile).not.toHaveBeenCalled()
    expect(stampDeclarations).not.toHaveBeenCalled()
  })
})
