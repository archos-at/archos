/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import { makeDocument } from '@/test-utils/db-fixtures'

vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: { upload: vi.fn(), bytes: vi.fn(), forgetFile: vi.fn() },
}))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./annotation-access', () => ({ requireWritableDocument: vi.fn() }))
vi.mock('./repository', () => ({ findDocumentAnnotation: vi.fn() }))
vi.mock('./viewpoint-repository', () => ({ findViewpoint: vi.fn(), setSnapshotOnce: vi.fn(), viewpointsOf: vi.fn() }))

const { FilesRefusal, files } = await import('@/lib/files/client')
const { getAccessibleDocument } = await import('@/lib/documents/access')
const { findDocumentAnnotation } = await import('./repository')
const { findViewpoint, setSnapshotOnce } = await import('./viewpoint-repository')
const { snapshotBytes, storeSnapshot, viewpointSnapshotResponse } = await import('./viewpoint-service')

const session = { userId: 'user-anna', organizationId: 'org-1' } as AuthorizedSession
const doc = makeDocument({ id: 'doc-1', organizationId: 'org-1', scope: 'project', projectId: 'project-1' })
const picture = { contentType: 'image/png' as const, bytes: new Uint8Array([137, 80, 78, 71]) }
const view = (values: Partial<AnnotationViewpointRow> = {}) =>
  ({ id: 'view-1', organizationId: 'org-1', snapshotFileId: 'file-1', snapshotType: 'image/png', ...values }) as AnnotationViewpointRow

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(setSnapshotOnce).mockResolvedValue(true)
  vi.mocked(getAccessibleDocument).mockResolvedValue(doc)
  vi.mocked(findDocumentAnnotation).mockResolvedValue({ anchor: 'view' } as Awaited<ReturnType<typeof findDocumentAnnotation>>)
})

describe('the picture of a view', () => {
  it('is stored as a file in the home of its document, and the view names that file', async () => {
    expect(await storeSnapshot(doc, { id: 'view-1' }, picture)).toBe(true)

    const [organization, fileId, sent] = vi.mocked(files.upload).mock.calls[0]
    expect(organization).toBe('org-1')
    expect(sent).toMatchObject({ home: 'project.project-1', contentType: 'image/png', length: 4 })
    expect(setSnapshotOnce).toHaveBeenCalledWith('org-1', 'view-1', { fileId, contentType: 'image/png', bytes: 4 })
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('is taken back when the view had its picture already', async () => {
    vi.mocked(setSnapshotOnce).mockResolvedValue(false)

    expect(await storeSnapshot(doc, { id: 'view-1' }, picture)).toBe(false)

    expect(files.forgetFile).toHaveBeenCalledWith('org-1', vi.mocked(files.upload).mock.calls[0][1])
  })

  it('is read from the file the view names; a view that names none reads nothing', async () => {
    vi.mocked(files.bytes).mockResolvedValue(new Response(picture.bytes))

    expect(await snapshotBytes(view())).toEqual(picture.bytes)
    expect(files.bytes).toHaveBeenCalledWith('org-1', 'file-1')
    expect(await snapshotBytes(view({ snapshotFileId: null }))).toBeNull()
    expect(files.bytes).toHaveBeenCalledTimes(1)
  })

  it('is served with its type, and answers 404 once the service no longer holds the file', async () => {
    vi.mocked(findViewpoint).mockResolvedValue(view())
    vi.mocked(files.bytes).mockResolvedValueOnce(new Response(picture.bytes))

    const response = await viewpointSnapshotResponse(session, 'doc-1', 'mark-1')
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(picture.bytes)

    vi.mocked(files.bytes).mockRejectedValueOnce(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'gone' }))
    await expect(viewpointSnapshotResponse(session, 'doc-1', 'mark-1')).rejects.toMatchObject({ status: 404 })
  })
})
