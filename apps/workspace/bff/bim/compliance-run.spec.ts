/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BimModelHeader } from './repository'
import { element } from './readings.fixtures'
import type { BimElement } from './types'

const loadBimElementsForSchedule = vi.fn<() => Promise<{ elements: BimElement[]; truncated: boolean }>>()
const saveBimRuleInputs = vi.fn(async () => undefined)

vi.mock('./repository', () => ({ loadBimRuleInputs: vi.fn(async () => null), saveBimRuleInputs, loadBimElementsForSchedule }))

const { complianceRun } = await import('./compliance-run')
const { clearComplianceCache } = await import('./compliance-cache')

const header = { id: 'model-1', projectId: null, updatedAt: new Date('2026-11-11T10:00:00Z'), summary: null } as unknown as BimModelHeader
const door = element({ ifcType: 'IfcDoor', name: 'D1', quantities: { Qto_DoorBaseQuantities: { ClearWidth: 700 } } })

describe('the readings of one model', () => {
  beforeEach(() => {
    clearComplianceCache()
    vi.clearAllMocks()
    loadBimElementsForSchedule.mockResolvedValue({ elements: [door], truncated: false })
  })

  it('are read once and kept, for a model in no project too', async () => {
    const run = await complianceRun(header, 'org-1')
    expect(run.compliance.find((subject) => subject.ruleId === 'oib4-door-clear-width')?.readings[0]?.reading).toBe('Lichte Durchgangsbreite 0,70 m')
    expect(run.complianceSummary).toMatchObject({ elementsRead: 1, elementsUnread: 0 })
    expect(await complianceRun(header, 'org-1')).toEqual(run)
    expect(loadBimElementsForSchedule).toHaveBeenCalledTimes(1)
    expect(saveBimRuleInputs).toHaveBeenCalledTimes(1)
  })

  it('say when the model was too large to read in full', async () => {
    loadBimElementsForSchedule.mockResolvedValue({ elements: [door], truncated: true })
    expect((await complianceRun(header, 'org-1')).truncated).toBe(true)
  })
})
