/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InsufficientStorageError, NotFoundError } from '@/lib/api/errors'
import { aiProvenanceMarking } from '@/lib/ai-provenance'
import { PRODUCT_NAME } from '@/lib/brand'
import type { NewDocument } from '@/lib/db/schema/documents'
import { FilesRefusal } from '@/lib/files/client'
import { makeProject } from '@/test-utils/db-fixtures'
import {
  UnmarkedRenderingError,
  fileGeneratedDocument,
  generatedDocumentMarking,
  generatedFilename,
} from './generated'
import {
  FOLDER,
  REPORT_MARKING,
  SERVICE_SHA256,
  SESSION,
  filingInput,
  render,
  renderedBytes,
  storedAsSent,
  type SentUpload,
} from './generated.fixtures'

const {
  files,
  insertDocument,
  getStorageQuotaBytes,
  declareDocuments,
  requireProjectAccess,
  recordAuditEventOrThrow,
  findProjectInOrg,
  getOrCreateProjectFolderByName,
  findRootProjectFolderByName,
  findDocumentAuthoredByRef,
  deleteProjectDocument,
  captureServer,
} = vi.hoisted(() => ({
  files: { upload: vi.fn(), forgetFile: vi.fn() },
  insertDocument: vi.fn(),
  getStorageQuotaBytes: vi.fn(),
  declareDocuments: vi.fn(),
  requireProjectAccess: vi.fn(),
  recordAuditEventOrThrow: vi.fn(),
  findProjectInOrg: vi.fn(),
  getOrCreateProjectFolderByName: vi.fn(),
  findRootProjectFolderByName: vi.fn(),
  findDocumentAuthoredByRef: vi.fn(),
  deleteProjectDocument: vi.fn(),
  captureServer: vi.fn(),
}))

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments }))
vi.mock('@/lib/storage/service', () => ({ getStorageQuotaBytes, STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left' }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEventOrThrow }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg }))
vi.mock('@/lib/projects/folder-service', () => ({ getOrCreateProjectFolderByName, findRootProjectFolderByName }))
vi.mock('@/lib/conversations/restricted-use', () => ({
  recordedRestrictedFolders: vi.fn(async () => []),
  recordedSourceProjects: async () => [],
}))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn(async () => []) }))
vi.mock('./repository', () => ({ findDocumentAuthoredByRef, deleteProjectDocument, insertDocument }))

const file = () => fileGeneratedDocument(filingInput())

const admittedRow = (): NewDocument => insertDocument.mock.calls[0][0] as NewDocument

const onlyUpload = () => {
  expect(files.upload, 'exactly one file is stored per filed document').toHaveBeenCalledTimes(1)
  const [organizationId, fileId, sent] = files.upload.mock.calls[0] as [string, string, SentUpload]
  return { organizationId, fileId, sent }
}

let fetchSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ role: 'editor' })
  findDocumentAuthoredByRef.mockResolvedValue(null)
  findProjectInOrg.mockResolvedValue(makeProject({ id: 'proj-1', collectionName: 'proj_abc' }))
  getOrCreateProjectFolderByName.mockResolvedValue(FOLDER)
  findRootProjectFolderByName.mockResolvedValue(FOLDER)
  getStorageQuotaBytes.mockResolvedValue(1_000_000)
  files.upload.mockImplementation(storedAsSent)
  files.forgetFile.mockResolvedValue(undefined)
  insertDocument.mockResolvedValue(undefined)
  declareDocuments.mockResolvedValue([])
  recordAuditEventOrThrow.mockResolvedValue(undefined)
  deleteProjectDocument.mockResolvedValue(undefined)
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this spec'))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  if (typeof globalThis.crypto?.randomUUID !== 'function') {
    vi.stubGlobal('crypto', { ...globalThis.crypto, randomUUID: () => 'doc-uuid' })
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('fileGeneratedDocument', () => {
  it('files the bytes as an agent-authored row the quota ledger can see', async () => {
    const result = await file()

    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(insertDocument).toHaveBeenCalledTimes(1)

    const row = admittedRow()
    expect(row.authoredBy).toBe('agent')
    expect(row.authoredByProducer).toBe('deep_research')
    expect(row.authoredByRef).toBe('run_7')
    expect(row.authoredByRefKind).toBe('agent_run')
    expect(row.status).toBe('stored')
    expect(row.createdBy).toBe('user-1')
    expect(row.folderId).toBe('folder-1')
    expect(row.organizationId).toBe('org-1')
    expect(row.projectId).toBe('proj-1')
    expect(row.fileSize).toBe(renderedBytes(REPORT_MARKING).byteLength)
    expect(row.visibility).toBeUndefined()
    expect(result.alreadyFiled).toBe(false)
    expect(result.documentId).toBe(row.id)
  })

  it('lands in the destination the resolver names', async () => {
    await file()
    expect(getOrCreateProjectFolderByName).toHaveBeenCalledWith('proj-1', 'Berichte', 'org-1')
  })

  describe('the row names the file the service stored', () => {
    it('stores the rendered bytes, whole, in the home of the project, under the quota of the organisation', async () => {
      await file()

      const { organizationId, sent } = onlyUpload()

      expect(organizationId).toBe('org-1')
      expect(sent.home).toBe('project.proj-1')
      expect(sent.limit).toBe(1_000_000)
      expect(sent.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(sent.body).toEqual(renderedBytes(REPORT_MARKING))
    })

    it('records that same file on the row, with the size and the hash the service measured', async () => {
      await file()

      const { fileId } = onlyUpload()
      const row = admittedRow()
      expect(row.fileId).toBe(fileId)
      expect(row.fileSize).toBe(renderedBytes(REPORT_MARKING).byteLength)
      expect(row.contentHash).toBe(`sha256:${SERVICE_SHA256}`)
    })

    it('stores the bytes before it writes the row', async () => {
      await file()

      expect(files.upload.mock.invocationCallOrder[0]).toBeLessThan(insertDocument.mock.invocationCallOrder[0])
    })

    it('names the row after the title, with the type the producer rendered', async () => {
      await file()

      const row = admittedRow()
      expect(row.filename).toMatch(/^brandschutz-strassenhaeuser-\d{4}-\d{2}-\d{2}\.docx$/)
      expect(row.displayName).toBe('Brandschutz Straßenhäuser')
      expect(row.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
    })

    it('files the row into the project corpus it belongs to', async () => {
      await file()

      expect(admittedRow().collectionName).toBe('proj_abc')
    })
  })

  describe('a machine-authored file says so in its own bytes', () => {
    it('hands the producer the marking rather than letting it choose one', async () => {
      await file()

      expect(render.mock.calls[0][0].marking).toBe(REPORT_MARKING)
      expect(REPORT_MARKING).toBe(
        `AIGenerated=true; AIGenerator=${PRODUCT_NAME}; AIHumanReviewed=false; DigitalSourceType=http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia; AIRunId=run_7`,
      )
    })

    it('carries no run id for a reference that is not a run', () => {
      expect(generatedDocumentMarking('diagram_svg', 'msg_42-1a2b3c4d')).toBe(
        `AIGenerated=true; AIGenerator=${PRODUCT_NAME}; AIHumanReviewed=false; DigitalSourceType=http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia`,
      )
      expect(generatedDocumentMarking('diagram_pdf', 'msg_42-1a2b3c4d')).toBe(
        `AIGenerated=true; AIGenerator=${PRODUCT_NAME}; AIHumanReviewed=false; DigitalSourceType=http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia`,
      )
    })

    it('refuses bytes that do not carry the marking, and stores nothing', async () => {
      render.mockImplementationOnce((context) => ({
        bytes: new TextEncoder().encode('a report with nothing in it about who wrote it'),
        contentType: 'application/pdf',
        marking: context.marking,
      }))

      await expect(file()).rejects.toBeInstanceOf(UnmarkedRenderingError)

      expect(getOrCreateProjectFolderByName).not.toHaveBeenCalled()
      expect(files.upload).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
      expect(recordAuditEventOrThrow).not.toHaveBeenCalled()
    })

    it('refuses a marking the producer built for itself', async () => {
      const wrong = aiProvenanceMarking({})
      render.mockImplementationOnce(() => ({
        bytes: renderedBytes(wrong),
        contentType: 'application/pdf',
        marking: wrong,
      }))

      await expect(file()).rejects.toBeInstanceOf(UnmarkedRenderingError)
      expect(files.upload).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
    })
  })

  describe('the ouroboros test — a generated document is declared and never read', () => {
    it('declares the document once it is audited, with a row no declaration reads: stored, agent-authored, nothing published', async () => {
      const filed = await file()

      expect(admittedRow()).toMatchObject({ status: 'stored', authoredBy: 'agent' })
      expect(declareDocuments).toHaveBeenCalledTimes(1)
      expect(declareDocuments).toHaveBeenCalledWith('org-1', [filed.documentId])
      expect(recordAuditEventOrThrow.mock.invocationCallOrder[0]).toBeLessThan(declareDocuments.mock.invocationCallOrder[0])
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('declares nothing and makes no HTTP request when the audit write undoes the filing', async () => {
      recordAuditEventOrThrow.mockRejectedValueOnce(new Error('audit rejected'))

      await expect(file()).rejects.toThrow('audit rejected')

      expect(declareDocuments).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('files the document all the same when the declaration fails, and keeps its file', async () => {
      declareDocuments.mockRejectedValueOnce(new Error('the file service did not answer'))

      const filed = await file()

      expect(filed.alreadyFiled).toBe(false)
      expect(files.forgetFile).not.toHaveBeenCalled()
      expect(deleteProjectDocument).not.toHaveBeenCalled()
    })
  })

  describe('the product event', () => {
    it('sends document_uploaded with source agent for a document it filed, as the person it acted for', async () => {
      const filed = await file()

      expect(captureServer).toHaveBeenCalledTimes(1)
      const { event, distinctId, organizationId, properties } = captureServer.mock.calls[0][0]
      expect(event).toBe('document_uploaded')
      expect(distinctId).toBe(SESSION.userId)
      expect(organizationId).toBe(SESSION.organizationId)
      expect(properties).toMatchObject({
        source: 'agent',
        shelf: 'project',
        file_count: 1,
        document_id: filed.documentId,
        replaced: false,
      })
    })

    it('sends nothing for a document that was already filed', async () => {
      findDocumentAuthoredByRef.mockResolvedValue({ id: 'doc-old', filename: 'old.md', folderId: null })

      await file()

      expect(captureServer).not.toHaveBeenCalled()
    })

    it('sends nothing when the audit write undoes the filing', async () => {
      recordAuditEventOrThrow.mockRejectedValueOnce(new Error('audit rejected'))

      await expect(file()).rejects.toThrow('audit rejected')

      expect(captureServer).not.toHaveBeenCalled()
    })
  })

  it('surfaces a quota refusal of the service and writes no row', async () => {
    files.upload.mockRejectedValue(
      new FilesRefusal('upload', 507, { error: 'over_limit', message: 'over the limit', used: 1_000_000, limit: 1_000_000 }),
    )

    await expect(file()).rejects.toBeInstanceOf(InsufficientStorageError)

    expect(insertDocument).not.toHaveBeenCalled()
    expect(deleteProjectDocument).not.toHaveBeenCalled()
    expect(recordAuditEventOrThrow).not.toHaveBeenCalled()
  })

  it('forgets the file when the row cannot be written', async () => {
    insertDocument.mockRejectedValue(new Error('deadlock detected'))

    await expect(file()).rejects.toThrow('deadlock detected')

    expect(files.forgetFile).toHaveBeenCalledWith('org-1', onlyUpload().fileId)
    expect(recordAuditEventOrThrow).not.toHaveBeenCalled()
  })

  it('files a project that does not exist as a 404 rather than as an orphan file', async () => {
    findProjectInOrg.mockResolvedValue(null)
    await expect(file()).rejects.toBeInstanceOf(NotFoundError)
    expect(files.upload).not.toHaveBeenCalled()
  })
})

describe('generatedFilename', () => {
  const day = new Date('2026-08-20T11:00:00Z')

  it('spells the umlauts rather than stripping them, and keeps a foreign name whole', () => {
    expect(generatedFilename('Fluchtweglängen Gebäudeklasse 4', 'application/pdf', day)).toBe(
      'fluchtweglaengen-gebaeudeklasse-4-2026-08-20.pdf',
    )
    expect(generatedFilename('Gutachten Łódź', 'application/pdf', day)).toBe(
      'gutachten-lodz-2026-08-20.pdf',
    )
  })
})
