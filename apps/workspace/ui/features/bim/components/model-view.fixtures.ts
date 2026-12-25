import { vi } from 'vitest'
import type { BimModelHeaderView } from '../hooks/use-bim-model'

export const routerReplace = vi.fn()
export const sourceReload = vi.fn()
export const modelsReload = vi.fn()

export const state = {
  models: [] as BimModelHeaderView[],
  elements: [] as unknown[],
  elementsLoading: false,
  detail: null as unknown,
  sourceUrl: 'https://example.test/haus-a.ifc' as string | null,
  sourceError: null as string | null,
}

export function model(overrides: Partial<BimModelHeaderView> = {}): BimModelHeaderView {
  return {
    id: 'm-1',
    documentId: 'doc-1',
    projectId: 'p1',
    filename: 'Haus-A.ifc',
    displayName: null,
    status: 'ready',
    schemaVersion: 'IFC4',
    elementCount: 120,
    errorMessage: null,
    extractedAt: null,
    newerVersion: null,
    arrivedAt: '2026-01-01T00:00:00.000Z',
    summary: {
      schema: 'IFC4',
      header: {
        name: 'Haus-A.ifc',
        timeStamp: null,
        author: [],
        organization: [],
        preprocessorVersion: null,
        originatingSystem: null,
        description: [],
      },
      units: {
        length: { symbol: 'm', siScale: 1 },
        area: { symbol: 'm²', siScale: 1 },
        volume: { symbol: 'm³', siScale: 1 },
      },
      projectName: null,
      siteName: null,
      buildingNames: [],
      storeys: [
        { globalId: null, expressId: 1, name: 'Erdgeschoss', elevation: 0, elementCount: 80 },
        { globalId: null, expressId: 2, name: 'Obergeschoss', elevation: 3.2, elementCount: 40 },
      ],
      spatial: null,
      typeCounts: {},
      propertySetNames: [],
      quantitySetNames: [],
      materialNames: [],
      totals: { entities: 120, elements: 120, spaces: 0, storeys: 2 },
      quantityTotals: { netFloorAreaM2: null, grossFloorAreaM2: null, netVolumeM3: null },
      health: null,
      parseMs: 0,
      fileSizeBytes: 0,
      truncatedAt: null,
    },
    ...overrides,
  }
}

export function setWebGpu(available: boolean): void {
  if (available) Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true })
  else if ('gpu' in navigator) Reflect.deleteProperty(navigator as unknown as Record<string, unknown>, 'gpu')
}
