/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(() => false) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: vi.fn(async () => true) }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/documents/revision-title-block', () => ({ currentTitleBlock: vi.fn(async () => ({ row: null, reading: { code: 'C', issuedOn: null } })) }))
vi.mock('@/lib/documents/sheet-revisions-repository', () => ({ ISSUED_STATES: ['published', 'superseded'], listIssuedRevisions: vi.fn(async () => []) }))
vi.mock('@/lib/documents/version-repository', () => ({ findDocumentVersion: vi.fn(async () => null) }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map([['user_1', { name: 'Anna Berger' }]])) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({ kind: 'member', userId: 'user_1' })) }))
vi.mock('./repository', () => ({
  copyDrawings: vi.fn(async () => 2),
  deleteDrawing: vi.fn(),
  findDrawing: vi.fn(async () => null),
  insertDrawing: vi.fn(),
  listDrawings: vi.fn(async () => []),
  replaceOwnDrawings: vi.fn(),
  versionsWithDrawings: vi.fn(async () => []),
}))

import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PRODUCT_NAME } from '@/lib/brand'
import type { Document } from '@/lib/db/schema/documents'
import type { PlanDrawingRow } from '@/lib/db/schema/plan-drawings'
import { getAccessibleDocument } from '@/lib/documents/access'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { copyDrawings, deleteDrawing, findDrawing, insertDrawing, listDrawings, replaceOwnDrawings, versionsWithDrawings } from './repository'
import { copyPlanDrawings, deletePlanDrawing, drawOnPlan, listPlanDrawings, saveOwnDrawing } from './service'

const DOC = '11111111-1111-4111-8111-111111111111'
const OLDER_DOC = '11111111-1111-4111-8111-222222222222'
const VERSION = '22222222-2222-4222-8222-222222222222'
const OLDER = '22222222-2222-4222-8222-333333333333'
const DRAWING = '33333333-3333-4333-8333-333333333333'

const session = { userId: 'user_1', organizationId: 'org_1', role: 'member', name: 'Anna Berger', permissions: [], featureFlags: [] } as Partial<AuthorizedSession> as AuthorizedSession
const doc = (more: Partial<Document> = {}) =>
  ({ id: DOC, organizationId: 'org_1', filename: 'EG_C.pdf', contentType: 'application/pdf', publishedVersionId: VERSION, ...more }) as Partial<Document> as Document
const row = (more: Partial<PlanDrawingRow> = {}): PlanDrawingRow => ({
  id: DRAWING,
  organizationId: 'org_1',
  documentId: DOC,
  versionId: VERSION,
  page: 1,
  form: 'scene',
  elements: [{ type: 'freedraw' }],
  title: null,
  authorKind: 'person',
  createdBy: 'user_1',
  copiedFromId: null,
  revision: 1,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
  ...more,
})
const drawn = { versionId: VERSION, page: 1, elements: [], replaces: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(actingReaderIsAgent).mockReturnValue(false)
  vi.mocked(getAccessibleDocument).mockImplementation(async (_, id) => (id === OLDER_DOC ? doc({ id: OLDER_DOC, publishedVersionId: OLDER }) : doc()))
})

describe('reading the drawings on a plan', () => {
  it('says whose each one is and who may remove it', async () => {
    vi.mocked(listDrawings).mockResolvedValue([row(), row({ createdBy: 'user_2' }), row({ authorKind: 'agent', createdBy: 'user_2' })])
    const { drawings } = await listPlanDrawings(session, DOC)
    expect(drawings.map(({ mine, mayDelete, authorName }) => [mine, mayDelete, authorName])).toEqual([
      [true, true, 'Anna Berger'],
      [false, false, null],
      [false, true, PRODUCT_NAME],
    ])
  })

  it('names the versions of the plans it replaced after its own, each by the Index it prints', async () => {
    const version = { filename: 'EG.pdf', number: 1, code: null, drawings: 1, people: ['user_1'], byAgent: true }
    vi.mocked(loadRevisionLinks).mockResolvedValue(new Map([[DOC, { supersedes: [{ id: OLDER_DOC }] }]]) as unknown as Awaited<ReturnType<typeof loadRevisionLinks>>)
    vi.mocked(versionsWithDrawings).mockResolvedValue([
      { ...version, documentId: OLDER_DOC, versionId: OLDER, code: 'B' },
      { ...version, documentId: DOC, versionId: VERSION },
    ])
    const { versions } = await listPlanDrawings(session, DOC)
    expect(versions.map(({ versionId, code, current }) => [versionId, code, current])).toEqual([
      [VERSION, 'C', true],
      [OLDER, 'B', false],
    ])
    expect(versions[0].authors).toEqual(['Anna Berger', PRODUCT_NAME])
  })

  it('refuses a version of another document', async () => {
    await expect(listPlanDrawings(session, DOC, { versionId: OLDER })).rejects.toBeInstanceOf(UnprocessableError)
  })

  it('answers nothing for a file that has no pages', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc({ filename: 'haus.ifc', contentType: 'application/x-step' }))
    expect(await listPlanDrawings(session, DOC)).toMatchObject({ versionId: null, mayDraw: false, drawings: [], versions: [] })
  })
})

