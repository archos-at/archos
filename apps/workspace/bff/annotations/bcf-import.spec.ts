/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BcfRead, BcfTopicRead, BcfViewpointRead } from '@/lib/bcf/model'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { AnnotationRecord } from './repository'
import { MAX_ANNOTATION_BODY, MAX_REPLIES_PER_ANNOTATION } from './types'
import { EMPTY_COMPONENTS, type ParsedViewpoint } from './viewpoint-wire'
import { frameBox } from './view-frame'

const db = vi.hoisted(() => ({
  closings: [] as unknown[],
  batches: [] as { filename: string }[],
  replies: [] as unknown[],
  views: [] as { annotationId: string; createdAt: Date; sourceGuid: string | null }[],
}))

const mocks = vi.hoisted(() => ({
  readBcf: vi.fn(),
  model: vi.fn(),
  marks: vi.fn(),
  insertMarks: vi.fn(),
  updateAnnotation: vi.fn(),
  viewpointsOf: vi.fn(),
  admitSnapshot: vi.fn(),
  storeSnapshot: vi.fn(),
  traceSet: vi.fn(),
  announce: vi.fn(),
  readableDocument: vi.fn(),
  selectionBox: vi.fn(),
}))

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/bcf/read', () => ({ readBcf: mocks.readBcf }))
vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: mocks.model }))
vi.mock('@/lib/bim/model-bounds', () => ({ selectionBox: mocks.selectionBox }))
vi.mock('@/lib/documents/document-reader', () => ({ internalRead: () => ({}) }))
vi.mock('@/lib/documents/may-open', () => ({ mayWriteDocument: vi.fn(async () => new Set()) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, run: () => unknown) => run() }))
vi.mock('@/lib/db', () => {
  const tx = {
    insert: () => ({ values: (rows: unknown[]) => ({ onConflictDoNothing: async () => db.replies.push(...rows) }) }),
    update: () => ({ set: (values: unknown) => ({ where: async () => db.closings.push(values) }) }),
  }
  return {
    getDb: () => ({
      insert: () => ({ values: (batch: { filename: string }) => ({ returning: async () => (db.batches.push(batch), [{ id: 'import-1' }]) }) }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
      transaction: (run: (handle: typeof tx) => unknown) => run(tx),
    }),
    tx,
  }
})
vi.mock('./annotation-access', () => ({
  PERSON: { kind: 'person' },
  requireWritableDocument: vi.fn(async () => ({ id: 'doc-1', organizationId: 'org-1', projectId: 'project-1', publishedVersionId: 'v-1', scope: 'project', conversationId: null, ownerUserId: null })),
}))
vi.mock('./annotation-events', () => ({ announce: mocks.announce }))
vi.mock('./annotation-notifications', () => ({ traceAssigned: vi.fn(), traceSet: mocks.traceSet }))
vi.mock('./repository', () => ({ insertDocumentAnnotations: mocks.insertMarks, listDocumentAnnotations: mocks.marks }))
vi.mock('./service', () => ({ updateAnnotation: mocks.updateAnnotation }))
vi.mock('./viewpoint-carry', () => ({
  presentGlobalIds: vi.fn(async (_model: string, _org: string, ids: string[]) => new Set(ids)),
  onlyPresent: (view: unknown) => view,
  viewGlobalIds: () => [],
}))
vi.mock('./viewpoint-repository', () => ({
  viewpointsOf: mocks.viewpointsOf,
  insertViewpoint: vi.fn(async (_tx: unknown, values: { annotationId: string; createdAt: Date; sourceGuid: string | null }) => {
    db.views.push(values)
    return { id: `view-${db.views.length}`, ...values }
  }),
}))
vi.mock('./viewpoint-service', () => ({ admitSnapshot: mocks.admitSnapshot, storeSnapshot: mocks.storeSnapshot }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: mocks.readableDocument }))
vi.mock('@/lib/files/client', () => ({ files: { bytes: vi.fn(async () => new Response(new Uint8Array([80, 75]))) } }))

const { importAnnotationsBcf, MAX_BCF_TOPICS, MAX_IMPORTED_VIEWS_PER_TOPIC } = await import('./bcf-import')

const session = { userId: 'user-anna', organizationId: 'org-1', email: 'anna@office.example' } as AuthorizedSession
const upload = { name: '  ', bytes: new Uint8Array([1]) }

