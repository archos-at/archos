import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import { useDocumentQuestionArrival } from './use-document-question-arrival'

const DOC = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }))
const arriveAt = (search: string) => window.history.replaceState(null, '', `/app/personal/chat${search}`)
const opened = vi.hoisted(() => vi.fn(async (_subject: unknown, _projectId: string | null) => true))
vi.mock('../lib/open-subject-file', () => ({ openSubjectFile: opened }))

afterEach(() => {
  window.history.replaceState(null, '', '/')
  opened.mockClear()
  useChatStore.setState({ composerSubject: null })
})

describe('the personal chat takes a question about a shelf document from its link', () => {
  it('names the document as the new chat’s subject on its shelf, shows it beside the chat, and tidies the address', () => {
    arriveAt(`?doc=${DOC}&file=Hausordnung.pdf&shelf=office_shelf`)

    renderHook(() => useDocumentQuestionArrival(false))

    expect(useChatStore.getState().composerSubject).toEqual({
      resourceType: 'document',
      resourceId: DOC,
      filename: 'Hausordnung.pdf',
      title: 'Hausordnung.pdf',
      shelf: 'office_shelf',
    })
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ resourceId: DOC, shelf: 'office_shelf' }), null)
    expect(window.location.pathname + window.location.search).toBe('/app/personal/chat')
  })

  it('waits until the new chat has started, so starting it does not drop the subject', () => {
    arriveAt(`?new=1&doc=${DOC}&shelf=personal`)

    renderHook(() => useDocumentQuestionArrival(true))

    expect(useChatStore.getState().composerSubject).toBeNull()
    expect(window.location.search).toContain(`doc=${DOC}`)
  })
})
