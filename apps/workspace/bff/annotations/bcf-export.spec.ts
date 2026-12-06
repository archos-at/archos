/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn() }))
vi.mock('@/lib/bim/model-bounds', () => ({ selectionBox: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('./repository', () => ({ listDocumentAnnotations: vi.fn() }))
vi.mock('./viewpoint-service', () => ({ snapshotBytes: vi.fn() }))
vi.mock('./viewpoint-repository', () => ({ viewpointsOf: vi.fn(), insertViewpoint: vi.fn(), findViewpoint: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { readBcf } from '@/lib/bcf/read'
import { selectionBox } from '@/lib/bim/model-bounds'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { exportAnnotationsBcf } from './bcf-export'
import type { AnnotationRecord } from './repository'
import { listDocumentAnnotations } from './repository'
import { frameBox } from './view-frame'
import { viewpointsOf } from './viewpoint-repository'

const session = { organizationId: 'org-1', userId: 'user-1', email: 'anna@office.example' } as AuthorizedSession
const NORTH_WALL = '1kTvXnbbzCWw8lcMd1dR4o'
const NORTH_WALL_BOX = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }

const mark = (id: string, number: number): AnnotationRecord =>
  ({
    id,
    number,
    title: null,
    body: 'Is the north wall meant to be closed?',
    kind: 'question',
    status: 'open',
    anchor: 'view',
    assigneeUserId: null,
    dueOn: null,
    createdBy: 'user-1',
    createdAt: new Date('2026-12-06T10:00:00Z'),
    updatedAt: new Date('2026-12-06T10:00:00Z'),
    sourceTopicGuid: null,
    replies: [],
  }) as unknown as AnnotationRecord

const viewRow = (id: string, annotationId: string, camera: AnnotationViewpointRow['camera']): AnnotationViewpointRow =>
  ({
    id,
    annotationId,
    versionId: null,
    origin: 'captured',
    sourceGuid: null,
    camera,
    clippingPlanes: [],
    selectionIds: [NORTH_WALL],
    defaultVisibility: true,
    exceptionIds: [],
    coloring: [],
    pin: null,
    snapshotKey: null,
    snapshotType: null,
    createdAt: new Date('2026-12-06T10:00:00Z'),
  }) as unknown as AnnotationViewpointRow

const FRAMED = '7d0c1f4e-2a3b-4c5d-8e6f-000000000001'
const OLDER = '7d0c1f4e-2a3b-4c5d-8e6f-000000000002'

beforeEach(() => {
  vi.mocked(getAccessibleDocument).mockResolvedValue({ id: 'doc-1', filename: 'house.ifc', projectId: null, storageKey: 'k', storageBucket: null } as Document)
  vi.mocked(findBimModelByDocument).mockResolvedValue({ id: 'model-1', summary: null, updatedAt: new Date('2026-12-06T09:00:00Z') } as never)
  vi.mocked(selectionBox).mockResolvedValue(NORTH_WALL_BOX)
  vi.mocked(listDocumentAnnotations).mockResolvedValue([mark(FRAMED, 1), mark(OLDER, 2)])
  vi.mocked(viewpointsOf).mockImplementation(async (_org, annotationId) =>
    annotationId === FRAMED
      ? [viewRow('7d0c1f4e-2a3b-4c5d-8e6f-0000000000a1', FRAMED, frameBox(NORTH_WALL_BOX))]
      : [viewRow('7d0c1f4e-2a3b-4c5d-8e6f-0000000000a2', OLDER, null)]
  )
})

describe('a BCF 3.0 export of marks set on elements without a camera', () => {
  it('carries each view with the camera that frames its elements', async () => {
    const file = await exportAnnotationsBcf(session, 'doc-1', { version: '3.0', scope: 'open' })
    const read = readBcf(file.bytes)

    expect(read.topics).toHaveLength(2)
    for (const topic of read.topics) {
      expect(topic.viewpoints).toHaveLength(1)
      const camera = topic.viewpoints[0]!.view.camera
      expect(camera?.type).toBe('perspective')
      const framed = frameBox(NORTH_WALL_BOX)
      expect(camera?.position.x).toBeCloseTo(framed.position.x, 6)
      expect(camera?.position.y).toBeCloseTo(framed.position.y, 6)
      expect(camera?.position.z).toBeCloseTo(framed.position.z, 6)
      expect(topic.viewpoints[0]!.view.components.selection).toEqual([NORTH_WALL])
    }
  })

  it('leaves out a view whose model has no shape to frame it on, rather than a 3.0 file without a camera', async () => {
    vi.mocked(selectionBox).mockResolvedValue(null)
    const read = readBcf((await exportAnnotationsBcf(session, 'doc-1', { version: '3.0', scope: 'open' })).bytes)

    expect(read.topics.find((topic) => topic.guid === FRAMED)?.viewpoints).toHaveLength(1)
    expect(read.topics.find((topic) => topic.guid === OLDER)?.viewpoints).toHaveLength(0)
  })
})
