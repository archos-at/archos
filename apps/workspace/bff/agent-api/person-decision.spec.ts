/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'

import type { AuthorizedSession } from '@/lib/auth/types'
import { runAsActingSession } from './acting-session'
import { PersonDecisionRequiredError, requireOwnCard, requirePersonDecision } from './person-decision'

const SESSION = { userId: 'user_a', organizationId: 'org_a' } as unknown as AuthorizedSession
const decide = () => requirePersonDecision('publishing a change request')

describe('requirePersonDecision', () => {
  it("is the app outside an acting session: the person's own request", () => {
    expect(decide()).toBe('app')
  })

  it('refuses an agent call that carries no yes', async () => {
    await expect(runAsActingSession(SESSION, async () => decide(), 'agent')).rejects.toBeInstanceOf(
      PersonDecisionRequiredError,
    )
  })

  it('refuses an unverified MCP Apps call: it may be the model speaking', async () => {
    await expect(
      runAsActingSession(SESSION, async () => decide(), 'agent', { decisionSource: 'app-unverified' }),
    ).rejects.toBeInstanceOf(PersonDecisionRequiredError)
  })

  it('takes the elicited yes and records it as such', async () => {
    await expect(runAsActingSession(SESSION, async () => decide(), 'agent', { decisionSource: 'elicitation' })).resolves.toBe(
      'elicitation',
    )
  })

  it('takes an accepted proposal as the yes given in the app', async () => {
    await expect(runAsActingSession(SESSION, async () => decide(), 'person', { proposalId: 'p_1' })).resolves.toBe('app')
  })
})

describe('requireOwnCard', () => {
  const shown = async () => requireOwnCard('A change')

  it('takes the press on the own card, whether it came as a request or as an accepted proposal', async () => {
    await expect(shown()).resolves.toBeUndefined()
    await expect(runAsActingSession(SESSION, shown, 'person', { proposalId: 'p_1' })).resolves.toBeUndefined()
  })

  it.each(['elicitation', 'app', 'app-unverified'] as const)('refuses a yes given in another client (%s), which showed only a title', async (decisionSource) => {
    const elsewhere = runAsActingSession(SESSION, shown, 'person', { proposalId: 'p_1', decisionSource })
    await expect(elsewhere).rejects.toMatchObject({ status: 403, code: 'OWN_CARD_REQUIRED' })
  })
})
