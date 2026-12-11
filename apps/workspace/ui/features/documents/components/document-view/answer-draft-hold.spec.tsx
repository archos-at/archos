import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentReview, ReviewTool } from '../../hooks/use-document-review'
import { useHeldAnswerDraft, type HeldAnswerDraft } from '../../answer-draft'
import { useAnswerDraftHold } from './answer-draft-hold'

const ANSWER = { conversationId: 'conv-1', messageId: 'msg-1', versionId: 'v3' }

const held = (over: Partial<HeldAnswerDraft> = {}): HeldAnswerDraft => ({
  documentId: 'doc-1',
  body: 'Die Tür bei (A) ist zu schmal.',
  place: null,
  answer: ANSWER,
  key: 1,
  ...over,
})

function reviewWith(tool: ReviewTool, over: Partial<DocumentReview> = {}) {
  return { load: 'ready', canAnnotate: true, tool, draft: null, setDraft: vi.fn(), setTool: vi.fn(), ...over } as unknown as DocumentReview
}

function mount(review: DocumentReview) {
  return renderHook(({ review: shown }: { review: DocumentReview }) => useAnswerDraftHold(shown, 'doc-1'), {
    initialProps: { review },
  })
}

beforeEach(() => useHeldAnswerDraft.setState({ held: null, setOnPlan: {} }))

describe('an answer held for the plan', () => {
  it('opens as a draft at the answer’s place, its text in it', () => {
    const place = { page: 2, shape: 'region' as const, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }
    useHeldAnswerDraft.setState({ held: held({ place }) })
    const review = reviewWith('select')
    mount(review)

    expect(review.setDraft).toHaveBeenCalledWith({ ...place, body: 'Die Tür bei (A) ist zu schmal.', answer: ANSWER })
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('without a place, arms the point tool, and the click there opens the draft with its text', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const armed = reviewWith('select')
    const hook = mount(armed)
    expect(armed.setTool).toHaveBeenCalledWith('point')

    const pointing = reviewWith('point')
    hook.rerender({ review: pointing })
    act(() => hook.result.current.setDraft({ page: 1, shape: 'point', x: 0.4, y: 0.5, w: null, h: null }))

    expect(pointing.setDraft).toHaveBeenCalledWith({
      page: 1,
      shape: 'point',
      x: 0.4,
      y: 0.5,
      w: null,
      h: null,
      body: 'Die Tür bei (A) ist zu schmal.',
      answer: ANSWER,
    })
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('is let go when the person puts the point tool down', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const hook = mount(reviewWith('select'))
    hook.rerender({ review: reviewWith('point') })
    hook.rerender({ review: reviewWith('select') })
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('is let go on a plan the person may not annotate', () => {
    useHeldAnswerDraft.setState({ held: held({ place: { page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null } }) })
    const review = reviewWith('select', { canAnnotate: false })
    mount(review)
    expect(review.setDraft).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('leaves a held answer for another document alone', () => {
    useHeldAnswerDraft.setState({ held: held({ documentId: 'doc-2' }) })
    const review = reviewWith('select')
    mount(review)
    expect(review.setTool).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).not.toBeNull()
  })
})
