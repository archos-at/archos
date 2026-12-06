/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./viewpoint-service', () => ({ snapshotBytes: vi.fn(), storeSnapshot: vi.fn() }))
vi.mock('./viewpoint-repository', () => ({ findViewpoint: vi.fn(), insertViewpoint: vi.fn() }))
vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn() }))
vi.mock('@/lib/bim/element-queries', () => ({
  BIM_ELEMENT_PAGE_LIMIT: 2,
  findBimElementsByGlobalIds: vi.fn(async (_model: string, _org: string, ids: string[]) =>
    ids.filter((id) => id !== 'GONE').map((globalId) => ({ globalId }))
  ),
}))

import { findBimElementsByGlobalIds } from '@/lib/bim/element-queries'
import { onlyPresent, presentGlobalIds, viewGlobalIds } from './viewpoint-carry'
import { EMPTY_COMPONENTS, type ParsedViewpoint } from './viewpoint-wire'

const view: ParsedViewpoint = {
  camera: {
    type: 'orthographic',
    position: { x: 0, y: 0, z: 30 },
    direction: { x: 0, y: 0, z: -1 },
    up: { x: 0, y: 1, z: 0 },
    aspectRatio: 1.5,
    viewToWorldScale: 20,
  },
  clippingPlanes: [{ location: { x: 0, y: 0, z: 1.2 }, direction: { x: 0, y: 0, z: 1 } }],
  components: {
    ...EMPTY_COMPONENTS,
    selection: ['BEAM', 'GONE'],
    exceptions: ['GONE'],
    coloring: [
      { color: 'FF0000', globalIds: ['GONE'] },
      { color: '00FF00', globalIds: ['WALL', 'GONE'] },
    ],
  },
  pin: { point: { x: 1, y: 2, z: 3 }, globalId: 'GONE' },
}

describe('a view carried to a new Fassung of the model', () => {
  it('is about what it selects, colours and pins, each once', () => {
    expect(viewGlobalIds(view)).toEqual(['BEAM', 'GONE', 'WALL'])
  })

  it('asks the model in pages and answers which of them it still has', async () => {
    const present = await presentGlobalIds('model_1', 'org_1', ['BEAM', 'GONE', 'WALL'])
    expect([...present]).toEqual(['BEAM', 'WALL'])
    expect(vi.mocked(findBimElementsByGlobalIds).mock.calls.map(([, , ids]) => ids)).toEqual([['BEAM', 'GONE'], ['WALL']])
  })

  it('keeps the camera, the cut, the visibility and the pin’s point, and only the elements still there', () => {
    const carried = onlyPresent(view, new Set(['BEAM', 'WALL']))
    expect(carried.camera).toEqual(view.camera)
    expect(carried.clippingPlanes).toEqual(view.clippingPlanes)
    expect(carried.components).toEqual({
      selection: ['BEAM'],
      defaultVisibility: true,
      exceptions: ['GONE'],
      coloring: [{ color: '00FF00', globalIds: ['WALL'] }],
    })
    expect(carried.pin).toEqual({ point: { x: 1, y: 2, z: 3 } })
  })
})
