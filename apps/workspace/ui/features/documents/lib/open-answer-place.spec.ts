/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnswerOnPlan } from '@/features/chat/lib/answer-on-plan'

const preview = vi.hoisted(() => ({ file: null as { id: string } | null, hidden: false }))
vi.mock('../stores/file-preview-store', () => ({ useFilePreviewStore: { getState: () => preview } }))

import { openAnswerPlace } from './open-answer-place'

describe('a letter in the answer text', () => {
  beforeEach(() => {
    preview.file = null
    preview.hidden = false
    useAnswerOnPlan.setState({ picked: null, pointed: null })
  })

  it('points at its place and opens the document beside the chat when it is not shown', async () => {
    const open = vi.fn(async () => true)
    await openAnswerPlace({ messageId: 'm1', documentId: 'doc-1', letter: 'B', projectId: 'proj-1' }, open)

    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ messageId: 'm1', letter: 'B', from: 'text' })
    expect(useAnswerOnPlan.getState().picked).toBe('m1')
    expect(open).toHaveBeenCalledWith({ documentId: 'doc-1', projectId: 'proj-1', source: 'project' })
  })

  it('only points when the document is already beside the chat', async () => {
    preview.file = { id: 'doc-1' }
    const open = vi.fn(async () => true)
    await openAnswerPlace({ messageId: 'm1', documentId: 'doc-1', letter: 'A' }, open)

    expect(useAnswerOnPlan.getState().pointed?.letter).toBe('A')
    expect(open).not.toHaveBeenCalled()
  })
})
