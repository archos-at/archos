/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import { DOOR_OPERATIONS } from './catalog'
import { BACKEND_OPERATIONS } from './backend-operations'
import { searchOperations } from './discovery'
import type { AgentPrincipal } from './principal'
import unseen from './search-asks-unseen.json'

const principal: AgentPrincipal = {
  actor: 'external_agent',
  credential: 'person',
  session: {
    userId: 'user_unseen',
    email: 'unseen@example.test',
    name: 'Unseen',
    accessToken: '',
    organizationId: 'org_unseen',
    organizationMembershipId: 'om_unseen',
    role: 'admin',
    permissions: [],
    featureFlags: [...REGISTRY_FLAG_SLUGS],
  },
  clientId: 'unseen',
  scopes: [],
}

interface Answer {
  readonly operations: readonly { readonly name: string }[]
  readonly match?: { readonly name: string }
  readonly next: string
}

const answerTo = (query: string) => searchOperations({ principal }, { query }).structuredContent as unknown as Answer
const shareOf = <T>(all: readonly T[], holds: (one: T) => boolean) => all.filter(holds).length / all.length

const HOW_TO_KEEP_IT =
  'These questions stand for the ones nobody wrote a phrase for. Improve the search or the phrases of an operation in general; never copy a question from search-asks-unseen.json into search-phrases.json.'

describe('questions the search was not tuned on', () => {
  beforeAll(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
  afterAll(() => vi.unstubAllEnvs())

  it('asks for operations that exist', () => {
    const names = new Set([...DOOR_OPERATIONS, ...BACKEND_OPERATIONS].map((op) => op.name))
    expect(unseen.found.flatMap(({ wants }) => wants).filter((name) => !names.has(name))).toEqual([])
  })

  it.each([
    ['en', 0.85],
    ['de', 0.85],
  ])('finds the right operation in the first three (%s)', (lang, atLeast) => {
    const asked = unseen.found.filter((ask) => ask.lang === lang)
    const found = shareOf(asked, ({ q, wants }) => answerTo(q).operations.slice(0, 3).some(({ name }) => wants.includes(name)))
    expect(found, HOW_TO_KEEP_IT).toBeGreaterThanOrEqual(atLeast)
  })

  it('is right when it calls an operation a clear match', () => {
    const matched = unseen.found.map(({ q, wants }) => ({ wants, match: answerTo(q).match?.name })).filter(({ match }) => match !== undefined)
    expect(shareOf(matched, ({ wants, match }) => wants.includes(match as string)), HOW_TO_KEEP_IT).toBeGreaterThanOrEqual(0.93)
  })

  it('hardly ever says that what was asked for is not offered when it is', () => {
    expect(shareOf(unseen.found, ({ q }) => answerTo(q).next.startsWith('What fits best is')), HOW_TO_KEEP_IT).toBeLessThanOrEqual(0.03)
  })

  it('calls nothing a clear match for what the workspace cannot do', () => {
    expect(unseen.nothing.filter(({ q }) => answerTo(q).match !== undefined)).toEqual([])
  })

  it('never copies one of these questions into the phrases', async () => {
    const phrases = (await import('./search-phrases.json')).default as Record<string, Record<string, string[]>>
    const known = new Set(Object.values(phrases).flatMap((said) => Object.values(said).flat()).map((phrase) => phrase.toLowerCase()))
    expect([...unseen.found, ...unseen.persons].filter(({ q }) => known.has(q.toLowerCase()))).toEqual([])
  })
})
