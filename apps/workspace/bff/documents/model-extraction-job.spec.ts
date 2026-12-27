/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODEL_FILE = '11111111-1111-4111-8111-111111111111'

const IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('haus.ifc','2026-01-01T00:00:00',(''),(''),'t','t','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0TestBulkProject00001',$,'Haus',$,$,$,$,$,$);
#2=IFCBUILDINGSTOREY('0TestBulkStorey00001',$,'Erdgeschoss',$,$,$,$,$,.ELEMENT.,0.);
#3=IFCWALL('0TestBulkWall0000001',$,'Aussenwand',$,$,$,$,'W-1',.SOLIDWALL.);
#4=IFCRELCONTAINEDINSPATIALSTRUCTURE('0TestBulkContained01',$,$,$,(#3),#2);
ENDSEC;
END-ISO-10303-21;
`

const row = { status: 'failed', job: null as string | null, digest: null as string | null }
const blobs = new Map<string, Uint8Array>([[MODEL_FILE, new TextEncoder().encode(IFC)]])

vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: {
    file: vi.fn(async (_organizationId: string, id: string) => {
      const bytes = blobs.get(id)
      return bytes ? { id, home: 'project.p1', media: 'application/x-step', size: bytes.byteLength, sha256: 'a', pages: null, created: '' } : null
    }),
    bytes: vi.fn(async (_organizationId: string, id: string) => new Response(blobs.get(id) as BodyInit)),
    upload: vi.fn(async (_organizationId: string, id: string, sent: { body: Uint8Array }) => {
      blobs.set(id, new Uint8Array(sent.body))
      return { id }
    }),
    forgetFile: vi.fn(),
    declareMany: vi.fn(),
    declare: vi.fn(),
  },
}))
vi.mock('@/lib/files/changes', () => ({ applyFilesStates: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/analytics/ingest-events', () => ({ announceIngestStarted: vi.fn() }))
vi.mock('@/lib/base-knowledge/text-guard', () => ({ heldAmong: vi.fn().mockResolvedValue(new Set()), copyMarkForIngest: vi.fn() }))
vi.mock('@/lib/budgets/ingest-allowance', () => ({ ingestAllowanceSpent: vi.fn().mockResolvedValue(false) }))
vi.mock('@/lib/cross-project/project-facts-mirror', () => ({ projectFactsForIngest: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/upload-screening/service', () => ({ filesScreeningFor: vi.fn().mockResolvedValue({ check: 'off' }) }))
vi.mock('@/lib/upload-batches/settle', () => ({ onDocumentsSettled: vi.fn() }))
vi.mock('@/lib/jobs-queue/repository', () => ({ findOpenJobId: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job-ifc' }) }))
vi.mock('@/lib/bim/extraction-repository', () => ({
  startBimModel: vi.fn(async () => ({ modelId: 'model-1', runId: 'run-1', replacedFiles: [] })),
  completeBimModel: vi.fn(async ({ files }: { files: { digestFileId: string } }) => {
    row.digest = files.digestFileId
    return { replacedFiles: [] }
  }),
  failBimModel: vi.fn(),
}))
vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))
vi.mock('./folder-path', () => ({ resolveDocumentFolderPath: vi.fn().mockResolvedValue('Modelle') }))
vi.mock('./version-ingest', () => ({ agentProvenance: vi.fn() }))
vi.mock('./version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findPublishedVersion: vi.fn() }))
vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('./repository/failing', () => ({ markDocumentIngestFailed: vi.fn(), markDocumentWithoutFile: vi.fn() }))
vi.mock('./repository/ingest-state', () => ({ listDeclarableDocuments: vi.fn(), stampDeclarations: vi.fn(), markDocumentCancelled: vi.fn() }))
vi.mock('./repository/mutations', () => ({
  markDocumentProcessing: vi.fn(async () => {
    row.status = 'processing'
    return true
  }),
  setDocumentBackgroundJob: vi.fn(async (_documentId: string, _organizationId: string, jobId: string) => {
    row.job = jobId
    return true
  }),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { FilesDeclaredAs } from '@/lib/files-contract/types.generated'
import { files } from '@/lib/files/client'
import { filesDocument } from '@/lib/files/files-document.fixtures'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { bimExtractPayloadSchema } from '@/lib/jobs-queue/types'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from './access'
import { runBimExtractJob } from './model-extraction-job'
import { findDocumentInOrg } from './repository'
import { listDeclarableDocuments, stampDeclarations } from './repository/ingest-state'
import { reingestDocument } from './reingest'

const ORG = 'org-1'
const session = { userId: 'user-1', organizationId: ORG } as AuthorizedSession

const model = (): Document =>
  makeDocument({
    id: 'doc-1',
    organizationId: ORG,
    fileId: MODEL_FILE,
    filename: 'haus.ifc',
    authoredBy: 'user',
    status: row.status as Document['status'],
    ingestFailureCategory: 'transient',
    ingestRetryable: true,
    metadata: row.job ? { bffJobId: row.job } : {},
  })

async function extractionQueued(): Promise<void> {
  const [[queued]] = vi.mocked(enqueueJob).mock.calls
  const payload = bimExtractPayloadSchema.parse(queued.payload)
  await runBimExtractJob(ORG, payload, { last: false, jobId: row.job ?? undefined })
}

function declared(): FilesDeclaredAs[] {
  return vi.mocked(files.declareMany).mock.calls.flatMap(([, documents]) => documents)
}

beforeEach(() => {
  Object.assign(row, { status: 'failed', job: null, digest: null })
  vi.mocked(getAccessibleDocument).mockReset().mockImplementation(async () => model())
  vi.mocked(findDocumentInOrg).mockReset().mockImplementation(async () => model())
  vi.mocked(listDeclarableDocuments).mockReset().mockImplementation(async () => [
    { document: model(), inTheBin: false, publishedFileId: null, publishedContentHash: null, publishedByAgent: false, digestFileId: row.digest },
  ])
  vi.mocked(stampDeclarations).mockReset().mockResolvedValue(new Map())
  vi.mocked(files.declareMany).mockReset().mockImplementation(async (_organizationId, documents) =>
    documents.map((document) => filesDocument(document.id, { state: 'queued' }, { file: document.file }))
  )
})

describe('reading an IFC model again', () => {
  it('declares the digest of a model the organization re-reads in bulk at bulk, so the bulk pool reads it', async () => {
    await reingestDocument(session, 'doc-1', { priority: 'bulk' })
    expect(files.declareMany).not.toHaveBeenCalled()

    await extractionQueued()

    expect(row.digest).not.toBeNull()
    expect(declared()).toEqual([expect.objectContaining({ id: 'doc-1', file: row.digest, reading: expect.objectContaining({ priority: 'bulk' }) })])
  })

  it('declares the digest of a model a person reads again at normal', async () => {
    await reingestDocument(session, 'doc-1')

    await extractionQueued()

    expect(declared()).toEqual([expect.objectContaining({ id: 'doc-1', file: row.digest, reading: expect.objectContaining({ priority: 'normal' }) })])
  })
})
