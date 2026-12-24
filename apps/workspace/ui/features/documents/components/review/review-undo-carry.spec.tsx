// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { act, render, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import type { AnnotationView } from '@/lib/annotations/types'
import type { useDocumentReview } from '../../hooks/use-document-review'
import { useChatStore } from '@/features/chat/store'
import { view, scriptedRoom, Harness } from './review.fixtures'

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))
beforeEach(() => vi.restoreAllMocks())

type Review = ReturnType<typeof useDocumentReview>

function serveUndo(lists: Record<string, AnnotationView[]>, answer: (annotationId: string) => AnnotationView) {
  const reads = { doc_1: 0 }
  const patched: Array<Record<string, unknown>> = []
  server.use(
    http.get('/api/documents/:id/annotations', ({ params }) => {
      if (params.id === 'doc_1') reads.doc_1 += 1
      return HttpResponse.json({ annotations: lists[String(params.id)] ?? [], canAnnotate: true })
    }),
    http.patch('/api/documents/:id/annotations/:annotationId', async ({ params, request }) => {
      patched.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ annotation: answer(String(params.annotationId)) })
    })
  )
  return { reads, patched }
}

async function mount(): Promise<{ current: () => Review }> {
  const room = scriptedRoom()
  let latest: Review | null = null
  render(<Harness transport={room.transport} onReady={(review) => (latest = review)} />)
  await waitFor(() => expect(latest?.load).toBe('ready'))
  return { current: () => latest as unknown as Review }
}

describe('a carry taken back', () => {
  it('sends the undo route, and reads the list again when the copy on this document is gone back to the one it came from', async () => {
    const copy = view({ id: 'copy', documentId: 'doc_1', number: 9, canUndoCarry: true, carryPlace: 'placed' })
    const lists: Record<string, AnnotationView[]> = { doc_1: [copy] }
    const { reads, patched } = serveUndo(lists, () => {
      lists.doc_1 = []
      return view({ id: 'source', documentId: 'doc_0', number: 4 })
    })
    const review = await mount()
    const before = reads.doc_1

    let outcome: Awaited<ReturnType<Review['undoCarries']>> | null = null
    await act(async () => {
      outcome = await review.current().undoCarries([copy])
    })

    expect(outcome).toEqual({ undone: 1, failed: 0 })
    expect(patched).toEqual([{ undoCarry: true }])
    expect(reads.doc_1).toBeGreaterThan(before)
    await waitFor(() => expect(review.current().annotations.map((one) => one.id)).toEqual([]))
  })

  it('takes a carry in place back without reading the list again', async () => {
    const carried = view({ id: 'mark', documentId: 'doc_1', number: 3, canUndoCarry: true, carryPlace: 'unchecked' })
    const { reads } = serveUndo({ doc_1: [carried] }, () => ({ ...carried, canUndoCarry: false, carryPlace: null }))
    const review = await mount()
    const before = reads.doc_1

    await act(async () => {
      await review.current().undoCarries([carried])
    })

    expect(reads.doc_1).toBe(before)
    expect(review.current().annotations.find((one) => one.id === 'mark')?.canUndoCarry).toBe(false)
  })

  it('takes many carries back in one go and reads the list once, however many went back to another document', async () => {
    const copies = Array.from({ length: 6 }, (_, at) =>
      view({ id: `copy-${at}`, documentId: 'doc_1', number: 10 + at, canUndoCarry: true, carryPlace: 'placed' })
    )
    const lists: Record<string, AnnotationView[]> = { doc_1: copies }
    const { reads, patched } = serveUndo(lists, (annotationId) => {
      lists.doc_1 = lists.doc_1.filter((one) => one.id !== annotationId)
      return view({ id: `source-of-${annotationId}`, documentId: 'doc_0', number: 4 })
    })
    const review = await mount()
    const before = reads.doc_1

    await act(async () => {
      await review.current().undoCarries(copies)
    })

    expect(patched).toHaveLength(6)
    expect(reads.doc_1 - before).toBe(1)
    await waitFor(() => expect(review.current().annotations).toEqual([]))
  })

  it('counts a refused undo as failed and keeps the rest', async () => {
    const kept = view({ id: 'kept', documentId: 'doc_1', number: 2, canUndoCarry: true, carryPlace: 'unchecked' })
    const refused = view({ id: 'refused', documentId: 'doc_1', number: 3, canUndoCarry: true, carryPlace: 'unchecked' })
    serveUndo({ doc_1: [kept, refused] }, () => ({ ...kept, canUndoCarry: false, carryPlace: null }))
    server.use(
      http.patch('/api/documents/:id/annotations/refused', () => HttpResponse.json({ error: 'gone' }, { status: 500 }))
    )
    const review = await mount()

    let outcome: Awaited<ReturnType<Review['undoCarries']>> | null = null
    await act(async () => {
      outcome = await review.current().undoCarries([kept, refused])
    })

    expect(outcome).toEqual({ undone: 1, failed: 1 })
    expect(review.current().annotations.find((one) => one.id === 'kept')?.canUndoCarry).toBe(false)
  })
})
