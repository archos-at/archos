/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'

const pointLater = () => pointAnswerPlace('m2', 'B', 'text', 'doc-b')

const preview = vi.hoisted(() => ({ file: null as { id: string } | null, hidden: false }))
vi.mock('./stores/file-preview-store', () => ({ useFilePreviewStore: { getState: () => preview } }))

import { openAnswerPlace } from './open-answer-place'

describe('a letter in the answer text', () => {
  beforeEach(() => {
    preview.file = null
    preview.hidden = false
    useAnswerOnPlan.setState({ picked: null, pointed: null })
  })

  it('points at its place and opens the document beside the chat when it is not shown', async () => {
    const open = vi.fn(async () => true)
    expect(await openAnswerPlace({ messageId: 'm1', documentId: 'doc-1', letter: 'B', projectId: 'proj-1' }, open)).toBe(true)

    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm1', letter: 'B', from: 'text', documentId: 'doc-1' })
    expect(useAnswerOnPlan.getState().picked).toBe('m1')
    expect(open).toHaveBeenCalledWith({ documentId: 'doc-1', projectId: 'proj-1', source: 'project', stillWanted: expect.any(Function) })
  })

  it('only points when the document is already beside the chat', async () => {
    preview.file = { id: 'doc-1' }
    const open = vi.fn(async () => true)
    await openAnswerPlace({ messageId: 'm1', documentId: 'doc-1', letter: 'A' }, open)

    expect(useAnswerOnPlan.getState().pointed?.letter).toBe('A')
    expect(open).not.toHaveBeenCalled()
  })

  it('says when the document did not open, for the chat to tell the person', async () => {
    const open = vi.fn(async () => false)
    expect(await openAnswerPlace({ messageId: 'm1', documentId: 'gone', letter: 'A' }, open)).toBe(false)
    expect(open).toHaveBeenCalledWith({ documentId: 'gone', projectId: undefined, source: 'session', stillWanted: expect.any(Function) })
  })

  it('gives the plan back the answer it showed when the document does not open', async () => {
    useAnswerOnPlan.setState({ picked: 'm2', pointed: null })
    expect(await openAnswerPlace({ messageId: 'm1', documentId: 'gone', letter: 'A' }, async () => false)).toBe(false)
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm2', pointed: null })
  })

  it('leaves a later letter standing when an earlier one fails, and says nothing of it', async () => {
    let fail: (opened: boolean) => void = () => {}
    const slow = openAnswerPlace({ messageId: 'm1', documentId: 'gone', letter: 'A' }, () => new Promise((done) => (fail = done)))
    await openAnswerPlace({ messageId: 'm2', documentId: 'doc-2', letter: 'B' }, async () => true)
    fail(false)
    expect(await slow).toBe(true)
    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: 'm2', pointed: { messageId: 'm2', letter: 'B' } })
  })

  it('lets a slower open give way to a later letter', async () => {
    const wanted: boolean[] = []
    const first = openAnswerPlace({ messageId: 'm1', documentId: 'doc-a', letter: 'A' }, async (target) => {
      await Promise.resolve()
      wanted.push(target.stillWanted?.() ?? true)
      return true
    })
    pointLater()
    await first
    expect(wanted).toEqual([false])
  })
})
