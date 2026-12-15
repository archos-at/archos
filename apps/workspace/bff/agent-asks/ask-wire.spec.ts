/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import * as agentHost from '@/lib/agent-host-contract.generated'
import { CHAT_TURN_DEADLINE_SECONDS, createAskSchema, DEFAULT_ASK_MAX_SECONDS } from './ask-wire'

describe('the longest an ask stays open', () => {
  it('is the chat turn deadline the socket enforces', () => {
    expect(CHAT_TURN_DEADLINE_SECONDS).toBe(agentHost.CHAT_TURN_DEADLINE_SECONDS)
  })

  it('outlasts that deadline by a grace for the outcome notice, and no more than a few minutes', () => {
    expect(DEFAULT_ASK_MAX_SECONDS).toBeGreaterThan(CHAT_TURN_DEADLINE_SECONDS)
    expect(DEFAULT_ASK_MAX_SECONDS - CHAT_TURN_DEADLINE_SECONDS).toBeLessThanOrEqual(300)
  })
})

describe('the focus of an ask', () => {
  const documentId = '66666666-6666-4666-8666-666666666666'
  const box = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.2], [0.1, 0.2]]
  const parse = (focus: unknown) => createAskSchema.safeParse({ question: 'Was ist hier?', focus })

  it('takes a document alone, or a document and an outline on one of its pages', () => {
    expect(parse({ documentId }).success).toBe(true)
    expect(parse({ documentId, region: { page: 2, points: box } }).data?.focus?.region?.points).toEqual(box)
  })

  it('takes an element of a model by its GlobalId', () => {
    expect(parse({ documentId, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } }).data?.focus?.element).toEqual({
      globalId: '2O2Fr$t4X7Zf8NOew3FLOH',
    })
  })

  it('takes a passage of a text file', () => {
    expect(parse({ documentId, passage: { text: ' § 3 Abs. 2 ' } }).data?.focus?.passage).toEqual({ text: '§ 3 Abs. 2' })
  })

  it.each([
    ['an outline on one line', { documentId, region: { page: 1, points: [[0.1, 0.1], [0.2, 0.2], [0.3, 0.3]] } }],
    ['two points', { documentId, region: { page: 1, points: [[0.1, 0.1], [0.3, 0.3]] } }],
    ['a point off the page', { documentId, region: { page: 1, points: [[0.1, 0.1], [1.2, 0.1], [0.3, 0.3]] } }],
    ['page 0', { documentId, region: { page: 0, points: box } }],
    ['an outline without its page', { documentId, region: { points: box } }],
    ['no document', { region: { page: 1, points: box } }],
    ['a field it does not know', { documentId, x: 0.1 }],
    ['an element that is no GlobalId', { documentId, element: { globalId: 'wall-1' } }],
    ['a place and an element at once', { documentId, region: { page: 1, points: box }, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } }],
    ['an element and a passage at once', { documentId, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' }, passage: { text: 'x' } }],
    ['an empty passage', { documentId, passage: { text: '  ' } }],
  ])('refuses %s', (_why, focus) => {
    expect(parse(focus).success).toBe(false)
  })
})
