// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { contextUse } from '@/lib/base-knowledge/context/wire.fixtures'
import { contextAt, INVENTED_ROOMS, requirementRuleset, STAIR_DESIGNATION, STAIR_EDITION } from '@/lib/bim/rule-basis.fixtures'

const requireProjectAccess = vi.fn()
const readRequirementsInForce = vi.fn()
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('@/lib/base-knowledge/store/rulesets', () => ({ readRequirementsInForce }))
vi.mock('@/lib/base-knowledge/context/service', () => ({
  contextForPage: async () => contextAt('AT-9', 'core', [contextUse(STAIR_DESIGNATION, STAIR_EDITION)]),
}))

const { checkRequirement } = await import('./check')
const session = { organizationId: 'org-1', userId: 'user-1' } as AuthorizedSession
const read = (...rulesets: unknown[]) => readRequirementsInForce.mockResolvedValue({ rulesets, unreadable: [], truncated: false })
const living = { label: 'Living room', readFrom: 'Section A-A: 2,40', values: { room_clear_height_m: 2.4 } }

describe('values read from a plan or document', () => {
  beforeEach(() => {
    requireProjectAccess.mockReset().mockResolvedValue({})
    read(requirementRuleset(INVENTED_ROOMS))
  })

  it('get the verdict of the released record, with its words and the place they were read', async () => {
    const answer = await checkRequirement(session, 'project-1', { subject: 'habitable_room', items: [living, { ...living, case: 'Rooms of small houses' }] })
    expect(answer.items.map(({ status }) => status)).toEqual(['undecidable', 'pass'])
    expect(answer.items[0]).toMatchObject({ readFrom: 'Section A-A: 2,40', reading: expect.stringContaining('welcher Fall vorliegt, ist nicht angegeben') })
    expect(answer).toMatchObject({ noVerdict: null, requirement: { source: 'Stair guideline, Edition 7', clause: '5.2', statements: [{ force: 'sufficient', limits: 'lichte Raumhöhe ≥ 2,50 m' }, {}] } })
    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'project-1', 'project:view')
  })

  it('get none without a released record, and the reason', async () => {
    read()
    const answer = await checkRequirement(session, 'project-1', { subject: 'habitable_room', items: [living] })
    expect(answer).toMatchObject({ requirement: null, noVerdict: expect.stringContaining('noch keine Anforderung'), items: [{ status: 'undecidable', reading: 'lichte Raumhöhe = 2,40 m' }] })
  })

  it('are refused with a case or a measure the requirement does not have, naming those it has', async () => {
    const check = (item: object) => checkRequirement(session, 'project-1', { subject: 'habitable_room', items: [{ ...living, ...item }] })
    await expect(check({ case: 'Small houses' })).rejects.toThrow('"Rooms of small houses"')
    await expect(check({ values: { stair_riser_cm: 18 } })).rejects.toThrow('it takes room_clear_height_m')
  })
})
