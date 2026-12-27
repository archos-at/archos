/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pointAnswerPlace, showAnswersOn, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import type { AnswerLetter } from '@/shared/cards/answer-places'

const pointLater = () => pointAnswerPlace('m2', 'B', 'text', 'doc-b')

const preview = vi.hoisted(() => ({ file: null as { id: string } | null, hidden: false, mode: 'peek' }))
const screenIs = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/use-is-mobile', () => ({ isMobileLayoutNow: () => screenIs.phone }))
vi.mock('./stores/file-preview-store', () => ({ useFilePreviewStore: { getState: () => preview } }))

import { openAnswerPlace, type AnswerPlaceOpeners } from './open-answer-place'
import type { DocumentPeekTarget, DocumentStatusRow } from './lib/open-filed-document'

const INDEX_B = 'version-b'
const INDEX_C = 'version-c'
const SHOWING_C = { versionId: INDEX_C, from: new Date('2026-12-01T00:00:00Z'), until: null }
const ON_C = new Date('2026-12-05T00:00:00Z')
const BEFORE_C = new Date('2026-11-20T00:00:00Z')

const letter = (documentId: string, name: string, revisionId: string | null = null): AnswerLetter => ({
  documentId,
  documentName: 'plan.pdf',
  letter: name,
  page: 2,
  box: [0.1, 0.2, 0.3, 0.1],
  point: null,
  revisionId,
})

const target = (messageId: string, place: AnswerLetter, over: { projectId?: string; answeredAt?: Date } = {}) => ({
  messageId,
  place,
  answeredAt: ON_C,
  ...over,
})

const openers = (over: Partial<AnswerPlaceOpeners> = {}): AnswerPlaceOpeners => ({
  onOtherRevision: vi.fn(),
  ...over,
})

const subscriptions = () => {
  const subscribe = useAnswerOnPlan.subscribe
  const listening = { count: 0 }
  vi.spyOn(useAnswerOnPlan, 'subscribe').mockImplementation((listener) => {
    listening.count += 1
    const stop = subscribe(listener)
    return () => {
      listening.count -= 1
      stop()
    }
  })
  return listening
}

const peekOn = (currentRevisionId: string | null) => {
  const viewOpened = vi.fn()
  const open = vi.fn(async ({ beforeOpen }: DocumentPeekTarget) => {
    if (beforeOpen?.({ currentRevisionId } as DocumentStatusRow) ?? true) viewOpened()
    return true
  })
  return { open, viewOpened }
}

