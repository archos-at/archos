/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./viewpoint-service', () => ({ snapshotBytes: vi.fn(), storeSnapshot: vi.fn() }))
vi.mock('./viewpoint-repository', () => ({ findViewpoint: vi.fn(), insertViewpoint: vi.fn(async (_tx: unknown, values: unknown) => values) }))
vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn() }))
vi.mock('@/lib/bim/model-bounds', () => ({ selectionBox: vi.fn() }))
vi.mock('@/lib/bim/element-queries', () => ({
  BIM_ELEMENT_PAGE_LIMIT: 100,
  findBimElementsByGlobalIds: vi.fn(async (_model: string, _org: string, ids: string[]) =>
    ids.filter((id) => id.startsWith('IN')).map((globalId) => ({ globalId }))
  ),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { selectionBox } from '@/lib/bim/model-bounds'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { DbTransaction } from '@/lib/db/executor'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { insertViewpoint } from './viewpoint-repository'
import { frameBox, showsBox } from './view-frame'
import { insertMarkViews, placeMarkViews, type PlacedViewpoint } from './view-place'
import { EMPTY_COMPONENTS, viewpointInputSchema, type ParsedViewpoint } from './viewpoint-wire'

const session = { organizationId: 'org-1', userId: 'user-1' } as AuthorizedSession
const doc = { id: 'doc-1', organizationId: 'org-1', storageKey: 'org/org-1/model.ifc', storageBucket: null } as Document
const WALL_BOX = { min: { x: -4, y: 2.7, z: 0 }, max: { x: 4, y: 3, z: 3 } }
const WALL = 'IN0000000000000000WALL'
const SLAB = 'IN0000000000000000SLAB'
const GONE = 'XX0000000000000000GONE'

const framed = (...selection: string[]): ParsedViewpoint => ({ camera: null, clippingPlanes: [], components: { ...EMPTY_COMPONENTS, selection }, pin: null })
const captured: ParsedViewpoint = {
  ...framed(),
  camera: { type: 'perspective', position: { x: 0, y: -20, z: 5 }, direction: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, aspectRatio: 1.5, fieldOfView: 60 },
}

const model = (status: string) => vi.mocked(findBimModelByDocument).mockResolvedValue({ id: 'model-1', status } as never)
const reason = (promise: Promise<unknown>) => promise.then(() => 'ran', (error: { details?: { reason?: string } }) => error.details?.reason)

beforeEach(() => {
  vi.mocked(findBimModelByDocument).mockReset()
  vi.mocked(selectionBox).mockReset().mockResolvedValue(WALL_BOX)
  vi.mocked(insertViewpoint).mockClear()
})

describe('a view without a camera', () => {
  it('is a view of its selected elements, so it must select one', () => {
    expect(viewpointInputSchema.safeParse({ components: { ...EMPTY_COMPONENTS, selection: [WALL] } }).success).toBe(true)
    expect(viewpointInputSchema.safeParse({}).success).toBe(false)
  })
})

describe('where a new mark may sit', () => {
  it('lets a document that is no model take marks on its pages, and no mark on a view', async () => {
    vi.mocked(findBimModelByDocument).mockResolvedValue(null)
    await expect(placeMarkViews(session, doc, [undefined, undefined])).resolves.toEqual([undefined, undefined])
    expect(await reason(placeMarkViews(session, doc, [framed(WALL)]))).toBe('not-a-model')
  })

  it('refuses a mark on a page of a model, which no viewer can place', async () => {
    model('ready')
    expect(await reason(placeMarkViews(session, doc, [framed(WALL), undefined]))).toBe('model-needs-view')
  })

  it('takes a view the viewer captured with its camera as it is', async () => {
    model('processing')
    await expect(placeMarkViews(session, doc, [captured])).resolves.toEqual([captured])
    expect(vi.mocked(selectionBox)).not.toHaveBeenCalled()
  })

  it('gives a view of elements the ready model has the camera that frames their box', async () => {
    model('ready')
    const [placed] = await placeMarkViews(session, doc, [framed(WALL, SLAB)])

    expect(vi.mocked(selectionBox)).toHaveBeenCalledWith(
      { modelId: 'model-1', organizationId: 'org-1', storageKey: 'org/org-1/model.ifc', storageBucket: null },
      [WALL, SLAB]
    )
    expect(placed?.camera).toEqual(frameBox(WALL_BOX))
    expect(showsBox(placed!.camera, WALL_BOX)).toBe(true)
    expect(placed?.components.selection).toEqual([WALL, SLAB])
  })

  it('refuses a view of elements when the model has no shape to frame them on', async () => {
    model('ready')
    vi.mocked(selectionBox).mockResolvedValue(null)
    expect(await reason(placeMarkViews(session, doc, [framed(WALL)]))).toBe('nothing-to-frame')
  })

  it('refuses a view framed on an element the model does not have, naming it', async () => {
    model('ready')
    const refused = placeMarkViews(session, doc, [framed(WALL, GONE)])
    await expect(refused).rejects.toThrow(GONE)
    expect(await reason(placeMarkViews(session, doc, [framed(GONE)]))).toBe('unknown-elements')
  })

  it('waits for a model still being read before it frames anything on it', async () => {
    model('processing')
    expect(await reason(placeMarkViews(session, doc, [framed(WALL)]))).toBe('model-not-ready')
  })
})

describe('the views of new marks', () => {
  it('goes to the mark at its place in the batch, whatever order the insert answered in', async () => {
    const rows = [
      { id: 'second', number: 8 },
      { id: 'first', number: 7 },
    ] as DocumentAnnotationRow[]
    const owner = { organizationId: 'org-1', documentId: 'doc-1', versionId: null, createdBy: 'user-1', origin: 'captured' as const }
    const placed: PlacedViewpoint = { ...framed(WALL), camera: frameBox(WALL_BOX) }
    await insertMarkViews({} as DbTransaction, rows, [placed, undefined], owner)
    expect(vi.mocked(insertViewpoint)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(insertViewpoint).mock.calls[0]?.[1]).toMatchObject({ annotationId: 'first', camera: frameBox(WALL_BOX), selectionIds: [WALL] })
  })
})
