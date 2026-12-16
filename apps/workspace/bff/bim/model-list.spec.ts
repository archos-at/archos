/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { bimModelListQuerySchema, listedModels } from './model-list'
import type { BimModelHeader } from './model-queries'
import type { BimModelSummary } from './types'

const summary = {
  schema: 'IFC4',
  header: { description: 'x'.repeat(5_000) },
  units: {},
  projectName: 'Kellermanngasse',
  siteName: null,
  buildingNames: ['Haus A'],
  storeys: [{ globalId: 'g1', expressId: 1, name: 'EG', elevation: 0, elementCount: 120 }],
  spatial: { children: Array.from({ length: 200 }, (_, i) => ({ name: `Raum ${i}` })) },
  typeCounts: { IfcWall: 80 },
  propertySetNames: ['Pset_WallCommon'],
  quantitySetNames: [],
  materialNames: ['Beton'],
  totals: { entities: 900, elements: 120, spaces: 12, storeys: 1 },
  quantityTotals: { netFloorAreaM2: 210, grossFloorAreaM2: 240, netVolumeM3: null },
  health: null,
  parseMs: 40,
  fileSizeBytes: 1_000_000,
  truncatedAt: null,
} as unknown as BimModelSummary

const model: BimModelHeader = {
  id: 'm1',
  documentId: 'd1',
  projectId: 'p1',
  filename: 'Haus-A.ifc',
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 120,
  errorMessage: null,
  summary,
  searchKeysIndexed: true,
  updatedAt: new Date('2026-12-01T00:00:00Z'),
}

describe('the project’s model list', () => {
  it('names each model with its storeys and totals by default, without the spatial tree', () => {
    const [listed] = listedModels([model], undefined)
    expect(listed).toMatchObject({
      id: 'm1',
      shelf: 'project',
      summary: { totals: { elements: 120 }, storeys: [{ name: 'EG', elevation: 0, elementCount: 120 }], fileSizeBytes: 1_000_000 },
    })
    expect(listed?.summary).not.toHaveProperty('spatial')
    expect(JSON.stringify(listed).length).toBeLessThan(JSON.stringify(model).length / 4)
  })

  it('carries the whole summary when asked for it', () => {
    expect(listedModels([model], 'full')[0]?.summary).toBe(summary)
  })

  it('pages with limit and cursor', () => {
    expect(bimModelListQuerySchema.parse({ detail: 'full', limit: '10', cursor: '10' })).toEqual({ detail: 'full', limit: 10, cursor: '10' })
  })
})
