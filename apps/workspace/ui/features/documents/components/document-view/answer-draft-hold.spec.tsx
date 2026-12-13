import { StrictMode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentReview, ReviewTool } from '../../hooks/use-document-review'
import { noteAnswerSet, useHeldAnswerDraft, type HeldAnswerDraft } from '../../answer-draft'
import { useReportDraftWritten } from '../review/thread-card/draft-written'
import { useAnswerDraftHold, useBroughtAnswerMark } from './answer-draft-hold'

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const ANSWER = { conversationId: 'conv-1', messageId: 'msg-1', versionId: 'v3' }

const held = (over: Partial<HeldAnswerDraft> = {}): HeldAnswerDraft => ({
  documentId: 'doc-1',
  body: 'Die Tür bei (A) ist zu schmal.',
  place: null,
  answer: ANSWER,
  key: 1,
  ...over,
})

const onCurrent = { isCurrent: true, backToCurrent: vi.fn() }

function reviewWith(tool: ReviewTool, over: Partial<DocumentReview> = {}) {
  return {
    load: 'ready',
    writable: true,
    canAnnotate: true,
    revisions: onCurrent,
    annotations: [],
    meeting: { hiding: false },
    tool,
    draft: null,
    setDraft: vi.fn(),
    setTool: vi.fn(),
    ...over,
  } as unknown as DocumentReview
}

function mount(review: DocumentReview) {
  return renderHook(({ review: shown }: { review: DocumentReview }) => useAnswerDraftHold(shown, 'doc-1'), {
    initialProps: { review },
  })
}

const typing = () => renderHook(() => useReportDraftWritten('doc-1', true))
const aTick = () => new Promise<void>((resolve) => queueMicrotask(resolve))