describe('drawing', () => {
  it('saves a person’s scene on the version they saw and tells the others on the plan', async () => {
    vi.mocked(replaceOwnDrawings).mockResolvedValue(row())
    expect((await saveOwnDrawing(session, DOC, drawn)).drawing?.id).toBe(DRAWING)
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, DOC, 'write')
    expect(publishToDocumentRoom).toHaveBeenCalledWith(DOC, expect.objectContaining({ kind: 'drawings.changed' }))
  })

  it('refuses a scene over a drawing that changed since', async () => {
    vi.mocked(replaceOwnDrawings).mockResolvedValue('conflict')
    await expect(saveOwnDrawing(session, DOC, drawn)).rejects.toBeInstanceOf(ConflictError)
    expect(publishToDocumentRoom).not.toHaveBeenCalled()
  })

  it('lets the agent draw on an older version, marked as its own, and never over a person’s hand', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(true)
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: OLDER, state: 'superseded' } as unknown as Awaited<ReturnType<typeof findDocumentVersion>>)
    vi.mocked(insertDrawing).mockImplementation(async (values) => row({ ...values } as Partial<PlanDrawingRow>))
    const { drawing } = await drawOnPlan(session, DOC, { versionId: OLDER, page: 2, elements: [{ type: 'rectangle', x: 1, y: 1, width: 5, height: 5 }] })
    expect(drawing).toMatchObject({ versionId: OLDER, page: 2, form: 'skeleton', authorKind: 'agent', authorName: PRODUCT_NAME, mine: false })
    await expect(saveOwnDrawing(session, DOC, drawn)).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('refuses elements that cannot be drawn', async () => {
    await expect(drawOnPlan(session, DOC, { page: 1, elements: [{ type: 'iframe', x: 0, y: 0 }] })).rejects.toBeInstanceOf(UnprocessableError)
    expect(insertDrawing).not.toHaveBeenCalled()
  })
})

describe('copying an older version’s drawings', () => {
  it('needs the right to read the one and to write the other', async () => {
    expect(await copyPlanDrawings(session, DOC, { from: { documentId: OLDER_DOC, versionId: OLDER } })).toEqual({ copied: 2 })
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, OLDER_DOC, 'read')
    expect(vi.mocked(copyDrawings).mock.calls[0].slice(0, 2)).toMatchObject([{ versionId: OLDER }, { versionId: VERSION }])
  })

  it('refuses a version onto itself', async () => {
    await expect(copyPlanDrawings(session, DOC, { from: { documentId: DOC, versionId: VERSION } })).rejects.toBeInstanceOf(UnprocessableError)
  })
})

describe('removing a drawing', () => {
  it.each([
    ['your own', {}, false, true],
    ['a colleague’s', { createdBy: 'user_2' }, false, false],
    ['the agent’s', { authorKind: 'agent', createdBy: 'user_2' }, false, true],
    ['a person’s, as the agent', {}, true, false],
  ] as const)('%s', async (_, found, asAgent, allowed) => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(asAgent)
    vi.mocked(findDrawing).mockResolvedValue(row(found))
    const removal = deletePlanDrawing(session, DOC, DRAWING)
    if (allowed) await removal
    else await expect(removal).rejects.toBeInstanceOf(ForbiddenError)
    expect(vi.mocked(deleteDrawing).mock.calls.length).toBe(allowed ? 1 : 0)
  })

  it('answers not found for one that is not there', async () => {
    vi.mocked(findDrawing).mockResolvedValue(null)
    await expect(deletePlanDrawing(session, DOC, DRAWING)).rejects.toBeInstanceOf(NotFoundError)
  })
})
