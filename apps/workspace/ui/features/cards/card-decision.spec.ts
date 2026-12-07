/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { AnswerCard } from '@/shared/cards/schemas'
import {
  cardKey,
  cardKeyOfDecisionKey,
  itemDecisionKey,
  reconcileCardInteractions,
  sanitizeCardInteractions,
} from './card-decision'

describe('cardKey', () => {
  it('separates two cards of the same type in one message', () => {
    expect(cardKey({ type: 'memory_proposal' }, 0)).not.toBe(cardKey({ type: 'memory_proposal' }, 1))
  })
})

describe('reconcileCardInteractions', () => {
  const decided = (key: string) => ({
    [key]: { decision: 'accepted' as const, decidedAt: '2026-07-28T09:00:00.000Z' },
  })

  const memory = (content: string) =>
    ({
      type: 'memory_proposal',
      title: 'Merken?',
      content,
      kind: 'preference',
      confidence: 'high',
    }) as unknown as AnswerCard

  const summary = () => ({ type: 'summary', title: 'Überblick' }) as unknown as AnswerCard

  it('keeps a decision when the card at that index is unchanged', () => {
    const cards = [summary(), memory('REI 90')]
    expect(reconcileCardInteractions(decided('memory_proposal-1'), cards, [...cards])).toEqual(
      decided('memory_proposal-1'),
    )
  })

  it('drops a decision when a card is inserted ahead of the answered one', () => {
    const before = [memory('REI 90')]
    const after = [summary(), memory('REI 90')]
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, after)).toBeUndefined()
  })

  it('drops a decision when the same card TYPE at that index carries a different proposal', () => {
    const before = [memory('REI 90')]
    const after = [memory('REI 60')]
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, after)).toBeUndefined()
  })

  it('drops a decision whose card disappeared entirely', () => {
    const before = [memory('REI 90')]
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, [summary()])).toBeUndefined()
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, [])).toBeUndefined()
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, undefined)).toBeUndefined()
    expect(reconcileCardInteractions(decided('memory_proposal-0'), undefined, before)).toBeUndefined()
  })

  it('keeps only the still-valid subset, at their ORIGINAL indices', () => {
    const interactions = {
      ...decided('memory_proposal-0'),
      'summary-1': { decision: 'rejected' as const, decidedAt: '2026-07-28T09:00:00.000Z' },
    }
    const before = [memory('REI 90'), summary()]
    const after = [memory('REI 90'), memory('etwas anderes')]
    expect(reconcileCardInteractions(interactions, before, after)).toEqual(decided('memory_proposal-0'))
  })

  it('drops a decision whose index is now a rejected-card hole', () => {
    const before = [memory('REI 90')]
    const after = [undefined]
    expect(reconcileCardInteractions(decided('memory_proposal-0'), before, after)).toBeUndefined()
  })

  it('keeps later decisions bound when an earlier slot is a hole', () => {
    const cards = [memory('REI 90'), undefined, memory('Fluchtniveau')]
    expect(reconcileCardInteractions(decided('memory_proposal-2'), cards, [...cards])).toEqual(
      decided('memory_proposal-2'),
    )
    expect(reconcileCardInteractions(decided('memory_proposal-1'), cards, [...cards])).toBeUndefined()
  })

  it('is a no-op when nothing was decided', () => {
    expect(reconcileCardInteractions(undefined, [memory('x')], [memory('x')])).toBeUndefined()
  })
})

describe('item decisions', () => {
  const decided = (key: string) => ({
    [key]: { decision: 'rejected' as const, decidedAt: '2026-10-13T09:00:00.000Z' },
  })
  const canvas = (body: string) =>
    ({
      type: 'canvas_activity',
      document: { id: '00000000-0000-4000-8000-0000000000d1', name: 'Grundriss EG.pdf' },
      items: [
        { action: 'proposed', annotation_id: 'ann-7', number: 7, page: 1, shape: 'point', x: 0.1, y: 0.1, kind: 'hint', body },
      ],
    }) as unknown as AnswerCard

  it('keys one item under its card and reads the card back out of the key', () => {
    const key = itemDecisionKey('canvas_activity-2', 'ann-7')
    expect(key).toBe('canvas_activity-2#ann-7')
    expect(cardKeyOfDecisionKey(key)).toBe('canvas_activity-2')
    expect(cardKeyOfDecisionKey('memory_proposal-0')).toBe('memory_proposal-0')
  })

  it('fits the route’s 64-character key with a uuid at the highest index', () => {
    expect(itemDecisionKey('canvas_activity-19', '00000000-0000-4000-8000-000000000000').length).toBeLessThanOrEqual(64)
  })

  it('keeps an item decision while its card is unchanged, and drops it with the card', () => {
    const before = [canvas('Treppe')]
    const key = itemDecisionKey('canvas_activity-0', 'ann-7')
    expect(reconcileCardInteractions(decided(key), before, [canvas('Treppe')])).toEqual(decided(key))
    expect(reconcileCardInteractions(decided(key), before, [canvas('Tür')])).toBeUndefined()
  })
})

describe('sanitizeCardInteractions', () => {
  it('keeps well-formed entries', () => {
    const raw = {
      'memory_proposal-0': { decision: 'savedOrg', decidedAt: '2026-07-28T09:00:00.000Z' },
    }
    expect(sanitizeCardInteractions(raw)).toEqual(raw)
  })

  it('drops entries whose decision is not in the union', () => {
    const clean = sanitizeCardInteractions({
      'memory_proposal-0': { decision: 'exfiltrated', decidedAt: '2026-07-28T09:00:00.000Z' },
      'memory_proposal-1': { decision: 'dismissed', decidedAt: '2026-07-28T09:00:00.000Z' },
    })
    expect(clean).toEqual({
      'memory_proposal-1': { decision: 'dismissed', decidedAt: '2026-07-28T09:00:00.000Z' },
    })
  })

  it('substitutes an unusable timestamp rather than dropping the decision', () => {
    for (const bad of [undefined, 42, 'yesterday', '2026-13-45', '2026-07-28T09:00:00+02:00']) {
      const clean = sanitizeCardInteractions({ 'x-0': { decision: 'accepted', decidedAt: bad } })
      expect(clean?.['x-0'].decision).toBe('accepted')
      expect(clean?.['x-0'].decidedAt).toBe(new Date(0).toISOString())
    }
  })

  it('keeps every UTC ISO form the PATCH route accepts as-is', () => {
    for (const good of [
      '2026-07-28T09:00:00.000Z',
      '2026-07-28T09:00:00Z',
      '2026-07-28T09:00:00.123456Z',
    ]) {
      const clean = sanitizeCardInteractions({ 'x-0': { decision: 'accepted', decidedAt: good } })
      expect(clean?.['x-0'].decidedAt).toBe(good)
    }
  })

  it('returns undefined for non-objects and for input with nothing usable', () => {
    expect(sanitizeCardInteractions(undefined)).toBeUndefined()
    expect(sanitizeCardInteractions(null)).toBeUndefined()
    expect(sanitizeCardInteractions('accepted')).toBeUndefined()
    expect(sanitizeCardInteractions([{ decision: 'accepted' }])).toBeUndefined()
    expect(sanitizeCardInteractions({})).toBeUndefined()
    expect(sanitizeCardInteractions({ 'x-0': { decision: 'nope' } })).toBeUndefined()
  })
})