beforeEach(() => {
  toast.mockClear()
  useHeldAnswerDraft.setState({ held: null, bringing: null, setOnPlan: {} })
})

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

  it('with the point tool already in hand, gives the held text to the draft the next click places', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const pointing = reviewWith('point')
    const hook = mount(pointing)

    act(() => hook.result.current.setDraft({ page: 1, shape: 'point', x: 0.4, y: 0.5, w: null, h: null }))

    expect(pointing.setDraft).toHaveBeenCalledWith(expect.objectContaining({ body: 'Die Tür bei (A) ist zu schmal.', answer: ANSWER }))
  })

  it('lets a draft with its own text, a change annotated from the list, stand instead, and lets the answer go', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const pointing = reviewWith('point')
    const hook = mount(pointing)
    const change = { page: 1, shape: 'region' as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2, body: 'Tür verschoben' }

    act(() => hook.result.current.setDraft(change))

    expect(pointing.setDraft).toHaveBeenCalledWith(change)
    expect(pointing.setTool).toHaveBeenCalledWith('select')
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('closes the untouched draft it finds when it arms, so nothing typed later is replaced by the answer', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const empty = { page: 1, shape: 'point' as const, x: 0.2, y: 0.2, w: null, h: null, body: '' }
    const withEmpty = reviewWith('select', { draft: empty } as unknown as Partial<DocumentReview>)
    mount(withEmpty)

    expect(withEmpty.setDraft).toHaveBeenCalledWith(null)
    expect(withEmpty.setTool).toHaveBeenCalledWith('point')
  })

  it('is let go when the person puts the point tool down', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const hook = mount(reviewWith('select'))
    hook.rerender({ review: reviewWith('point') })
    hook.rerender({ review: reviewWith('select') })
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('keeps the next answer while the view goes back to the current Fassung, after one was placed by a click', () => {
    useHeldAnswerDraft.setState({ held: held() })
    const hook = mount(reviewWith('select'))
    hook.rerender({ review: reviewWith('point') })
    act(() => hook.result.current.setDraft({ page: 1, shape: 'point', x: 0.4, y: 0.5, w: null, h: null }))
    expect(useHeldAnswerDraft.getState().held).toBeNull()

    const older = { isCurrent: false, backToCurrent: vi.fn() }
    hook.rerender({ review: reviewWith('select', { revisions: older } as unknown as Partial<DocumentReview>) })
    act(() => useHeldAnswerDraft.setState({ held: held({ key: 2, answer: { ...ANSWER, messageId: 'msg-2' } }) }))

    expect(older.backToCurrent).toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held?.key).toBe(2)
  })

  it('is let go on a plan the person may not annotate', () => {
    useHeldAnswerDraft.setState({ held: held({ place: { page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null } }) })
    const review = reviewWith('select', { writable: false, canAnnotate: false })
    mount(review)
    expect(review.setDraft).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).toBeNull()
  })

  it('on an older revision, goes back to the current one and opens the draft there instead of letting it go', () => {
    const place = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null }
    useHeldAnswerDraft.setState({ held: held({ place }) })
    const older = { isCurrent: false, backToCurrent: vi.fn() }
    const onOlder = reviewWith('select', { canAnnotate: false, revisions: older } as unknown as Partial<DocumentReview>)
    const hook = mount(onOlder)

    expect(older.backToCurrent).toHaveBeenCalled()
    expect(onOlder.setDraft).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).not.toBeNull()

    const back = reviewWith('select')
    hook.rerender({ review: back })
    expect(back.setDraft).toHaveBeenCalledWith({ ...place, body: 'Die Tür bei (A) ist zu schmal.', answer: ANSWER })
  })

  it('keeps a draft the person is writing, lets the answer go, and says so', () => {
    const writing = typing()
    useHeldAnswerDraft.setState({ held: held({ place: { page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null } }) })
    const own = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: '' }
    const review = reviewWith('select', { draft: own } as unknown as Partial<DocumentReview>)
    mount(review)
    writing.unmount()

    expect(review.setDraft).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(toast).toHaveBeenCalledWith('Another annotation is being written here. Place or discard it, then press “As annotation” again.')
  })

  it('replaces a draft nobody has written in yet', () => {
    const place = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null }
    useHeldAnswerDraft.setState({ held: held({ place }) })
    const untouched = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: '' }
    const review = reviewWith('select', { draft: untouched } as unknown as Partial<DocumentReview>)
    mount(review)

    expect(review.setDraft).toHaveBeenCalledWith({ ...place, body: 'Die Tür bei (A) ist zu schmal.', answer: ANSWER })
    expect(toast).not.toHaveBeenCalled()
  })

  it('keeps an answer draft whose text the person has changed when another answer is pressed, and says so', () => {
    const writing = typing()
    useHeldAnswerDraft.setState({ held: held({ place: { page: 1, shape: 'point', x: 0.5, y: 0.5, w: null, h: null }, answer: { ...ANSWER, messageId: 'msg-2' } }) })
    const edited = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: 'Die Tür ist zu schmal.', answer: ANSWER }
    const review = reviewWith('select', { draft: edited } as unknown as Partial<DocumentReview>)
    mount(review)
    writing.unmount()

    expect(review.setDraft).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Another annotation is being written here. Place or discard it, then press “As annotation” again.')
  })

  it('opens the same answer afresh over its own changed draft', () => {
    const writing = typing()
    const place = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null }
    useHeldAnswerDraft.setState({ held: held({ place }) })
    const edited = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: 'Die Tür ist zu schmal.', answer: ANSWER }
    const review = reviewWith('select', { draft: edited } as unknown as Partial<DocumentReview>)
    mount(review)
    writing.unmount()

    expect(review.setDraft).toHaveBeenCalledWith({ ...place, body: 'Die Tür bei (A) ist zu schmal.', answer: ANSWER })
  })

  it('is let go when the review of its plan could not be read', () => {
    useHeldAnswerDraft.setState({ held: held(), bringing: { documentId: 'doc-1', messageId: 'msg-1', set: { id: 'a9', number: 7 }, key: 2 } })
    const hook = mount(reviewWith('select', { load: 'loading' } as unknown as Partial<DocumentReview>))
    expect(useHeldAnswerDraft.getState().held).not.toBeNull()

    hook.rerender({ review: reviewWith('select', { load: 'error' } as unknown as Partial<DocumentReview>) })
    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(useHeldAnswerDraft.getState().bringing).toBeNull()
  })

  it('is let go when the plan closes before its review is ready', async () => {
    useHeldAnswerDraft.setState({ held: held(), bringing: { documentId: 'doc-1', messageId: 'msg-1', set: { id: 'a9', number: 7 }, key: 2 } })
    const hook = mount(reviewWith('select', { load: 'loading' } as unknown as Partial<DocumentReview>))
    hook.unmount()
    await aTick()

    expect(useHeldAnswerDraft.getState().held).toBeNull()
    expect(useHeldAnswerDraft.getState().bringing).toBeNull()
  })

  it('outlives the second mount strict mode makes, while its review loads', async () => {
    useHeldAnswerDraft.setState({ held: held() })
    renderHook(() => useAnswerDraftHold(reviewWith('select', { load: 'loading' } as unknown as Partial<DocumentReview>), 'doc-1'), {
      wrapper: StrictMode,
    })
    await aTick()

    expect(useHeldAnswerDraft.getState().held).not.toBeNull()
  })

  it('leaves a held answer for another document alone', () => {
    useHeldAnswerDraft.setState({ held: held({ documentId: 'doc-2' }) })
    const review = reviewWith('select')
    mount(review)
    expect(review.setTool).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().held).not.toBeNull()
  })
})

