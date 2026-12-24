// @disk-inputs: ../../configs/knowledge-packs/at-golden-cases.json, ../../configs/knowledge-packs/at-setup.json, ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json
/**
 * @vitest-environment node
 *
 * The knowledge context of a turn around its resolver (ADR-0173): present on
 * every turn, with no switch (ADR-0175); two offices whose inputs hash alike never share a cached
 * context; a read that fails gives `knowledge_unavailable`, never a context
 * built from nothing.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { EditionBindings } from './resolve'

vi.mock('@/lib/project-intake/setup-records', async () => ({
  readSetupRecords: async () => (await import('@/lib/project-intake/at-setup.fixtures')).AT_SETUP_RECORDS,
}))
const { findProjectProfileInOrg, loadGraph, loadEditionBindings, officeTimeZone, readOrganizationCountries, cache, getCached } =
  vi.hoisted(() => {
    const cache = new Map<string, unknown>()
    return {
      findProjectProfileInOrg: vi.fn(),
      loadGraph: vi.fn(),
      loadEditionBindings: vi.fn<(organizationId: string, countries: readonly string[]) => Promise<EditionBindings>>(async () => ({ editions: [], bindings: [], territoryNames: new Map() })),
      officeTimeZone: vi.fn(),
      readOrganizationCountries: vi.fn(),
      cache,
      getCached: vi.fn(async (key: string, _ttl: number, loader: () => Promise<unknown>) => {
        if (!cache.has(key)) cache.set(key, await loader())
        return cache.get(key)
      }),
    }
  })
const { unavailableAdd, releasedJurisdictions } = vi.hoisted(() => ({
  unavailableAdd: vi.fn(),
  releasedJurisdictions: vi.fn(async () => [{ territoryId: 'AT', name: 'Österreich', aliases: [] as string[] }]),
}))
vi.mock('./released-jurisdictions', () => ({ releasedJurisdictions }))
vi.mock('@opentelemetry/api', () => ({ metrics: { getMeter: () => ({ createCounter: () => ({ add: unavailableAdd }) }) } }))
vi.mock('@/lib/projects/repository', () => ({ findProjectProfileInOrg }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone }))
vi.mock('@/lib/cache', () => ({ getCached }))
vi.mock('@/lib/db/tenant-context', () => ({ withPlatformAccess: async () => [] }))
vi.mock('../chain/load', () => ({ loadGraph, loadEditionBindings }))
vi.mock('../platform/entitlements', () => ({ readOrganizationCountries }))
const { rememberTurnContext, lastAnswerPackSeqs } = vi.hoisted(() => ({ rememberTurnContext: vi.fn(), lastAnswerPackSeqs: vi.fn() }))
vi.mock('./turn-snapshot', () => ({ rememberTurnContext }))
vi.mock('./last-answer', async (original) => ({ ...(await original<typeof import('./last-answer')>()), lastAnswerPackSeqs }))

import { graphFromProposals } from '../chain/from-proposals'
import { editionBindingsOf } from './resolve'
import { proposedRecordSchema } from '../platform/wire'
import { contextCacheKey, contextDigest, contextForPage, knowledgeContextForJurisdiction, knowledgeContextForStatedSite, knowledgeContextForTurn, referenceDateOf, shapeOf } from './service'
import { knowledgeContextSchema } from './wire'

const AUSTRIA = {
  territories: new Map([['AT', { id: 'AT', kind: 'country', name: 'AT', parents: [], validFrom: null, validTo: null, coverageLevel: 'core' }]]),
  works: new Map(),
  editions: new Map(),
  relations: [],
}

describe('knowledgeContextForTurn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cache.clear()
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    readOrganizationCountries.mockResolvedValue({ homeCountry: 'AT', entitled: [{ countryId: 'AT', source: 'home', entitledAt: null }] })
    findProjectProfileInOrg.mockResolvedValue({ profile: { facts: { country: { value: 'at' }, federal_state: { value: 'vienna' } }, assumptions: {}, goals: {}, unknowns: [] } })
    loadGraph.mockResolvedValue({ graph: AUSTRIA, truncated: false })
  })

  it('gives two organizations with equal digests two cache keys, and reads each one’s own graph', async () => {
    await knowledgeContextForTurn('org_a', 'project_1')
    await knowledgeContextForTurn('org_b', 'project_1')
    const keys = getCached.mock.calls.map(([key]) => key)
    expect(keys).toHaveLength(2)
    const digests = keys.map((key) => key.split(':').at(-1))
    expect(digests[0]).toBe(digests[1])
    expect(new Set(keys).size).toBe(2)
    expect(keys[0]).toBe(contextCacheKey('org_a', 'project_1', digests[0] as string))
    expect(loadGraph.mock.calls.map(([organizationId]) => organizationId)).toEqual(['org_a', 'org_b'])
  })

  it('carries the time zone of the office’s place, so the agent’s today is the day on the office’s wall', async () => {
    officeTimeZone.mockResolvedValue('Europe/Lisbon')
    expect((await knowledgeContextForTurn('org_a', 'project_1')).timeZone).toBe('Europe/Lisbon')
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    expect((await knowledgeContextForTurn('org_a', 'project_1')).timeZone).toBe('Europe/Vienna')
  })

  it('names the context’s shape in its cache key, so a deploy that changes the shape reads no context the old code cached', () => {
    const grown = knowledgeContextSchema.extend({ periods: z.array(z.string()).optional() })
    expect(shapeOf(grown)).not.toBe(shapeOf(knowledgeContextSchema))
    expect(contextCacheKey('org_a', 'project_1', 'digest')).toBe(`knowledge-context-${shapeOf(knowledgeContextSchema)}:org_a:project_1:digest`)
  })

  it('keeps what a conversation’s turn was answered on, so its answer records that (E42)', async () => {
    lastAnswerPackSeqs.mockResolvedValue(null)
    const context = await knowledgeContextForTurn('org_a', 'project_1', undefined, 'conv_1')
    expect(rememberTurnContext).toHaveBeenCalledWith('org_a', 'conv_1', expect.objectContaining({ gate: context?.gate }))
    await knowledgeContextForTurn('org_a', 'project_1')
    expect(rememberTurnContext).toHaveBeenCalledTimes(1)
  })

  it('names, while no site is stated, only the entitled countries a place can be named in: none when nothing is released', async () => {
    findProjectProfileInOrg.mockResolvedValue({ profile: { facts: {}, assumptions: {}, goals: {}, unknowns: [] } })
    const released = await knowledgeContextForTurn('org_a', 'project_1')
    expect(released.gate.state).toBe('site_unknown')
    expect(released.retrieval.countries).toEqual(['AT'])

    releasedJurisdictions.mockResolvedValueOnce([])
    const nothing = await knowledgeContextForTurn('org_b', 'project_1')
    expect(nothing.gate.state).toBe('site_unknown')
    expect(nothing.retrieval.countries).toEqual([])
  })

  it('fails closed to knowledge_unavailable when a read throws', async () => {
    readOrganizationCountries.mockRejectedValue(new Error('database gone'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const context = await knowledgeContextForTurn('org_a', 'project_1')
    expect(context?.gate.state).toBe('knowledge_unavailable')
    expect(context?.retrieval.countries).toEqual([])
    expect(context?.uses).toEqual([])
    expect(unavailableAdd).toHaveBeenCalledWith(1)
  })

  it.each(['operation', 'run'] as const)('counts only a turn’s failed read toward the alert, not an %s’s', async (reader) => {
    readOrganizationCountries.mockRejectedValue(new Error('database gone'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const context = await knowledgeContextForTurn('org_a', 'project_1', undefined, null, reader)
    expect(context?.gate.state).toBe('knowledge_unavailable')
    expect(unavailableAdd).not.toHaveBeenCalled()
  })
})

describe('contextDigest', () => {
  const inputs = { homeCountry: 'AT', entitled: ['AT', 'DE'], released: ['AT'], sites: [], date: '2026-12-14', packSeqs: { AT: 4, EU: 1 }, procedures: [] }

  it('is the same for the same inputs in any order', () => {
    expect(contextDigest(inputs)).toBe(contextDigest({ ...inputs, entitled: ['DE', 'AT'], packSeqs: { EU: 1, AT: 4 } }))
  })

  it('changes with a release, so a publish is read on the next turn', () => {
    expect(contextDigest(inputs)).not.toBe(contextDigest({ ...inputs, packSeqs: { AT: 5, EU: 1 } }))
  })

  it('changes when a country’s first territory is released, so the next turn may name a place in it', () => {
    expect(contextDigest(inputs)).not.toBe(contextDigest({ ...inputs, released: ['AT', 'DE'] }))
  })

  it('changes with an office record or a platform check, which move no pack sequence', () => {
    const stamped = { ...inputs, recordsStamp: '2026-12-14T09:00:00.000Z/2026-12-01T00:00:00.000Z' }
    expect(contextDigest(stamped)).not.toBe(contextDigest({ ...stamped, recordsStamp: '2026-12-14T10:00:00.000Z/2026-12-01T00:00:00.000Z' }))
    expect(contextDigest(stamped)).not.toBe(contextDigest({ ...stamped, recordsStamp: '2026-12-14T09:00:00.000Z/2026-12-14T08:00:00.000Z' }))
  })

  it('changes with a day a caller asks about, so that day never shares the turn’s cached context', () => {
    expect(contextDigest({ ...inputs, asOf: '2026-10-01' })).not.toBe(contextDigest(inputs))
    expect(contextDigest({ ...inputs, asOf: '2026-10-01' })).not.toBe(contextDigest({ ...inputs, asOf: '2026-10-02' }))
  })

  it('changes with the project’s buildings, so a new use is read by each edition’s scope on the next turn (ADR-0178)', () => {
    const house = { buildingId: 'bldg1', inputs: { uses: ['residential'] } }
    const withGarage = { buildingId: 'bldg1', inputs: { uses: ['residential', 'garage'] } }
    expect(contextDigest({ ...inputs, buildings: { buildings: [house] } })).toBe(contextDigest({ ...inputs, buildings: { buildings: [{ ...house }] } }))
    expect(contextDigest({ ...inputs, buildings: { buildings: [house] } })).not.toBe(contextDigest({ ...inputs, buildings: { buildings: [withGarage] } }))
    expect(contextDigest(inputs)).not.toBe(contextDigest({ ...inputs, buildings: { buildings: [house] } }))
  })
})

const packs = join(process.cwd(), '..', '..', 'configs', 'knowledge-packs')
const records = (name: string) => (JSON.parse(readFileSync(join(packs, name), 'utf8')) as { records: Record<string, unknown>[] }).records
const AUSTRIA_PACKS = graphFromProposals(proposedRecordSchema.array().parse([...records('eu.json'), ...records('at.json')]))
const A8 = records('at-golden-cases.json').find((record) => record.key === 'at-a8-edition-on-filing-day-with-interval') as {
  context: { territoryId: string; referenceDate: string }
  expected: { edition: { editionKey: string; role: string }; citations: { alsoKnownAs: string[] }[] }
}
const FILING_NOTE = 'the filing day taken as the reference date (an assumption; transitional law not checked: say so)'

describe('referenceDateOf', () => {
  it('takes a filing day that has come, today included, and leaves one still to come undetermined', () => {
    expect(referenceDateOf('2023-06-01', '2026-11-11')).toEqual({ date: '2023-06-01', basis: 'filed_on' })
    expect(referenceDateOf('2026-11-11', '2026-11-11')).toEqual({ date: '2026-11-11', basis: 'filed_on' })
    expect(referenceDateOf('2026-11-12', '2026-11-11')).toEqual({ date: null, basis: 'undetermined' })
    expect(referenceDateOf(null, '2026-11-11')).toEqual({ date: null, basis: 'undetermined' })
  })
})

describe('a filed project’s context resolves on its filing day (country-as-data §3.6)', () => {
  const vienna = { country: { value: 'at' }, federal_state: { value: 'vienna' } }
  const profileWith = (facts: Record<string, { value: string }>) => ({ profile: { facts: { ...vienna, ...facts }, assumptions: {}, goals: {}, unknowns: [] } })
  const oibRl2 = (context: Awaited<ReturnType<typeof knowledgeContextForTurn>>) =>
    Object.fromEntries(context.uses.filter((use) => use.workId === 'work:oib-rl-2').map((use) => [use.editionId, use]))

  beforeEach(() => {
    vi.clearAllMocks()
    cache.clear()
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    readOrganizationCountries.mockResolvedValue({ homeCountry: 'AT', entitled: [{ countryId: 'AT', source: 'home', entitledAt: null }] })
    loadGraph.mockResolvedValue({ graph: AUSTRIA_PACKS, truncated: false })
  })

  it('binds OIB-RL 2 2019 through the WBTV in Wien on the filing day, not the 2023 edition, and says the day is assumed', async () => {
    findProjectProfileInOrg.mockResolvedValue(profileWith({ 'filed_on@p1': { value: '2023-06-01' } }))
    const context = await knowledgeContextForTurn('org_a', 'project_1')
    expect(context.date).toBe('2023-06-01')
    expect(context.procedures[0]?.referenceDates['AT-9']).toEqual({ date: '2023-06-01', basis: 'filed_on' })
    const editions = oibRl2(context)
    expect(editions['edition:oib-rl-2-2019']).toMatchObject({ role: 'binding', roleSince: '2020-02-01', route: { designation: 'WBTV' } })
    expect(editions['edition:oib-rl-2-2023']?.role).not.toBe('binding')
    expect(context.text).toContain(`on 2023-06-01, ${FILING_NOTE}`)
  })

  it('answers golden case A8 the same way through the stated site a golden run reads', async () => {
    const context = await knowledgeContextForStatedSite('org_a', { territoryId: A8.context.territoryId, filedOn: A8.context.referenceDate })
    expect(context.date).toBe(A8.context.referenceDate)
    const { edition, citations } = A8.expected
    const use = context.uses.find((candidate) => candidate.editionId === `edition:${edition.editionKey}`)
    expect(use).toMatchObject({ role: edition.role })
    expect(citations[0]?.alsoKnownAs).toContain(use?.route?.designation)
    expect(context.text).toContain(FILING_NOTE)
  })

  it.each([
    ['a filing day still to come', { 'filed_on@p1': { value: '2999-01-01' } }],
    ['no filing day', {}],
  ])('resolves on today with %s, and says nothing of a filing day', async (_case, facts) => {
    findProjectProfileInOrg.mockResolvedValue(profileWith(facts))
    const context = await knowledgeContextForTurn('org_a', 'project_1')
    expect(context.date).not.toBe('2023-06-01')
    expect(context.date >= '2026-11-11').toBe(true)
    expect(oibRl2(context)['edition:oib-rl-2-2023']?.role).toBe('binding')
    expect(context.text).not.toContain('filing day')
  })
})

describe('where each edition binds, on every turn that reads a country’s law', () => {
  const rl6 = (context: Awaited<ReturnType<typeof knowledgeContextForTurn>>) =>
    Object.fromEntries((context.editions ?? []).filter((edition) => edition.editionId.startsWith('edition:oib-rl-6-')).map((edition) => [edition.label, edition.bindings.map((binding) => binding.territory)]))

  beforeEach(() => {
    vi.clearAllMocks()
    cache.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-12T09:00:00Z'))
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    readOrganizationCountries.mockResolvedValue({ homeCountry: 'AT', entitled: [{ countryId: 'AT', source: 'home', entitledAt: null }] })
    loadGraph.mockResolvedValue({ graph: AUSTRIA_PACKS, truncated: false })
    loadEditionBindings.mockImplementation(async (_organizationId: string, countries: readonly string[]) => editionBindingsOf(AUSTRIA_PACKS, countries))
  })
  afterEach(() => vi.useRealTimers())

  it('names every edition of an OIB guideline with the Länder it binds in today, read for the site’s country', async () => {
    findProjectProfileInOrg.mockResolvedValue({ profile: { facts: { country: { value: 'at' }, federal_state: { value: 'vienna' } }, assumptions: {}, goals: {}, unknowns: [] } })
    const context = await knowledgeContextForTurn('org_a', 'project_1')
    expect(loadEditionBindings).toHaveBeenCalledWith('org_a', ['AT'])
    expect(rl6(context)).toMatchObject({
      'Ausgabe September 2025': ['Burgenland', 'Tirol', 'Wien'],
      'Ausgabe März 2015': ['Salzburg'],
    })
  })

  it('names them where no site is stated too, for the office’s entitled countries', async () => {
    const context = await knowledgeContextForStatedSite('org_a', { territoryId: null, filedOn: null })
    expect(context.gate.state).toBe('site_unknown')
    expect(loadEditionBindings).toHaveBeenCalledWith('org_a', ['AT'])
    expect(rl6(context)['Ausgabe September 2025']).toEqual(['Burgenland', 'Tirol', 'Wien'])
  })
})

describe('a project’s context on a day a question names (`asOf`)', () => {
  const eisenstadt = (facts: Record<string, { value: string }> = {}) => ({
    profile: { facts: { country: { value: 'at' }, federal_state: { value: 'burgenland' }, ...facts }, assumptions: {}, goals: {}, unknowns: [] },
  })
  const bindingRl6 = (context: Awaited<ReturnType<typeof contextForPage>>) =>
    context.uses.filter((use) => use.workId === 'work:oib-rl-6' && use.role === 'binding').map((use) => use.editionId)

  beforeEach(() => {
    vi.clearAllMocks()
    cache.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-12T09:00:00Z'))
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    readOrganizationCountries.mockResolvedValue({ homeCountry: 'AT', entitled: [{ countryId: 'AT', source: 'home', entitledAt: null }] })
    loadGraph.mockResolvedValue({ graph: AUSTRIA_PACKS, truncated: false })
    findProjectProfileInOrg.mockResolvedValue(eisenstadt())
  })
  afterEach(() => vi.useRealTimers())

  it('binds OIB-RL 6 April 2019 in Burgenland on 1 October 2026, labelled with that day, and September 2025 today', async () => {
    const then = await contextForPage('org_a', 'project_1', '2026-10-01')
    expect(then.date).toBe('2026-10-01')
    expect(bindingRl6(then)).toEqual(['edition:oib-rl-6-2019'])
    expect(then.text).toContain('on 2026-10-01')
    expect(then.text).not.toContain('filing day')

    const today = await contextForPage('org_a', 'project_1')
    expect(today.date).toBe('2026-11-12')
    expect(bindingRl6(today)).toEqual(['edition:oib-rl-6-2025'])
    expect(today.uses.find((use) => use.editionId === 'edition:oib-rl-6-2025')?.roleSince).toBe('2026-11-05')
  })

  it('reads the day asked before a filing day, and says nothing of the filing day', async () => {
    findProjectProfileInOrg.mockResolvedValue(eisenstadt({ 'filed_on@p1': { value: '2026-11-06' } }))
    const context = await contextForPage('org_a', 'project_1', '2026-10-01')
    expect(context.date).toBe('2026-10-01')
    expect(bindingRl6(context)).toEqual(['edition:oib-rl-6-2019'])
    expect(context.text).not.toContain('filing day')
  })
})

describe('knowledgeContextForJurisdiction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    cache.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-12T09:00:00Z'))
    officeTimeZone.mockResolvedValue('Europe/Vienna')
    readOrganizationCountries.mockResolvedValue({ homeCountry: 'AT', entitled: [{ countryId: 'AT', source: 'home', entitledAt: null }] })
    loadGraph.mockResolvedValue({ graph: AUSTRIA_PACKS, truncated: false })
    findProjectProfileInOrg.mockResolvedValue({ profile: { facts: { country: { value: 'at' }, federal_state: { value: 'vienna' } }, assumptions: {}, goals: {}, unknowns: [] } })
  })
  afterEach(() => vi.useRealTimers())

  it('resolves the binding editions at the explicit Land, not the project site', async () => {
    const context = await knowledgeContextForJurisdiction('org_a', 'project_1', 'AT-6')

    expect(context.gate.leaves[0]).toMatchObject({ territoryId: 'AT-6', basis: 'jurisdiction', certainty: 'verified' })
    expect(context.gate.leaves[0]?.places).toContain('Steiermark')
    expect(context.uses.filter((use) => use.workId === 'work:oib-rl-2' && use.role === 'binding').map((use) => use.editionId)).toEqual([
      'edition:oib-rl-2-2019',
    ])
    expect(context.procedures).toEqual([])
  })
})
