// @disk-inputs: tests/fixtures/ifc/sample-building-geometry.ifc
/**
 * @vitest-environment node
 *
 * The server frames a view that names elements without a camera (migration 0306), against a REAL
 * Postgres through the restricted runtime role:
 *
 *   TEST_DATABASE_URL=postgres://app_rw@host:port/app \
 *     npx vitest run bff/annotations/view-frame.integration.spec.ts
 *
 * What it proves: a model read before element boxes were stored gets them from its source the first
 * time a view on it is framed; a mark set on wall W-01 without a camera reads back with the camera
 * that frames W-01; and the backfill gives a view stored without a camera (as #2286 stored them)
 * its camera, once.
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) runs it with the other suites.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const SOURCE = readFileSync(join(process.cwd(), 'tests', 'fixtures', 'ifc', 'sample-building-geometry.ifc'))
const readModelSource = vi.fn(async () => SOURCE.buffer.slice(SOURCE.byteOffset, SOURCE.byteOffset + SOURCE.byteLength) as ArrayBuffer)
vi.mock('@/lib/bim/service', () => ({ readModelSource }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_view_frame_${randomUUID()}`
const USER = `user_view_frame_${randomUUID()}`
const NORTH_WALL_BOX = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }

describe('the view-frame suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('framing views on the server, against live Postgres', () => {
  let fixtures: typeof import('@/lib/bim/query.fixtures')
  let place: typeof import('./view-place')
  let frame: typeof import('./view-frame')
  let viewpoints: typeof import('./viewpoint-repository')
  let backfill: typeof import('./view-backfill')
  let repo: typeof import('./repository')
  let documentId = ''
  let NORTH_WALL = ''

  const session = () => ({ organizationId: ORG, userId: USER }) as import('@/lib/auth/types').AuthorizedSession
  const doc = () => ({ id: documentId, organizationId: ORG, storageKey: 'seed/sample-building-geometry.ifc', storageBucket: null, publishedVersionId: null }) as import('@/lib/db/schema/documents').Document
  const viewOf = (selection: string[]) => ({ camera: null, clippingPlanes: [], components: { selection, defaultVisibility: true, exceptions: [], coloring: [] }, pin: null })

  async function markOnView(views: (import('./view-place').PlacedViewpoint | import('./viewpoint-wire').ParsedViewpoint)[]) {
    const owner = { organizationId: ORG, documentId, versionId: null, createdBy: USER, origin: 'captured' as const }
    return repo.insertDocumentAnnotations(
      {
        organizationId: ORG,
        documentId,
        versionId: null,
        authorKind: 'person',
        createdBy: USER,
        marks: views.map(() => ({ page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null, kind: 'question' as const, body: 'Is the north wall meant to be closed?', basis: null, assigneeUserId: null, dueOn: null, anchor: 'view' as const })),
      },
      async (tx, created) => {
        const inOrder = [...created].sort((a, b) => a.number - b.number)
        for (const [index, view] of views.entries()) {
          await viewpoints.insertViewpoint(tx, (await import('./viewpoint-values')).viewpointValues(view, { ...owner, annotationId: inOrder[index]!.id }))
        }
      }
    )
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    fixtures = await import('@/lib/bim/query.fixtures')
    place = await import('./view-place')
    frame = await import('./view-frame')
    viewpoints = await import('./viewpoint-repository')
    backfill = await import('./view-backfill')
    repo = await import('./repository')
    const { extractIfcModel } = await import('@/lib/bim/extract')
    const { completeBimModel, startBimModel } = await import('@/lib/bim/extraction-repository')
    const { elements, ...summary } = await extractIfcModel(
      SOURCE.buffer.slice(SOURCE.byteOffset, SOURCE.byteOffset + SOURCE.byteLength) as ArrayBuffer,
      'sample-building-geometry.ifc'
    )
    NORTH_WALL = elements.find((element) => element.tag === 'W-01')!.globalId
    documentId = await fixtures.seedDocument(ORG, 'sample-building-geometry.ifc')
    const run = await startBimModel({ organizationId: ORG, projectId: null, documentId })
    await completeBimModel({ run, organizationId: ORG, summary, elements, indexStorageKey: null, indexStorageBucket: null })
  }, 60_000)

  afterAll(async () => {
    if (!url) return
    await fixtures.platform('remove the view-frame fixture', sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
  })

  it('gives a mark set on W-01 without a camera the camera that frames W-01, reading the boxes of a model read before them', async () => {
    const [placed] = await place.placeMarkViews(session(), doc(), [viewOf([NORTH_WALL])])
    const [mark] = await markOnView([placed!])

    const [stored] = await viewpoints.viewpointsOf(ORG, mark!.id)
    expect(stored?.camera).not.toBeNull()
    expect(stored?.camera).toEqual(frame.frameBox(NORTH_WALL_BOX))
    expect(frame.showsBox(stored!.camera!, NORTH_WALL_BOX)).toBe(true)
    expect(readModelSource).toHaveBeenCalledTimes(1)

    await place.placeMarkViews(session(), doc(), [viewOf([NORTH_WALL])])
    expect(readModelSource).toHaveBeenCalledTimes(1)
  }, 60_000)

  it('gives a view stored without a camera its camera, once', async () => {
    const [mark] = await markOnView([viewOf([NORTH_WALL])])
    const before = await viewpoints.viewpointsOf(ORG, mark!.id)
    expect(before[0]?.camera).toBeNull()

    const first = await backfill.frameCameraLessViews()
    expect(first.complete).toBe(true)
    const [after] = await viewpoints.viewpointsOf(ORG, mark!.id)
    expect(after?.camera).toEqual(frame.frameBox(NORTH_WALL_BOX))

    await backfill.frameCameraLessViews()
    const mine = await fixtures.platform<{ n: number }>(
      'count this organization’s views without a camera',
      sql`SELECT count(*)::int AS n FROM annotation_viewpoints WHERE organization_id = ${ORG} AND camera IS NULL`
    )
    expect(Array.from(mine)[0]?.n).toBe(0)
  }, 60_000)
})