describe('a letter in the answer text', () => {
  beforeEach(() => {
    preview.file = null
    preview.hidden = false
    useAnswerOnPlan.setState({ picked: null, pointed: null, shownOn: {} })
  })

  it('points at its place and opens the document beside the chat when it is not shown', async () => {
    const open = vi.fn(async () => true)
    expect(await openAnswerPlace(target('m1', letter('doc-1', 'B'), { projectId: 'proj-1' }), openers({ open }))).toBeNull()

    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm1', letter: 'B', from: 'text', documentId: 'doc-1' })
    expect(useAnswerOnPlan.getState().picked).toBe('m1')
    expect(open).toHaveBeenCalledWith({
      documentId: 'doc-1',
      projectId: 'proj-1',
      source: 'project',
      stillWanted: expect.any(Function),
      beforeOpen: expect.any(Function),
    })
  })

  it('takes the whole screen on a phone, again after the reader went back to the answer', async () => {
    screenIs.phone = true
    preview.file = { id: 'doc-1' }
    const open = vi.fn(async () => true)
    await openAnswerPlace(target('m1', letter('doc-1', 'B')), openers({ open }))
    screenIs.phone = false

    expect(open).toHaveBeenCalledWith(expect.objectContaining({ presentation: 'expanded' }))
  })

  it('opens a letter read on Index B in the dialog at its Fassung while the view shows Index C, never doing nothing', async () => {
    preview.file = { id: 'doc-1' }
    showAnswersOn('doc-1', SHOWING_C)
    useAnswerOnPlan.setState({ picked: 'm0', pointed: null })
    const open = vi.fn(async () => true)
    const onOtherRevision = vi.fn()
    const place = letter('doc-1', 'A', INDEX_B)

    expect(await openAnswerPlace(target('m1', place), openers({ open, onOtherRevision }))).toBeNull()

    expect(onOtherRevision).toHaveBeenCalledWith(place)
    expect(open).not.toHaveBeenCalled()
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm0', pointed: null })
  })

  it('only points when the view shows the Fassung the letter was read on', async () => {
    preview.file = { id: 'doc-1' }
    showAnswersOn('doc-1', SHOWING_C)
    const onOtherRevision = vi.fn()
    await openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_C)), openers({ onOtherRevision }))

    expect(onOtherRevision).not.toHaveBeenCalled()
    expect(useAnswerOnPlan.getState().pointed?.letter).toBe('A')
  })

  it('decides a letter that names no Fassung by when it was answered, as the plan draws it, and says it cannot tell which it read', async () => {
    preview.file = { id: 'doc-1' }
    showAnswersOn('doc-1', SHOWING_C)
    const onOtherRevision = vi.fn()
    const place = letter('doc-1', 'A')

    expect(await openAnswerPlace(target('m1', place, { answeredAt: ON_C }), openers({ onOtherRevision }))).toBeNull()
    expect(useAnswerOnPlan.getState().pointed?.letter).toBe('A')

    useAnswerOnPlan.setState({ picked: 'm0', pointed: null })
    expect(await openAnswerPlace(target('m2', place, { answeredAt: BEFORE_C }), openers({ onOtherRevision }))).toBe('revisionUnknown')
    expect(onOtherRevision).not.toHaveBeenCalled()
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm0', pointed: null })
  })

  it('opens a closed document’s letter on an earlier Fassung in the dialog, not the view on the current one', async () => {
    useAnswerOnPlan.setState({ picked: 'm0', pointed: null })
    const { open, viewOpened } = peekOn(INDEX_C)
    const onOtherRevision = vi.fn()
    const place = letter('doc-1', 'A', INDEX_B)

    expect(await openAnswerPlace(target('m1', place), openers({ open, onOtherRevision }))).toBeNull()

    expect(onOtherRevision).toHaveBeenCalledWith(place)
    expect(viewOpened).not.toHaveBeenCalled()
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm0', pointed: null })
  })

  it('opens the view when the closed document’s current Fassung is the letter’s, or it has none', async () => {
    const onOtherRevision = vi.fn()
    const onC = peekOn(INDEX_C)
    const unrevised = peekOn(null)
    await openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_C)), openers({ open: onC.open, onOtherRevision }))
    await openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_B)), openers({ open: unrevised.open, onOtherRevision }))

    expect(onC.viewOpened).toHaveBeenCalledTimes(1)
    expect(unrevised.viewOpened).toHaveBeenCalledTimes(1)
    expect(onOtherRevision).not.toHaveBeenCalled()
  })

  it('says the document did not open, for the chat to tell the person', async () => {
    const open = vi.fn(async () => false)
    expect(await openAnswerPlace(target('m1', letter('gone', 'A')), openers({ open }))).toBe('notOpened')
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ documentId: 'gone', projectId: undefined, source: 'session' }))
  })

  it('gives the plan back the answer it showed when the document does not open', async () => {
    useAnswerOnPlan.setState({ picked: 'm2', pointed: null })
    expect(await openAnswerPlace(target('m1', letter('gone', 'A')), openers({ open: async () => false }))).toBe('notOpened')
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm2', pointed: null })
  })

  it('leaves a later letter standing when an earlier one fails, and says nothing of it', async () => {
    let fail: (opened: boolean) => void = () => {}
    const slow = openAnswerPlace(target('m1', letter('gone', 'A')), openers({ open: () => new Promise((done) => (fail = done)) }))
    await openAnswerPlace(target('m2', letter('doc-2', 'B')), openers({ open: async () => true }))
    fail(false)
    expect(await slow).toBeNull()
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm2', pointed: { messageId: 'm2', letter: 'B' } })
  })

  it('lets a slower open give way to a later letter', async () => {
    const wanted: boolean[] = []
    const first = openAnswerPlace(
      target('m1', letter('doc-a', 'A')),
      openers({
        open: async (peek) => {
          await Promise.resolve()
          wanted.push(peek.stillWanted?.() ?? true)
          return true
        },
      })
    )
    pointLater()
    await first
    expect(wanted).toEqual([false])
  })

  it('lets a later letter shown in the dialog stop an earlier open still reading its document, though it gives back that letter', async () => {
    let read: () => void = () => {}
    const wanted: boolean[] = []
    const first = openAnswerPlace(
      target('m1', letter('doc-a', 'A')),
      openers({
        open: async (peek) => {
          await new Promise<void>((done) => (read = done))
          wanted.push(peek.stillWanted?.() ?? true)
          return true
        },
      })
    )
    preview.file = { id: 'doc-1' }
    showAnswersOn('doc-1', SHOWING_C)
    const onOtherRevision = vi.fn()

    expect(await openAnswerPlace(target('m2', letter('doc-1', 'B', INDEX_B)), openers({ onOtherRevision }))).toBeNull()
    expect(onOtherRevision).toHaveBeenCalled()
    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm1', letter: 'A' })

    read()
    expect(await first).toBeNull()
    expect(wanted).toEqual([false])
  })

  describe('while the view beside the chat has not told its Fassung yet', () => {
    beforeEach(() => {
      preview.file = { id: 'doc-1' }
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it('waits for it, and opens a letter read on Index B in the dialog once the view tells Index C', async () => {
      useAnswerOnPlan.setState({ picked: 'm0', pointed: null })
      const listening = subscriptions()
      const open = vi.fn(async () => true)
      const onOtherRevision = vi.fn()
      const place = letter('doc-1', 'A', INDEX_B)

      const pressed = openAnswerPlace(target('m1', place), openers({ open, onOtherRevision }))
      await vi.advanceTimersByTimeAsync(500)
      expect(onOtherRevision).not.toHaveBeenCalled()
      showAnswersOn('doc-1', SHOWING_C)

      expect(await pressed).toBeNull()
      expect(onOtherRevision).toHaveBeenCalledWith(place)
      expect(open).not.toHaveBeenCalled()
      expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm0', pointed: null })
      expect(listening.count).toBe(0)
    })

    it('draws a letter on the Fassung the view tells, and only points at it', async () => {
      const listening = subscriptions()
      const onOtherRevision = vi.fn()

      const pressed = openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_C)), openers({ onOtherRevision }))
      showAnswersOn('doc-1', SHOWING_C)

      expect(await pressed).toBeNull()
      expect(onOtherRevision).not.toHaveBeenCalled()
      expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm1', pointed: { messageId: 'm1', letter: 'A' } })
      expect(listening.count).toBe(0)
    })

    it('opens a letter read on another Fassung in the dialog when the view tells nothing within the wait, since it draws no answer until it does', async () => {
      const listening = subscriptions()
      const onOtherRevision = vi.fn()
      const place = letter('doc-1', 'A', INDEX_B)

      const pressed = openAnswerPlace(target('m1', place), openers({ onOtherRevision }))
      await vi.advanceTimersByTimeAsync(1999)
      expect(onOtherRevision).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)

      expect(await pressed).toBeNull()
      expect(onOtherRevision).toHaveBeenCalledWith(place)
      expect(listening.count).toBe(0)
    })

    it('keeps pointing at a letter that names no Fassung when the view tells nothing within the wait, for a late Fassung to draw', async () => {
      const listening = subscriptions()
      const onOtherRevision = vi.fn()

      const pressed = openAnswerPlace(target('m1', letter('doc-1', 'A')), openers({ onOtherRevision }))
      await vi.advanceTimersByTimeAsync(2000)

      expect(await pressed).toBeNull()
      expect(onOtherRevision).not.toHaveBeenCalled()
      expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm1', letter: 'A' })
      expect(listening.count).toBe(0)
    })

    it('gives the plan back its answer and opens no dialog when the view is closed during the wait', async () => {
      useAnswerOnPlan.setState({ picked: 'm0', pointed: null })
      const listening = subscriptions()
      const onOtherRevision = vi.fn()

      const pressed = openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_B)), openers({ onOtherRevision }))
      await vi.advanceTimersByTimeAsync(500)
      preview.hidden = true
      await vi.advanceTimersByTimeAsync(1500)

      expect(await pressed).toBeNull()
      expect(onOtherRevision).not.toHaveBeenCalled()
      expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm0', pointed: null })
      expect(listening.count).toBe(0)
    })

    it('stops waiting when a later letter is pressed, and leaves that letter standing', async () => {
      const listening = subscriptions()
      const onOtherRevision = vi.fn()

      const pressed = openAnswerPlace(target('m1', letter('doc-1', 'A', INDEX_B)), openers({ onOtherRevision }))
      pointLater()

      expect(await pressed).toBeNull()
      expect(onOtherRevision).not.toHaveBeenCalled()
      expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm2', letter: 'B' })
      expect(listening.count).toBe(0)
    })
  })
})