const camera: ParsedViewpoint = {
  camera: { type: 'perspective', position: { x: 1, y: 2, z: 3 }, direction: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, aspectRatio: 1.5, fieldOfView: 60 },
  clippingPlanes: [],
  components: EMPTY_COMPONENTS,
  pin: null,
}

const noCuts = { planes: 0, selection: 0, coloring: 0, visibility: false, snapshot: null, camera: false }
const viewNumbered = (n: number, snapshot = false): BcfViewpointRead => ({
  guid: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  view: camera,
  snapshot: snapshot ? { contentType: 'image/png', bytes: new Uint8Array([0]) } : null,
  cuts: noCuts,
})

const commentNumbered = (n: number, text: string) => ({
  guid: `3f2504e0-4f89-11d3-9a0c-${String(n).padStart(12, '0')}`,
  date: null,
  author: null,
  text,
  modifiedDate: null,
  modifiedAuthor: null,
  viewpointGuid: null,
})

const topicWith = (values: Partial<BcfTopicRead> = {}): BcfTopicRead => ({
  guid: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  folder: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  title: 'Bearing missing',
  description: null,
  topicType: 'Issue',
  topicStatus: 'Open',
  priority: null,
  labels: [],
  assignedTo: null,
  dueDate: null,
  stage: null,
  serverAssignedId: null,
  creationDate: null,
  creationAuthor: 'max@other.example',
  modifiedDate: null,
  modifiedAuthor: null,
  files: [],
  relatedTopics: [],
  comments: [],
  viewpoints: [viewNumbered(1)],
  viewpointsWithoutCamera: 0,
  ...values,
})

const fileOf = (topics: BcfTopicRead[]): BcfRead => ({ version: '2.1', topics, unread: [] })

beforeEach(() => {
  vi.clearAllMocks()
  db.closings.length = 0
  db.batches.length = 0
  db.replies.length = 0
  db.views.length = 0
  mocks.model.mockResolvedValue({ id: 'model-1', status: 'ready', summary: null })
  mocks.marks.mockResolvedValue([])
  mocks.viewpointsOf.mockResolvedValue([])
  mocks.admitSnapshot.mockResolvedValue({ ok: true, snapshot: { contentType: 'image/png', bytes: new Uint8Array([0]) } })
  mocks.storeSnapshot.mockResolvedValue(true)
  mocks.insertMarks.mockImplementation(async (input: { marks: Partial<DocumentAnnotationRow>[] }, afterInsert?: (tx: unknown, rows: unknown[]) => Promise<void>) => {
    const row = { id: 'mark-new', number: 1, status: 'open', assigneeUserId: null, ...input.marks[0] } as DocumentAnnotationRow
    const { tx } = (await import('@/lib/db')) as unknown as { tx: unknown }
    await afterInsert?.(tx, [row])
    return [row]
  })
})

