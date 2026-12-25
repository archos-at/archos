/**
 * @vitest-environment node
 *
 * The rule catalogue over one model reads the knowledge context of the model's
 * project, the one its page and the turn read: a verdict where the rule's
 * edition binds at the site, a hint elsewhere, and a changed basis is a new run.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import type { BimModelHeader } from './repository'
import { contextUse } from '@/lib/base-knowledge/context/wire.fixtures'
import type { StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import { contextAt, INVENTED_STAIRS, requirementRuleset, STAIR_DESIGNATION, STAIR_EDITION } from './rule-basis.fixtures'
import type { BimElement } from './types'
import { citationOfRule } from './rule-report'

const contextForPage = vi.fn<(organizationId: string, projectId: string) => Promise<KnowledgeContext>>()
const loadBimElementsForSchedule = vi.fn<() => Promise<{ elements: BimElement[]; truncated: boolean }>>()

vi.mock('@/lib/base-knowledge/context/service', () => ({ contextForPage }))
const READ = { unreadable: [], truncated: false }
const readRequirementsInForce = vi.fn<(organizationId: string, editionIds: readonly string[]) => Promise<{ rulesets: StoredRuleset[]; unreadable: string[]; truncated: boolean }>>()
vi.mock('@/lib/base-knowledge/store/rulesets', () => ({ readRequirementsInForce }))
vi.mock('./repository', () => ({
  loadBimRuleInputs: vi.fn(async () => null),
  saveBimRuleInputs: vi.fn(async () => undefined),
  loadBimElementsForSchedule,
}))

const { complianceRun, contextOfModel } = await import('./compliance-run')
const { clearComplianceCache } = await import('./compliance-cache')

const header = { id: 'model-1', projectId: 'project-1', updatedAt: new Date('2026-11-11T10:00:00Z'), summary: null } as unknown as BimModelHeader
const door = { globalId: 'D1', name: 'D1', ifcType: 'IfcDoor', storeyName: 'EG', properties: {}, quantities: { Qto_DoorBaseQuantities: { Width: 700 } } } as unknown as BimElement
const FACTS = { buildingClass: 3, mainUse: 'residential' }
const doorRule = (run: Awaited<ReturnType<typeof complianceRun>>) => run.compliance.find((rule) => rule.ruleId === 'oib4-door-clear-width')

const VIENNA = contextAt('AT-9', 'core', [contextUse('OIB-Richtlinie 4', 'Ausgabe Mai 2023')])
const STYRIA = contextAt('AT-6', 'core', [
  contextUse('OIB-Richtlinie 4', 'Ausgabe April 2019', { route: { workId: 'w', designation: 'StBTV', editionLabel: null, provision: null } }),
])

describe('the rule catalogue over one model', () => {
  beforeEach(() => {
    clearComplianceCache()
    contextForPage.mockReset()
    loadBimElementsForSchedule.mockReset()
    readRequirementsInForce.mockReset()
    readRequirementsInForce.mockResolvedValue({ ...READ, rulesets: [] })
    loadBimElementsForSchedule.mockResolvedValue({ elements: [door], truncated: false })
  })

  it("reads the context of the model's project, and none for a model in no project", async () => {
    contextForPage.mockResolvedValue(VIENNA)
    expect(await contextOfModel(header, 'org-1')).toBe(VIENNA)
    expect(contextForPage).toHaveBeenCalledWith('org-1', 'project-1')
    expect(await contextOfModel({ ...header, projectId: null }, 'org-1')).toBeNull()
    expect(contextForPage).toHaveBeenCalledTimes(1)
  })

  it('fails a door where the edition binds, and only hints where another edition does: a new basis is a new run', async () => {
    contextForPage.mockResolvedValue(VIENNA)
    expect(doorRule(await complianceRun(header, 'org-1', FACTS))).toMatchObject({ failed: 1 })

    contextForPage.mockResolvedValue(STYRIA)
    const styria = doorRule(await complianceRun(header, 'org-1', FACTS))
    expect(styria).toMatchObject({ failed: 0, undecidable: 1, missing: [] })
    expect(styria?.hint).toBe('Hinweis: Schwellwerte aus Ausgabe Mai 2023; am Standort gilt Ausgabe April 2019 über StBTV')
    expect(loadBimElementsForSchedule).toHaveBeenCalledTimes(2)
  })

  it('judges a stair by the released record, and anew once the record changes', async () => {
    const stairs = { globalId: 'S1', name: 'S1', ifcType: 'IfcStairFlight', storeyName: 'EG', quantities: {}, properties: { P: { RiserHeight: 0.16, TreadLength: 0.3 } } } as unknown as BimElement
    loadBimElementsForSchedule.mockResolvedValue({ elements: [stairs], truncated: false })
    const site = contextAt('AT-9', 'core', [contextUse(STAIR_DESIGNATION, STAIR_EDITION)])
    const stairRule = async () => (await complianceRun(header, 'org-1', FACTS, site)).compliance.find((rule) => rule.ruleId === 'oib4-stair-rise-run-ratio')

    expect(await stairRule()).toMatchObject({ passed: 0, undecidable: 1, hint: expect.stringContaining('noch keine Anforderung') })
    readRequirementsInForce.mockResolvedValue({ ...READ, rulesets: [requirementRuleset()] })
    const rule = await stairRule()
    expect(rule).toMatchObject({ passed: 1 })
    expect(citationOfRule(rule!)).toContain('Stair guideline, Edition 7')
    readRequirementsInForce.mockResolvedValue({ ...READ, rulesets: [requirementRuleset({ ...INVENTED_STAIRS, statements: [{ clause: '7.2', force: 'required', quote: 'The going is at least 31 cm.', limits: [{ of: { stair_going_cm: 1 }, min: 31 }] }] })] })
    expect(await stairRule()).toMatchObject({ failed: 1 })
    expect(readRequirementsInForce).toHaveBeenCalledWith('org-1', [`edition:${STAIR_DESIGNATION}:${STAIR_EDITION}`])
  })

  it("judges a base revision at the asking model's site, without reading its own", async () => {
    expect(doorRule(await complianceRun(header, 'org-1', FACTS, STYRIA))).toMatchObject({ failed: 0, undecidable: 1 })
    expect(contextForPage).not.toHaveBeenCalled()
  })
})
