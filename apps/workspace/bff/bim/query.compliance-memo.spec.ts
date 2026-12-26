/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearComplianceCache } from './compliance-cache'
import type { BimModelHeader } from './repository'
import { buildStoredRuleInputs } from './rule-inputs'
import type { BimElement, BimModelSummary } from './types'

const repository = vi.hoisted(() => ({
  findBimModelById: vi.fn(),
  loadBimRuleInputs: vi.fn(),
  loadBimElementsForSchedule: vi.fn(),
  saveBimRuleInputs: vi.fn(),
}))
vi.mock('./repository', () => repository)

const { bimQuerySchema, runBimQuery } = await import('./query')

const MODEL_ID = '11111111-1111-4111-8111-111111111111'
const ORG = 'org-memo'

const wall = (fireRating: string): BimElement => ({
  globalId: 'wall-1',
  expressId: 1,
  ifcType: 'IfcWall',
  name: 'Aussenwand Nord',
  description: null,
  predefinedType: null,
  objectType: null,
  tag: null,
  typeName: null,
  containerKind: 'storey',
  containerGlobalId: null,
  containerName: 'Erdgeschoss',
  storeyGlobalId: 's-eg',
  storeyName: 'Erdgeschoss',
  materials: [],
  classifications: [],
  properties: { Pset_WallCommon: { LoadBearing: true, FireRating: fireRating } },
  quantities: {},
})

const SUMMARY = {
  storeys: [{ globalId: 's-eg', expressId: 2, name: 'Erdgeschoss', elevation: 0, elementCount: 1 }],
  units: {},
  truncatedAt: null,
  health: null,
} as unknown as BimModelSummary

const header = (updatedAt: string): BimModelHeader => ({
  id: MODEL_ID,
  documentId: '22222222-2222-4222-8222-222222222222',
  projectId: '33333333-3333-4333-8333-333333333333',
  filename: 'haus.ifc',
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 1,
  errorMessage: null,
  summary: SUMMARY,
  searchKeysIndexed: true,
  arrivedAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date(updatedAt),
  extractedAt: null,
  newerVersion: null,
})

const extracted = (fireRating: string, updatedAt: string): void => {
  repository.findBimModelById.mockResolvedValue(header(updatedAt))
  repository.loadBimRuleInputs.mockResolvedValue(
    buildStoredRuleInputs([wall(fireRating)], false)
  )
}

const fireRating = async () => {
  const result = await runBimQuery(bimQuerySchema.parse({ op: 'compliance' }), {
    modelId: MODEL_ID,
    organizationId: ORG,
  })
  return result.compliance?.find((subject) => subject.ruleId === 'oib2-fire-resistance-load-bearing')?.readings[0]?.reading
}

describe('the compliance memo across a same-name re-upload', () => {
  beforeEach(() => {
    clearComplianceCache()
    vi.clearAllMocks()
  })

  it('reads the corrected file, not the one it replaced', async () => {
    extracted('REI 90', '2026-11-06T10:00:00.000Z')
    expect(await fireRating()).toContain('REI 90')

    extracted('REI 30', '2026-11-06T10:05:00.000Z')
    expect(await fireRating()).toContain('REI 30')
  })

  it('still answers from the memo while the model has not changed', async () => {
    extracted('REI 90', '2026-11-06T10:00:00.000Z')
    await fireRating()

    extracted('REI 90', '2026-11-06T10:00:00.000Z')
    expect(await fireRating()).toContain('REI 90')
    expect(repository.loadBimRuleInputs).toHaveBeenCalledTimes(1)
  })
})
