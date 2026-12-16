/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { SENSITIVE_MATCH_NOTE, searchOperations, searchableValues } from './discovery'
import { AGENT_KIND } from '@/lib/agent-kind'
import { operationScorer } from '@/lib/text/operation-search'
import { DOOR_OPERATIONS } from './catalog'
import { isRouteOfferedTo } from './exposure'
import { isMerged, routesOf, type VariantRoutes } from './operation'
import { canSee } from './policy'
import type { AgentPrincipal } from './principal'
import { variantKey } from './variants'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import asks from './search-asks.json'

const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}
const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }
const flagged: AgentPrincipal = { ...agent, session: { ...session, featureFlags: [...REGISTRY_FLAG_SLUGS] } }
const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [] }
const inProductFlagged: AgentPrincipal = { ...inProduct, session: flagged.session }

function topNames(query: string, limit = 3, principal: AgentPrincipal = agent): string[] {
  const result = searchOperations({ principal }, { query, limit })
  return ((result.structuredContent as { operations: { name: string }[] }).operations ?? []).map((op) => op.name)
}

type Language = 'en' | 'de'

interface Ask {
  readonly q: string
  readonly wants: string
  readonly value: string
  readonly lang: Language
}

type Asked = Readonly<Record<string, Readonly<Record<Language, readonly string[]>>>>

const LANGUAGES: readonly Language[] = ['en', 'de']

function asksOf(asked: Asked): Ask[] {
  return Object.entries(asked).flatMap(([value, said]) =>
    LANGUAGES.flatMap((lang) => said[lang].map((q) => ({ q, wants: value.split('#')[0] ?? value, value, lang }))),
  )
}

const FOUND_FOR_EVERY_VALUE: readonly Ask[] = asksOf(asks.found)
const SAID_TO_BE_THE_PERSONS: readonly Ask[] = asksOf(asks.persons)

const SEARCHERS = [
  { who: 'an outside agent', principal: flagged },
  { who: 'the agent in-product', principal: inProductFlagged },
] as const

function personsValues(): string[] {
  return DOOR_OPERATIONS.flatMap((op) => {
    const values: [string, VariantRoutes][] = isMerged(op)
      ? Object.entries(op.variants).map(([value, routes]) => [variantKey(op.name, value), routes as VariantRoutes])
      : [[op.name, op]]
    return values
      .filter(([, routes]) =>
        routesOf(routes).some((route) => route.sensitivity !== undefined && isRouteOfferedTo('person', route.name) && !canSee(flagged, route)),
      )
      .map(([value]) => value)
  })
}

function unasked(values: readonly string[], asked: Asked): string[] {
  return values.flatMap((value) => LANGUAGES.filter((lang) => !asked[value]?.[lang]?.length).map((lang) => `${value} (${lang})`))
}

const FOUND_IN_THE_FIRST_THREE: ReadonlyArray<readonly [string, string]> = [
  ['ask piloti', 'agent-ask'],
  ['ask Piloti a question about the project', 'agent-ask'],
  ['change person on project record', 'project-update'],
  ['project-rename', 'project-update'],
  ['project-base-get', 'project-get'],
  ['project-intake-start', 'project-intake-change'],
  ['classification-evaluate', 'project-check'],
  ['what did an answer change', 'conversation-get'],
  ['Entscheidung zu einer Antwort festhalten', 'conversation-message-change'],
  ['Download-Protokoll', 'organization-get'],
  ['ein Dokument anzeigen', 'document-get'],
]

const FOUND_BY_THE_IN_PRODUCT_AGENT: ReadonlyArray<readonly [string, string]> = [
  ['andere Projekte des Büros', 'project-list'],
]

describe('search-operations for every value an agent can reach', () => {
  const reach = new Map<AgentPrincipal, ReadonlySet<string>>()
  let persons: readonly string[] = []

  beforeAll(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    for (const { principal } of SEARCHERS) reach.set(principal, new Set(searchableValues(principal)))
    persons = personsValues()
  })
  afterAll(() => vi.unstubAllEnvs())

  it('asks for every value either searcher reaches in English and in German', () => {
    const reached = [...new Set(SEARCHERS.flatMap(({ principal }) => [...(reach.get(principal) ?? [])]))]
    expect(unasked(reached, asks.found)).toEqual([])
  })

  it('asks for every value only the person runs in English and in German, as the person’s', () => {
    expect(persons.length).toBeGreaterThan(0)
    expect(unasked(persons, asks.persons)).toEqual([])
  })

  it('asks for no value nobody reaches', () => {
    const reached = new Set(SEARCHERS.flatMap(({ principal }) => [...(reach.get(principal) ?? [])]))
    expect(Object.keys(asks.found).filter((value) => !reached.has(value))).toEqual([])
    expect(Object.keys(asks.persons).filter((value) => !persons.includes(value))).toEqual([])
  })

  it.each(FOUND_FOR_EVERY_VALUE)('finds $q ($lang) → $value in the first three for each searcher it reaches', (ask) => {
    for (const { who, principal } of SEARCHERS) {
      if (reach.get(principal)?.has(ask.value)) expect(topNames(ask.q, 3, principal), who).toContain(ask.wants)
    }
  })

  it.each(SAID_TO_BE_THE_PERSONS)('says $q ($lang) matches $value, which is the person’s to change, and lists none of it', (ask) => {
    const result = searchOperations({ principal: flagged }, { query: ask.q, limit: 3 })
    const content = result.structuredContent as { operations: { name: string }[]; next: string }
    expect(content.operations.map((op) => op.name)).not.toContain(ask.wants)
    expect(content.next.startsWith(SENSITIVE_MATCH_NOTE)).toBe(true)
  })
})

describe('search-operations for the requests agents typed', () => {
  it.each(FOUND_BY_THE_IN_PRODUCT_AGENT)('finds %s → %s in the first three for the in-product agent', (query, wanted) => {
    expect(topNames(query, 3, inProduct)).toContain(wanted)
  })

  it.each(FOUND_IN_THE_FIRST_THREE)('finds %s → %s in the first three', (query, wanted) => {
    expect(topNames(query)).toContain(wanted)
  })

  it('ranks the operation whose summary opens with the verb first among same-named ones', () => {
    expect(topNames('ask piloti')[0]).toBe('agent-ask')
  })

  it('never ranks by a fragment inside a word: "to" is not in "restore"', () => {
    const restore = { name: 'project-update', summary: 'Restore a deleted project', description: 'Brings the project back.' }
    expect(operationScorer('to', [restore])(restore)).toBe(0)
  })
})