describe('importing a BCF file onto a model', () => {
  it('creates a closed topic as a closed mark and never announces it as a new open one', async () => {
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ topicStatus: 'Closed' })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(result.counts.created).toBe(1)
    expect(db.closings).toEqual([expect.objectContaining({ status: 'resolved', closedBy: 'user-anna' })])
    expect(mocks.traceSet).not.toHaveBeenCalled()
  })

  it('stores a viewpoint that came without a camera with the camera that frames the elements it selects', async () => {
    const box = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }
    mocks.selectionBox.mockResolvedValue(box)
    const selection = ['1kTvXnbbzCWw8lcMd1dR4o']
    const withoutCamera = { ...viewNumbered(1), view: { ...camera, camera: null, components: { ...EMPTY_COMPONENTS, selection } } }
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: [withoutCamera] })]))

    const result = await importAnnotationsBcf(session, 'doc-1', upload)

    expect(result.counts.created).toBe(1)
    expect(db.views).toEqual([expect.objectContaining({ camera: frameBox(box), selectionIds: selection })])
  })

  it('takes a viewpoint without a camera as no view when the model has no shape to frame it on', async () => {
    mocks.selectionBox.mockResolvedValue(null)
    const withoutCamera = { ...viewNumbered(1), view: { ...camera, camera: null, components: { ...EMPTY_COMPONENTS, selection: ['1kTvXnbbzCWw8lcMd1dR4o'] } } }
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: [withoutCamera] })]))

    const result = await importAnnotationsBcf(session, 'doc-1', upload)

    expect(result.topics[0]).toMatchObject({ outcome: 'skipped', reason: 'no_view' })
    expect(db.views).toEqual([])
  })

  it('keeps the newest views of a topic, the last in the file the newest, and says how many it left out', async () => {
    const views = Array.from({ length: MAX_IMPORTED_VIEWS_PER_TOPIC + 2 }, (_, at) => viewNumbered(at + 1))
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: views })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(db.views).toHaveLength(MAX_IMPORTED_VIEWS_PER_TOPIC)
    expect(db.views[0].sourceGuid).toBe(views[2].guid)
    const times = db.views.map((view) => view.createdAt.getTime())
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(new Set(times).size).toBe(times.length)
    expect(result.topics[0].notes).toContainEqual({ key: 'viewsCut', count: 2 })
  })

  it('says how many views it could not take and what the ones it took lost, whichever view lost it', async () => {
    const trimmed = { ...viewNumbered(1), cuts: { ...noCuts, coloring: 3, visibility: true, camera: true, planes: 1 } }
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: [trimmed, viewNumbered(2)], viewpointsWithoutCamera: 2 })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(result.topics[0].notes).toEqual([
      { key: 'type', value: 'Issue' },
      { key: 'planesCut', count: 1 },
      { key: 'cut', value: 'coloring', count: 3 },
      { key: 'cut', value: 'visibility' },
      { key: 'cut', value: 'camera' },
      { key: 'viewsCut', count: 2 },
    ])
  })

  it('says of a first import too which comments a thread did not hold, and that one was shortened', async () => {
    const long = commentNumbered(0, 'x'.repeat(MAX_ANNOTATION_BODY + 1))
    const comments = [long, ...Array.from({ length: MAX_REPLIES_PER_ANNOTATION + 29 }, (_, at) => commentNumbered(at + 1, `Comment ${at}`))]
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ topicType: null, comments })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(db.replies).toHaveLength(MAX_REPLIES_PER_ANNOTATION)
    expect(result.topics[0].notes).toEqual([{ key: 'cut' }, { key: 'repliesCut', count: 30 }])
  })

  it('checks a picture from a file like a captured one and stores none it refuses', async () => {
    mocks.admitSnapshot.mockResolvedValue({ ok: false, reason: 'not-an-image' })
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: [viewNumbered(1, true)] })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(mocks.storeSnapshot).not.toHaveBeenCalled()
    expect(result.topics[0].notes).toContainEqual({ key: 'snapshot', value: 'not_an_image' })
  })

  it('brings a BCF document of the model’s project on with the same importer, named as the document is', async () => {
    mocks.readableDocument.mockResolvedValue({ id: 'bcf-1', projectId: 'project-1', filename: 'Koordination KW49.bcfzip', status: 'stored', fileSize: 2, fileId: 'file-bcf-1' })
    mocks.readBcf.mockReturnValue(fileOf([topicWith()]))
    const result = await importAnnotationsBcf(session, 'doc-1', { sourceDocumentId: 'bcf-1' })
    expect(mocks.readableDocument).toHaveBeenCalledWith(session, 'bcf-1', 'read')
    expect(mocks.readBcf).toHaveBeenCalledWith(new Uint8Array([80, 75]))
    expect(db.batches).toEqual([expect.objectContaining({ filename: 'Koordination KW49.bcfzip' })])
    expect(result).toMatchObject({ importId: 'import-1', counts: { created: 1 }, topics: [{ outcome: 'created', annotationId: 'mark-new' }] })
  })

  it('refuses a BCF document of another project before it writes anything', async () => {
    mocks.readableDocument.mockResolvedValue({ id: 'bcf-2', projectId: 'project-2', filename: 'Fremd.bcfzip', status: 'stored', fileSize: 2 })
    await expect(importAnnotationsBcf(session, 'doc-1', { sourceDocumentId: 'bcf-2' })).rejects.toMatchObject({
      details: expect.objectContaining({ reason: 'other-project' }),
    })
    expect(mocks.readBcf).not.toHaveBeenCalled()
    expect(db.batches).toEqual([])
  })

  it('refuses a file with more topics than a document holds marks', async () => {
    mocks.readBcf.mockReturnValue(fileOf(Array.from({ length: MAX_BCF_TOPICS + 1 }, () => topicWith())))
    await expect(importAnnotationsBcf(session, 'doc-1', upload)).rejects.toMatchObject({ details: expect.objectContaining({ reason: 'too-many-topics' }) })
    expect(mocks.insertMarks).not.toHaveBeenCalled()
  })

  it('keeps the comment a colleague added when the status change cannot be made, and says the status was kept', async () => {
    const existing = {
      id: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
      number: 4,
      anchor: 'view',
      status: 'open',
      updatedAt: new Date('2026-12-01T08:00:00Z'),
      sourceTopicGuid: null,
      replies: [],
    } as unknown as AnnotationRecord
    mocks.marks.mockResolvedValue([existing])
    mocks.updateAnnotation.mockRejectedValue(new Error('changed meanwhile'))
    const comment = { guid: '3f2504e0-4f89-11d3-9a0c-0305e82c33c1', date: new Date('2026-12-02T08:00:00Z'), author: 'max@other.example', text: 'Fixed on site.', modifiedDate: null, modifiedAuthor: null, viewpointGuid: null }
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ topicStatus: 'Closed', modifiedDate: new Date('2026-12-02T09:00:00Z'), comments: [comment], viewpoints: [] })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(result.topics[0]).toMatchObject({ outcome: 'updated', replies: 1, status: null })
    expect(result.topics[0].notes).toContainEqual({ key: 'statusKept', value: 'Closed' })
    expect(db.replies).toEqual([expect.objectContaining({ createdBy: 'user-anna', sourceAuthor: 'max@other.example' })])
  })

  it('dismisses an open mark whose topic comes back rejected later, in the words of the file', async () => {
    const existing = { id: '3f2504e0-4f89-11d3-9a0c-0305e82c3301', number: 4, anchor: 'view', status: 'open', updatedAt: new Date('2026-12-01T08:00:00Z'), sourceTopicGuid: null, replies: [] } as unknown as AnnotationRecord
    mocks.marks.mockResolvedValue([existing])
    mocks.updateAnnotation.mockResolvedValue({})
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ topicStatus: 'Rejected', modifiedDate: new Date('2026-12-02T09:00:00Z'), viewpoints: [] })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(mocks.updateAnnotation).toHaveBeenCalledWith(session, 'doc-1', existing.id, { status: 'dismissed', expectedStatus: 'open' }, { kind: 'person', fromBcfFile: true })
    expect(result.topics[0]).toMatchObject({ outcome: 'updated', status: 'dismissed', notes: [] })
  })

  it('keeps who wrote a new topic, when, and the words of the file it could not take as they were', async () => {
    const written = new Date('2026-11-20T09:30:00Z')
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ creationDate: written, topicType: 'Coordination', assignedTo: 'eva@other.example' })]))
    await importAnnotationsBcf(session, 'doc-1', upload)
    expect(mocks.insertMarks.mock.calls[0][0].marks[0]).toMatchObject({
      sourceAuthor: 'max@other.example',
      sourceDate: written,
      sourceWords: [
        { key: 'type', value: 'Coordination' },
        { key: 'assignee', value: 'eva@other.example' },
      ],
    })
  })

  it('takes a view named twice in the file once', async () => {
    mocks.readBcf.mockReturnValue(fileOf([topicWith({ viewpoints: [viewNumbered(1), viewNumbered(1)] })]))
    const result = await importAnnotationsBcf(session, 'doc-1', upload)
    expect(result.counts.created).toBe(1)
    expect(db.views).toHaveLength(1)
  })

  it('dates nothing it brings in after the moment of the import, and names a file without a name', async () => {
    const comments = [1, 2, 3].map((n) => ({ guid: `3f2504e0-4f89-11d3-9a0c-0305e82c33c${n}`, date: null, author: null, text: `Comment ${n}`, modifiedDate: null, modifiedAuthor: null, viewpointGuid: null }))
    mocks.readBcf.mockReturnValue(fileOf(Array.from({ length: 3 }, (_, at) => topicWith({ guid: `3f2504e0-4f89-11d3-9a0c-0305e82c330${at}`, comments }))))
    const before = Date.now()
    await importAnnotationsBcf(session, 'doc-1', upload)
    const after = Date.now()
    const times = [...(db.replies as { createdAt: Date }[]), ...db.views].map((row) => row.createdAt.getTime())
    expect(Math.max(...times)).toBeLessThanOrEqual(after)
    expect(Math.min(...times)).toBeGreaterThan(before - 1000)
    const firstThread = (db.replies as { createdAt: Date; body: string }[]).slice(0, 3)
    expect(firstThread.map((reply) => reply.body)).toEqual(['Comment 1', 'Comment 2', 'Comment 3'])
    expect(firstThread.map((reply) => reply.createdAt.getTime())).toEqual([...firstThread.map((reply) => reply.createdAt.getTime())].sort((a, b) => a - b))
    expect(db.batches[0].filename).toBe('file.bcfzip')
  })
})
