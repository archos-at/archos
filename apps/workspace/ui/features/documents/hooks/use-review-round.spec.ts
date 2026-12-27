import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReviewView } from '@/lib/drawing-reviews/wire'
import { useReviewRound } from './use-review-round'

const api = vi.hoisted(() => ({ readReview: vi.fn(), visitReview: vi.fn(), changeReview: vi.fn() }))
vi.mock('@/lib/drawing-reviews/client', async (original) => ({
  ...(await original<typeof import('@/lib/drawing-reviews/client')>()),
  ...api,
}))

const review = (documentId: string, closedAt: string | null = null) => ({ id: `review_${documentId}`, documentId, closedAt }) as unknown as ReviewView
const answer = (documentId: string) => ({ review: review(documentId), previousVisitAt: null })

function mount(peerEvent: { send: () => void } = { send: () => {} }) {
  const room = {
    peerId: 'me',
    onAnnotationsChanged: (listener: (event: never) => void) => {
      peerEvent.send = () => listener({ actor: { peerId: 'them' }, annotationIds: [] } as never)
      return () => {}
    },
  }
  const afterItems = async () => {}
  return renderHook(({ documentId }) => useReviewRound({ documentId, enabled: true, room, afterItems }), {
    initialProps: { documentId: 'doc_1' },
  })
}

beforeEach(() => {
  api.readReview.mockReset().mockImplementation(async (documentId: string) => answer(documentId))
  api.visitReview.mockReset().mockResolvedValue(undefined)
  api.changeReview.mockReset()
})

describe('the review round of the sheet shown', () => {
  it('is not overtaken by the visit of the sheet left behind', async () => {
    let visited = () => {}
    api.visitReview.mockImplementationOnce(() => new Promise<void>((resolve) => (visited = resolve)))
    let second: (value: unknown) => void = () => {}
    api.readReview.mockImplementation((documentId: string) =>
      documentId === 'doc_2' ? new Promise((resolve) => (second = resolve)) : Promise.resolve(answer(documentId))
    )
    const hook = mount()
    hook.rerender({ documentId: 'doc_2' })
    await waitFor(() => expect(api.readReview).toHaveBeenCalledWith('doc_2'))

    await act(async () => visited())
    await act(async () => second(answer('doc_2')))

    expect(hook.result.current.review?.id).toBe('review_doc_2')
  })

  it('stays closed when a read sent before the close answers after it', async () => {
    const event = { send: () => {} }
    const hook = mount(event)
    await waitFor(() => expect(hook.result.current.open).toBe(true))
    let late: (value: unknown) => void = () => {}
    api.readReview.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    event.send()
    await waitFor(() => expect(api.readReview).toHaveBeenCalledTimes(2))
    api.changeReview.mockResolvedValue(review('doc_1', '2026-12-25T10:00:00Z'))

    await act(() => hook.result.current.close())
    await act(async () => late(answer('doc_1')))

    expect(hook.result.current.open).toBe(false)
  })
})
