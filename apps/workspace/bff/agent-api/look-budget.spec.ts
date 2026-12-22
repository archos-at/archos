/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { AGENT_KIND } from '@/lib/agent-kind'
import { CHAT_TURN_DEADLINE_SECONDS } from '../agent-asks/ask-wire'
import { LOOK_WINDOW_MS, lookBudgetKey, lookBudgetMetadata, looksKeptMsOf, lookPeriodOf, notShownOf, settleLook, spentOf, takeLook } from './look-budget'
import type { AgentPrincipal } from './principal'

const session = { userId: 'user_1', organizationId: 'org_1' } as AgentPrincipal['session']
const turn: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [], conversationId: 'c_1', answerMessageId: 'm_1' }
const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'client_1', scopes: [] }

describe('the look budget of a call', () => {
  it('is the turn’s on a turn credential, however long the turn takes', () => {
    expect(lookBudgetKey(turn, 0)).toBe('look-budget:org_1:turn:m_1')
    expect(lookBudgetKey(turn, 5 * LOOK_WINDOW_MS)).toBe(lookBudgetKey(turn, 0))
  })

  it('is the person’s client’s, per 5 minutes, on a person’s token', () => {
    const now = 7 * LOOK_WINDOW_MS + 1
    expect(lookBudgetKey(person, now)).toBe('look-budget:org_1:person:user_1:client_1:7')
    expect(lookBudgetKey(person, now + LOOK_WINDOW_MS)).not.toBe(lookBudgetKey(person, now))
    expect(lookBudgetKey({ ...person, clientId: 'client_2' }, now)).not.toBe(lookBudgetKey(person, now))
  })

  it('names the period a caller’s looks are counted over', () => {
    expect(lookPeriodOf(turn)).toBe('turn')
    expect(lookPeriodOf(person)).toBe('five_minutes')
  })

  it('keeps a turn’s looks as long as the turn may run, and a token’s for its 5 minutes', () => {
    expect(looksKeptMsOf(turn)).toBe(CHAT_TURN_DEADLINE_SECONDS * 1000)
    expect(looksKeptMsOf(turn)).toBeGreaterThan(LOOK_WINDOW_MS)
    expect(looksKeptMsOf(person)).toBe(LOOK_WINDOW_MS)
  })

  it('keys every budget by the organization', () => {
    const other = { ...session, organizationId: 'org_2' } as AgentPrincipal['session']
    expect(lookBudgetKey({ ...turn, session: other })).not.toBe(lookBudgetKey(turn))
  })

  it('reads only whole counts from the backend’s answer', () => {
    expect(spentOf({ look_budget: { looks: 2, pages: 1, sheets: 0, regions: 1 } })).toEqual({ looks: 2, pages: 1, sheets: 0, regions: 1 })
    expect(spentOf({ look_budget: { looks: -1, pages: 'x' } })).toEqual({ looks: 0, pages: 0, sheets: 0, regions: 0 })
    expect(spentOf({ result: 'x' })).toBeUndefined()
  })
})

describe('looks taken at the same time', () => {
  const during = (answerMessageId: string) => ({ ...turn, answerMessageId })
  const shown = (before: { looks: number; pages: number; sheets: number; regions: number }) => ({
    look_budget: { ...before, looks: before.looks + 1, pages: before.pages + 1 },
  })

  it('each count the others, so a burst cannot pass the limit', async () => {
    const burst = await Promise.all(Array.from({ length: 30 }, () => takeLook(during('m_burst'), 0)))
    expect(burst.map((look) => look.before.looks).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, index) => index))

    await Promise.all(burst.map((look) => (look.before.looks < 12 ? settleLook(look, shown(look.before)) : settleLook(look, undefined))))
    expect((await takeLook(during('m_burst'), 0)).before).toMatchObject({ looks: 12, pages: 12 })
  })

  it('a look that did not answer is given back', async () => {
    await settleLook(await takeLook(during('m_failed'), 0), undefined)
    expect((await takeLook(during('m_failed'), 0)).before).toMatchObject({ looks: 0, period: 'turn' })
  })
})

describe('the look budget a door span records', () => {
  it('names what a look used and what is left, under the span keys', () => {
    const body = { look_budget: { looks: 3, pages: 2, sheets: 1, regions: 1, period: 'five_minutes', looks_left: 9, pages_left: 2, sheets_left: 2 } }
    expect(lookBudgetMetadata(body)).toEqual({
      look_period: 'five_minutes',
      looks_used: 3,
      looks_left: 9,
      whole_pages_used: 2,
      whole_pages_left: 2,
      contact_sheets_used: 1,
      contact_sheets_left: 2,
      regions_viewed: 1,
    })
  })

  it('is absent from an answer that counted no look', () => {
    expect(lookBudgetMetadata({ result: 'x' })).toBeUndefined()
  })

  it('reads a sentence in place of a picture as a look that showed nothing', () => {
    expect(notShownOf({ result: 'There is no file at `/drafts/Deck.pptx`.' })).toBe('There is no file at `/drafts/Deck.pptx`.')
    expect(notShownOf({ result: [{ type: 'text', text: 'Page 1' }] })).toBeUndefined()
  })
})
