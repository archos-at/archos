// @disk-inputs: public/excalidraw/fonts/Liberation/**
/**
 * @vitest-environment node
 */
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/server', () => ({ getTranslations: vi.fn(async () => (key: string, values: Record<string, unknown>) => `${key} ${Object.values(values).join()}`) }))
vi.mock('@/lib/agent-api/acting-session', () => ({ admitHandOver: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/version-content', () => ({ mayReceiveVersionBytes: vi.fn(async () => true) }))
vi.mock('@/lib/documents/version-repository', () => ({ findDocumentVersion: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { bytes: vi.fn(), picture: vi.fn() } }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({})) }))
vi.mock('./repository', () => ({ listDrawings: vi.fn() }))
vi.mock('./service', () => ({ placeOf: vi.fn(), drawnVersions: vi.fn(async () => []) }))

import { AGENT_KIND } from '@/lib/agent-kind'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { PlanDrawingRow } from '@/lib/db/schema/plan-drawings'
import { getAccessibleDocument } from '@/lib/documents/access'
import { mayReceiveVersionBytes } from '@/lib/documents/version-content'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { exportPlanDrawings } from './export'
import { listDrawings, type DrawnOn } from './repository'
import { drawnVersions, placeOf } from './service'

const session = { userId: 'user_1', organizationId: 'org_1' } as Partial<AuthorizedSession> as AuthorizedSession
const doc = { id: 'doc', organizationId: 'org_1', filename: 'EG.pdf', contentType: 'application/pdf', publishedVersionId: 'now', fileId: 'file-now' } as Partial<Document> as Document
const row = (more: object = {}) => ({ page: 1, form: 'skeleton', elements: [{ type: 'ellipse', x: 1, y: 1, width: 90, height: 90 }], authorKind: 'person', ...more }) as unknown as PlanDrawingRow
const at = (versionId: string): DrawnOn => ({ organizationId: 'org_1', documentId: 'doc', versionId })

beforeEach(async () => {
  vi.clearAllMocks()
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 300])
  const bytes = await pdf.save()
  vi.mocked(files.bytes).mockImplementation(async () => new Response(new Uint8Array(bytes)))
  vi.mocked(getAccessibleDocument).mockResolvedValue(doc)
  vi.mocked(placeOf).mockImplementation(async (_, __, versionId) => at(versionId ?? 'now'))
  vi.mocked(findDocumentVersion).mockResolvedValue({ id: 'then', fileId: 'file-then', contentType: 'application/pdf' } as Partial<DocumentVersion> as DocumentVersion)
  vi.mocked(listDrawings).mockResolvedValue([row()])
})

describe('the plan as a PDF with its drawings', () => {
  it('is a PDF named after the plan, and counts as a download of that version', async () => {
    const { filename, bytes } = await exportPlanDrawings(session, 'doc', {})
    expect(filename).toBe('preview.drawings.pdfName EG.pdf')
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, doc, 'download', { asPdf: true, versionId: 'now' })
  })

  it('writes on the file of the version that was asked for, if the caller may have it', async () => {
    await exportPlanDrawings(session, 'doc', { versionId: 'then' })
    expect(files.bytes).toHaveBeenCalledWith('org_1', 'file-then', { form: 'original' })
    vi.mocked(mayReceiveVersionBytes).mockResolvedValueOnce(false)
    await expect(exportPlanDrawings(session, 'doc', { versionId: 'then' })).rejects.toBeInstanceOf(NotFoundError)
  })

  it('takes older drawings only from versions of this plan', async () => {
    vi.mocked(drawnVersions).mockResolvedValue([{ documentId: 'before', versionId: 'then', code: 'B' }] as Awaited<ReturnType<typeof drawnVersions>>)
    await exportPlanDrawings(session, 'doc', { older: 'then' })
    expect(vi.mocked(listDrawings).mock.calls.map(([place]) => place.documentId)).toEqual(['before', 'doc'])
    await expect(exportPlanDrawings(session, 'doc', { older: 'then,elsewhere' })).rejects.toMatchObject({ details: { reason: 'not-this-document' } })
  })

  it('marks a PDF that holds what the agent drew', async () => {
    const isMarked = async () => Buffer.from((await exportPlanDrawings(session, 'doc', {})).bytes).includes('AIGenerated=true')
    expect(await isMarked()).toBe(false)
    vi.mocked(listDrawings).mockResolvedValue([row({ authorKind: AGENT_KIND })])
    expect(await isMarked()).toBe(true)
  })

  it('says why there is no PDF', async () => {
    vi.mocked(files.bytes).mockResolvedValue(new Response('not a pdf'))
    await expect(exportPlanDrawings(session, 'doc', {})).rejects.toMatchObject({ details: { reason: 'unreadable' } })
    vi.mocked(listDrawings).mockResolvedValue([])
    await expect(exportPlanDrawings(session, 'doc', {})).rejects.toMatchObject({ details: { reason: 'no-drawings' } })
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })
})
