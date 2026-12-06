/**
 * @vitest-environment node
 *
 * How a golden run steps a case with follow-ups, without a database: a turn is
 * asked only once the turn before it settled, a conversation under way goes
 * before a case not yet begun, each turn is charged what the ledger added since
 * the turn before, and the conversation's result keeps every turn with its own
 * verdict, ask, trace, seconds and cost. The database half is
 * `golden-run.integration.spec.ts`.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type { GoldenTurnResult } from '../wire/golden-case'
import { conversationResult, FIRST_WORD_UNRECORDED, isDue, isRunning, nextToAsk, NO_LEDGER_CALLS, turnCost, turnUsage } from './run'

const turn = (n: number, overrides: Partial<GoldenTurnResult> = {}): GoldenTurnResult => ({
  turn: n,
  askId: `ask-${n}`,
  passed: true,
  checks: [{ kind: 'value', id: `value ${n}`, passed: true, decides: true, detail: 'present' }],
  scores: { 'golden-turn-passed': true, 'golden-must-not-violations': 0, 'golden-expected-values': 1 },
  unconfirmed: 0,
  unverified: false,
  confidence: 'medium',
  seconds: 10.4,
  costUsd: 0.01,
  traceId: `trace-${n}`,
  ...overrides,
})

const at = (askId: string | null, turns: GoldenTurnResult[] = [], settledAt: Date | null = null, conversationId: string | null = askId ? 's_conversation' : null) => ({
  askId,
  conversationId,
  settledAt,
  turns,
})

describe('stepping a case with follow-ups', () => {
  it('asks the next turn only once the turn before it settled, and never after the case settled', () => {
    expect(isDue(at(null))).toBe(true)
    expect(isRunning(at(null))).toBe(false)

    const answering = at('ask-1')
    expect(isRunning(answering)).toBe(true)
    expect(isDue(answering)).toBe(false)

    const firstSettled = at('ask-1', [turn(1)])
    expect(isRunning(firstSettled)).toBe(false)
    expect(isDue(firstSettled)).toBe(true)

    const secondAsked = at('ask-2', [turn(1)])
    expect(isRunning(secondAsked)).toBe(true)
    expect(isDue(secondAsked)).toBe(false)

    expect(isDue(at('ask-2', [turn(1), turn(2)], new Date()))).toBe(false)
    expect(isDue(at(null, [], new Date()))).toBe(false)
  })

  it('takes a conversation under way before a case not yet begun, and no more than there is room for', () => {
    const fresh = { ...at(null), name: 'fresh' }
    const midway = { ...at('ask-1', [turn(1)]), name: 'midway' }
    const busy = { ...at('ask-2', [turn(1)]), name: 'busy' }
    const done = { ...at('ask-1', [turn(1)], new Date()), name: 'done' }
    expect(nextToAsk([fresh, busy, done, midway], 4).map((entry) => entry.name)).toEqual(['midway', 'fresh'])
    expect(nextToAsk([fresh, midway], 1).map((entry) => entry.name)).toEqual(['midway'])
    expect(nextToAsk([fresh, midway], 0)).toEqual([])
  })

  it('charges each turn what the conversation’s ledger added since the turn before', () => {
    expect(turnCost(0.042, [])).toBe(0.042)
    expect(turnCost(0.1, [turn(1, { costUsd: 0.042 }), turn(2, { costUsd: null })])).toBe(0.058)
    expect(turnCost(null, [turn(1)])).toBeNull()
    expect(turnCost(0.01, [turn(1, { costUsd: 0.02 })])).toBe(0)
  })
})

describe('the result of a conversation', () => {
  it('keeps every turn and passes when every turn’s deciding checks held', () => {
    const result = conversationResult([turn(1), turn(2, { seconds: 20.2, costUsd: 0.025 }), turn(3, { traceId: 'trace-last', confidence: 'high' })])
    expect(result.turns?.map((entry) => [entry.turn, entry.askId, entry.traceId])).toEqual([
      [1, 'ask-1', 'trace-1'],
      [2, 'ask-2', 'trace-2'],
      [3, 'ask-3', 'trace-last'],
    ])
    expect(result).toMatchObject({ seconds: 41, costUsd: 0.045, traceId: 'trace-last', confidence: 'high', unverified: false })
    expect(result.scores).toEqual({ 'golden-case-passed': true, 'golden-must-not-violations': 0, 'golden-expected-values': 1, 'golden-seconds': 41, 'golden-cost-usd': 0.045 })
    expect(result.checks.map((check) => check.turn)).toEqual([1, 2, 3])
  })

  it('fails the conversation on one turn’s deciding check, and leaves seconds and cost out where no turn has them', () => {
    const missed = turn(2, { passed: false, checks: [{ kind: 'value', id: 'value 2', passed: false, decides: true, detail: 'none is in the answer' }] })
    const result = conversationResult([turn(1, { seconds: null, costUsd: null }), { ...missed, seconds: null, costUsd: null }])
    expect(result.scores['golden-case-passed']).toBe(false)
    expect(result.checks.filter((check) => !check.passed).map((check) => `${check.turn}:${check.id}`)).toEqual(['2:value 2'])
    expect(result).toMatchObject({ seconds: null, costUsd: null })
    expect(result.scores).not.toHaveProperty('golden-seconds')
  })
})

describe('what a turn cost in rounds, input tokens and time to the first word', () => {
  it('reads the rounds and input tokens off the answer’s ledger rows and says the first word is not recorded', () => {
    expect(turnUsage({ agentRounds: 7, inputTokens: 91_204 })).toEqual({
      rounds: 7,
      inputTokens: 91_204,
      secondsToFirstWord: null,
      unmeasured: { secondsToFirstWord: FIRST_WORD_UNRECORDED },
    })
  })

  it('records null with the reason where the ledger holds no call for the answer', () => {
    expect(turnUsage(null)).toEqual({
      rounds: null,
      inputTokens: null,
      secondsToFirstWord: null,
      unmeasured: { rounds: NO_LEDGER_CALLS, inputTokens: NO_LEDGER_CALLS, secondsToFirstWord: FIRST_WORD_UNRECORDED },
    })
  })

  it('adds the turns of a conversation up, and keeps a reason only for a measure no turn has', () => {
    const result = conversationResult([
      turn(1, { ...turnUsage({ agentRounds: 4, inputTokens: 1_000 }) }),
      turn(2, { ...turnUsage(null) }),
      turn(3, { ...turnUsage({ agentRounds: 2, inputTokens: 500 }) }),
    ])
    expect(result).toMatchObject({ rounds: 6, inputTokens: 1_500, secondsToFirstWord: null })
    expect(result.unmeasured).toEqual({ secondsToFirstWord: FIRST_WORD_UNRECORDED })
    expect(result.turns?.map((entry) => entry.rounds)).toEqual([4, null, 2])
  })

  it('records every measure as null with its reason for a conversation no turn measured', () => {
    const result = conversationResult([turn(1, { ...turnUsage(null) }), turn(2, { ...turnUsage(null) })])
    expect(result).toMatchObject({ rounds: null, inputTokens: null, secondsToFirstWord: null })
    expect(result.unmeasured).toEqual({ rounds: NO_LEDGER_CALLS, inputTokens: NO_LEDGER_CALLS, secondsToFirstWord: FIRST_WORD_UNRECORDED })
  })

  it('leaves the usage out of a result an earlier run stored, and reports each measure as unrecorded', () => {
    const result = conversationResult([turn(1), turn(2)])
    expect(result).toMatchObject({ rounds: null, inputTokens: null, secondsToFirstWord: null })
    expect(Object.keys(result.unmeasured ?? {})).toEqual(['rounds', 'inputTokens', 'secondsToFirstWord'])
  })
})
