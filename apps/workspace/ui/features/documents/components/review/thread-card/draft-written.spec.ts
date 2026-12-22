// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ReviewDraft } from '../../../hooks/use-document-review'
import { draftInTheWay } from './draft-written'

describe('whether a draft stands in the way of a press meant elsewhere', () => {
  const answer = { body: 'Brüstung prüfen', answer: { messageId: 'msg_1' } } as unknown as ReviewDraft
  const own = { body: 'Brüstung prüfen' } as unknown as ReviewDraft

  it('lets an answer draft the agent wrote go until the person writes in it', () => {
    expect(draftInTheWay(answer, false, null)).toBe(false)
    expect(draftInTheWay(answer, true, null)).toBe(true)
  })

  it('keeps a draft of the person’s own once it has words', () => {
    expect(draftInTheWay(own, false, null)).toBe(true)
    expect(draftInTheWay({ ...own, body: '  ' } as ReviewDraft, false, null)).toBe(false)
    expect(draftInTheWay(null, true, null)).toBe(false)
  })
})
