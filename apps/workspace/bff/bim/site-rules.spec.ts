// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ContextUse } from '@/lib/base-knowledge/context/wire'
import { contextUse } from '@/lib/base-knowledge/context/wire.fixtures'
import { contextAt, INVENTED_STAIRS, released, requirementRuleset, STAIR_DESIGNATION, STAIR_EDITION } from './rule-basis.fixtures'
import { rulesAtSite } from './site-rules'

const STAIRS = 'oib4-stair-rise-run-ratio'
const use = (overrides: Partial<ContextUse> = {}, edition = STAIR_EDITION) => contextUse(STAIR_DESIGNATION, edition, overrides)
const stairsAt = (context: Parameters<typeof rulesAtSite>[0], rulesets = [requirementRuleset()]) => {
  const { rules, bases } = rulesAtSite(context, released(...rulesets))
  return { basis: bases[STAIRS], rule: rules.find((rule) => rule.id === STAIRS)! }
}

describe('the requirement that holds at a site', () => {
  it('is the record of the edition that binds there, with that edition as its source', () => {
    const { basis, rule } = stairsAt(contextAt('AT-9', 'core', [use()]))
    expect(basis).toEqual({ kind: 'verdict' })
    expect(rule).toMatchObject({ designation: STAIR_DESIGNATION, edition: STAIR_EDITION, clause: '7.1' })
  })

  it('is none where another edition binds, the edition does not bind, or the record is for another region', () => {
    const reason = expect.stringContaining('noch keine Anforderung an das Steigungsverhältnis von Treppen freigegeben')
    expect(stairsAt(contextAt('AT-9', 'core', [use({}, 'Edition 6')])).basis).toEqual({ kind: 'hint', reason })
    expect(stairsAt(contextAt('AT-9', 'core', [use({ role: 'guidance' })])).basis).toEqual({ kind: 'hint', reason })
    expect(stairsAt(contextAt('AT-6', 'core', [use()])).basis).toEqual({ kind: 'hint', reason })
  })

  it('says why when the site or its law is not known', () => {
    expect(stairsAt(null).basis).toMatchObject({ kind: 'hint', reason: expect.stringContaining('Standort des Projekts unbekannt') })
    expect(stairsAt(contextAt('AT-9', 'none')).basis).toMatchObject({ kind: 'hint', reason: expect.stringContaining('noch kein Recht erfasst') })
  })

  it('stays a hint when the edition may not apply to the building', () => {
    const open = use({ applicability: { verdict: 'check' } as ContextUse['applicability'] })
    expect(stairsAt(contextAt('AT-9', 'core', [open])).basis.kind).toBe('hint')
  })

  it('picks none of several, and names their sources', () => {
    const second = requirementRuleset(INVENTED_STAIRS, { id: 'ruleset:other', editionId: `edition:${STAIR_DESIGNATION}:Edition 8` })
    const { basis } = stairsAt(contextAt('AT-9', 'core', [use(), use({}, 'Edition 8')]), [requirementRuleset(), second])
    expect(basis).toMatchObject({ kind: 'hint', reason: expect.stringContaining('Stair guideline, Edition 7; Stair guideline, Edition 8') })
    const twice = stairsAt(contextAt('AT-9', 'core', [use()]), [requirementRuleset(), requirementRuleset(INVENTED_STAIRS, { id: 'ruleset:twin' })])
    expect(twice.basis.kind).toBe('hint')
  })

  it('says so when a released record could not be read, instead of calling it missing', () => {
    const { bases } = rulesAtSite(contextAt('AT-9', 'core', [use()]), { rulesets: [], complete: false })
    expect(bases[STAIRS]).toMatchObject({ kind: 'hint', reason: expect.stringContaining('nicht vollständig gelesen') })
  })
})
