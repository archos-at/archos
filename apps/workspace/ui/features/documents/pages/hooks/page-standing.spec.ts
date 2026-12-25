import { act, renderHook, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoomEvent } from '@/lib/annotations/room-types'
import type { PageView } from '@/lib/pages/page-wire'
import { PageRequestError, pageClient } from '../lib/page-client'
import { pageOpened } from '../lib/open-pages'
import { SAVE_AFTER_MS } from '../lib/page-saver'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { pageContent, readPageSource } from '../lib/page-source'
import { usePageWriting } from './use-page-writing'

const { room } = vi.hoisted(() => ({ room: { tell: (_event: unknown): void => undefined } }))
vi.mock('@/features/realtime/use-channel', () => ({
  useChannel: (_name: string, { onEvent }: { onEvent: (event: unknown) => void }) => {
    room.tell = onEvent
    return { status: 'live' }
  },
}))

const page = { id: 'page-1', markdown: 'Der Rohbau.\n', contentHash: 'hash-1', standing: 'settled', held: [], mayEdit: true, agentEdit: null } as unknown as PageView
const inReview = { ...page, standing: 'in_review', mayEdit: false } as PageView
const standingChanged = { kind: 'standing.changed' } satisfies RoomEvent

function open() {
  const editor = new Editor({ element: document.createElement('div'), extensions: PAGE_SCHEMA, content: pageContent(readPageSource(page.markdown)) })
  const { result, unmount } = renderHook(() => usePageWriting(page))
  editor.on('update', () => result.current.changed())
  act(() => result.current.started(editor))
  return { editor, writing: result, close: unmount }
}

afterEach(() => vi.restoreAllMocks())

describe('a page that is handed in while it is open', () => {
  it('is only read from then on, and written on again once it comes back', async () => {
    const read = vi.spyOn(pageClient, 'read').mockResolvedValue(inReview)
    const { writing, close } = open()
    expect(writing.current.mayEdit).toBe(true)
    act(() => room.tell(standingChanged))
    await waitFor(() => expect(writing.current).toMatchObject({ mayEdit: false, standing: 'in_review', saving: 'saved' }))
    read.mockResolvedValue(page)
    act(() => room.tell(standingChanged))
    await waitFor(() => expect(writing.current.mayEdit).toBe(true))
    close()
  })

  it('is not asked to take the text again and again while it may not be written on', async () => {
    vi.spyOn(pageClient, 'read').mockResolvedValue(inReview)
    const save = vi.spyOn(pageClient, 'save').mockRejectedValue(new PageRequestError(409, 'CONFLICT', 'in review'))
    const { editor, writing, close } = open()
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Und der Kran.'))
    await act(() => writing.current.flush())
    await waitFor(() => expect(writing.current.standing).toBe('in_review'))
    await act(() => new Promise((later) => setTimeout(later, 2 * SAVE_AFTER_MS)))
    expect(save).toHaveBeenCalledTimes(1)
    expect(writing.current).toMatchObject({ saving: 'refused', mayEdit: false })
    close()
  })

  it('is not asked again and again either when the text itself is refused', async () => {
    vi.spyOn(pageClient, 'read').mockResolvedValue(page)
    const save = vi.spyOn(pageClient, 'save').mockRejectedValue(new PageRequestError(413, 'TOO_LONG', 'too long'))
    const { editor, writing, close } = open()
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Und der Kran.'))
    await act(() => writing.current.flush())
    await act(() => new Promise((later) => setTimeout(later, 2 * SAVE_AFTER_MS)))
    expect(save).toHaveBeenCalledTimes(1)
    expect(writing.current.saving).toBe('refused')
    close()
  })

  it('saves what was refused meanwhile, once it comes back', async () => {
    const read = vi.spyOn(pageClient, 'read').mockResolvedValue(inReview)
    const save = vi.spyOn(pageClient, 'save').mockRejectedValueOnce(new PageRequestError(409, 'CONFLICT', 'in review'))
    const { editor, writing, close } = open()
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Und der Kran.'))
    await act(() => writing.current.flush())
    expect(writing.current).toMatchObject({ saving: 'refused', mayEdit: false })
    save.mockResolvedValue({ id: 'page-1', contentHash: 'hash-2', standing: 'typing', held: [], draftVersionId: 'v1', editedAt: null, editedBy: null })
    read.mockResolvedValue(page)
    act(() => room.tell(standingChanged))
    await waitFor(() => expect(writing.current.mayEdit).toBe(true))
    await act(() => writing.current.flush())
    expect(save).toHaveBeenLastCalledWith('page-1', 'Der Rohbau. Und der Kran.\n', 'hash-1', { leaving: false })
    expect(writing.current.saving).toBe('saved')
    close()
  })
})

describe('a page somebody else renames while it is open', () => {
  it('tells the title at once what the page is called now', async () => {
    vi.spyOn(pageClient, 'read').mockResolvedValue({ ...page, title: 'Baubesprechung' })
    const titleRead = vi.fn()
    const closeTitle = pageOpened('page-1', { flush: async () => undefined, typed: () => ({}), titleRead })
    const { close } = open()
    act(() => room.tell({ kind: 'name.changed' } satisfies RoomEvent))
    await waitFor(() => expect(titleRead).toHaveBeenCalledWith('Baubesprechung', expect.any(Number)))
    closeTitle()
    close()
  })
})