describe('an answer that already is an annotation, opened from the chat', () => {
  const bringOn = (review: DocumentReview, bring = vi.fn()) => {
    renderHook(() => useBroughtAnswerMark(review, bring, 'doc-1'))
    return bring
  }

  const SET = { documentId: 'doc-1', messageId: 'msg-1', set: { id: 'a9', number: 7 }, key: 1 }

  it('on an older revision, goes back to the current one before looking for it', () => {
    noteAnswerSet('msg-1', 'doc-1', { id: 'a9', number: 7 })
    useHeldAnswerDraft.setState({ bringing: SET })
    const older = { isCurrent: false, backToCurrent: vi.fn() }
    const bring = vi.fn()
    const hook = renderHook(({ review }: { review: DocumentReview }) => useBroughtAnswerMark(review, bring, 'doc-1'), {
      initialProps: { review: reviewWith('select', { revisions: older } as unknown as Partial<DocumentReview>) },
    })

    expect(older.backToCurrent).toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().setOnPlan).toEqual({ 'msg-1:doc-1': { id: 'a9', number: 7 } })

    hook.rerender({ review: reviewWith('select', { annotations: [{ id: 'a9' }] } as unknown as Partial<DocumentReview>) })
    expect(bring).toHaveBeenCalledWith('a9')
  })

  it('says a meeting with guests hides it, and keeps it', () => {
    noteAnswerSet('msg-1', 'doc-1', { id: 'a9', number: 7 })
    useHeldAnswerDraft.setState({ bringing: SET })
    const bring = bringOn(reviewWith('select', { meeting: { hiding: true } } as unknown as Partial<DocumentReview>))

    expect(bring).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().setOnPlan).toEqual({ 'msg-1:doc-1': { id: 'a9', number: 7 } })
    expect(toast).toHaveBeenCalledWith('Annotation 7 is office only and stays hidden while guests are in the meeting.')
  })

  it('keeps a draft the person is writing instead of selecting it, and says so', () => {
    const writing = typing()
    noteAnswerSet('msg-1', 'doc-1', { id: 'a9', number: 7 })
    useHeldAnswerDraft.setState({ bringing: SET })
    const own = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: '' }
    const bring = bringOn(reviewWith('select', { draft: own, annotations: [{ id: 'a9' }] } as unknown as Partial<DocumentReview>))
    writing.unmount()

    expect(bring).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().bringing).toBeNull()
    expect(useHeldAnswerDraft.getState().setOnPlan).toEqual({ 'msg-1:doc-1': { id: 'a9', number: 7 } })
    expect(toast).toHaveBeenCalledWith('Another annotation is being written here. Place or discard it, then press “Annotation 7” again.')
  })

  it('keeps an answer draft whose text the person has changed instead of selecting another, and says so', () => {
    const writing = typing()
    useHeldAnswerDraft.setState({ bringing: { ...SET, messageId: 'msg-4' } })
    const edited = { page: 2, shape: 'point', x: 0.1, y: 0.1, w: null, h: null, body: 'Die Tür ist zu schmal.', answer: ANSWER }
    const bring = bringOn(reviewWith('select', { draft: edited, annotations: [{ id: 'a9' }] } as unknown as Partial<DocumentReview>))
    writing.unmount()

    expect(bring).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Another annotation is being written here. Place or discard it, then press “Annotation 7” again.')
  })

  it('selects that annotation once the review is ready', () => {
    useHeldAnswerDraft.setState({ bringing: { documentId: 'doc-1', messageId: 'msg-1', set: { id: 'a9', number: 7 }, key: 1 } })
    const bring = bringOn(reviewWith('select', { annotations: [{ id: 'a9' }] } as unknown as Partial<DocumentReview>))

    expect(bring).toHaveBeenCalledWith('a9')
    expect(useHeldAnswerDraft.getState().bringing).toBeNull()
  })

  it('forgets an annotation that has since gone, so the answer can be set again, and says so', () => {
    noteAnswerSet('msg-1', 'doc-1', { id: 'a9', number: 7 })
    useHeldAnswerDraft.setState({ bringing: { documentId: 'doc-1', messageId: 'msg-1', set: { id: 'a9', number: 7 }, key: 1 } })
    const bring = bringOn(reviewWith('select'))

    expect(bring).not.toHaveBeenCalled()
    expect(useHeldAnswerDraft.getState().setOnPlan).toEqual({})
    expect(toast).toHaveBeenCalledWith('Annotation 7 is no longer on this document.')
  })
})
