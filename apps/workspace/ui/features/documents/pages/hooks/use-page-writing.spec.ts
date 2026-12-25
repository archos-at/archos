import { act, renderHook, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PageSaved, PageView } from '@/lib/pages/page-wire'
import { PageRequestError, pageClient } from '../lib/page-client'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { pageContent, readPageSource } from '../lib/page-source'
import { usePageWriting } from './use-page-writing'

const BEFORE = 'Der Rohbau beginnt im Mai.\n\nDer Kran bleibt bis September.\n'
const AFTER = 'Der Rohbau beginnt am 4. Mai.\n\nDer Kran bleibt bis September.\n'
const AGENT_EDIT = { versionId: 'v-agent', beforeVersionId: 'v-before' }
const page = { id: 'page-1', markdown: BEFORE, contentHash: 'hash-before', standing: 'settled', held: [], mayEdit: true, agentEdit: null } as unknown as PageView
const byAgent: PageView = { ...page, markdown: AFTER, contentHash: 'hash-after', standing: 'agent_edit', agentEdit: AGENT_EDIT }

function open(loaded: PageView) {
  const editor = new Editor({ element: document.createElement('div'), extensions: PAGE_SCHEMA, content: pageContent(readPageSource(loaded.markdown)) })
  const { result, unmount } = renderHook(() => usePageWriting(loaded))
  editor.on('update', () => result.current.changed())
  act(() => result.current.started(editor))
  return { editor, writing: result, close: unmount }
}

const MY_EDIT = { editedAt: '2026-12-23T10:00:00.000Z', editedBy: 'Anna Berger' }
const savedAs = (contentHash: string) => async (id: string): Promise<PageSaved> => ({ id, contentHash, standing: 'typing', held: [], draftVersionId: 'v-person', ...MY_EDIT })

afterEach(() => vi.restoreAllMocks())

describe('writing on a page while the agent writes on it', () => {
  it('keeps both, and the text is the person’s from then on', async () => {
    const save = vi.spyOn(pageClient, 'save').mockImplementation(savedAs('hash-both'))
    vi.spyOn(pageClient, 'read').mockResolvedValue(byAgent)
    const { editor, writing, close } = open(page)
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Danach folgt der Lift.'))
    await act(() => writing.current.refresh())
    expect(writing.current.view.agentEdit).toEqual(AGENT_EDIT)

    await act(() => writing.current.flush())
    const both = 'Der Rohbau beginnt am 4. Mai.\n\nDer Kran bleibt bis September. Danach folgt der Lift.\n'
    expect(save).toHaveBeenLastCalledWith('page-1', both, 'hash-after', { leaving: false })
    await waitFor(() => expect(writing.current.view).toMatchObject({ contentHash: 'hash-both', standing: 'typing', agentEdit: null }))
    close()
  })

  it('leaves the text the agent’s when what was typed changed nothing', async () => {
    vi.spyOn(pageClient, 'save').mockImplementation(savedAs('hash-after'))
    const { editor, writing, close } = open(byAgent)
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' '))
    await act(() => writing.current.flush())
    expect(writing.current.view.agentEdit).toEqual(AGENT_EDIT)
    close()
  })
})

describe('who changed the page last', () => {
  it('is the one whose save arrived, without loading the page again', async () => {
    vi.spyOn(pageClient, 'save').mockImplementation(savedAs('hash-mine'))
    const read = vi.spyOn(pageClient, 'read')
    const { editor, writing, close } = open({ ...page, editedAt: '2026-12-20T08:00:00.000Z', editedBy: 'Bert Huber' })
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Danach der Lift.'))
    expect(writing.current.view.editedBy).toBe('Bert Huber')
    await act(() => writing.current.flush())
    expect(writing.current.view).toMatchObject(MY_EDIT)
    expect(read).not.toHaveBeenCalled()
    close()
  })
})

describe('leaving a page', () => {
  const typeAtEnd = (editor: Editor, words: string): void => act(() => void editor.commands.insertContentAt(editor.state.doc.content.size - 1, words))
  const changedMeanwhile = new PageRequestError(409, 'CONFLICT', 'changed', { reason: 'page_changed', markdown: AFTER, contentHash: 'hash-after', standing: 'typing' })

  it('keeps the last words when a colleague’s save lands at that moment and the editor is gone', async () => {
    const save = vi.spyOn(pageClient, 'save').mockRejectedValueOnce(changedMeanwhile).mockImplementation(savedAs('hash-both'))
    const { editor, close } = open(page)
    typeAtEnd(editor, ' Letzte Worte.')
    close()
    editor.destroy()
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('page-1', 'Der Rohbau beginnt am 4. Mai.\n\nDer Kran bleibt bis September. Letzte Worte.\n', 'hash-after', { leaving: true }))
  })

  it('shows what could not be sent when the page is opened again, and sends it once the connection is back', async () => {
    const save = vi.spyOn(pageClient, 'save').mockRejectedValue(new TypeError('network'))
    const first = open(page)
    typeAtEnd(first.editor, ' Ohne Netz.')
    first.close()
    await waitFor(() => expect(save).toHaveBeenCalled())
    save.mockImplementation(savedAs('hash-sent'))
    const again = open(page)
    expect(again.writing.current.opening).toContain('September. Ohne Netz.')
    expect(again.writing.current.saving).not.toBe('saved')
    await act(() => again.writing.current.flush())
    expect(save).toHaveBeenLastCalledWith('page-1', expect.stringContaining('September. Ohne Netz.'), 'hash-before', { leaving: false })
    expect(again.writing.current.saving).toBe('saved')
    again.close()
  })

  it('asks before the tab closes only while something cannot be sent', async () => {
    const asks = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    const save = vi.spyOn(pageClient, 'save').mockRejectedValue(new TypeError('network'))
    const { editor, writing, close } = open(page)
    expect(asks()).toBe(false)
    typeAtEnd(editor, ' Ohne Netz.')
    await act(() => writing.current.flush())
    expect(asks()).toBe(true)
    save.mockImplementation(savedAs('hash-sent'))
    await act(() => writing.current.flush())
    expect(asks()).toBe(false)
    close()
  })
})

describe('a page that was written on before its saver heard of it', () => {
  it('is not called saved until those words are sent', async () => {
    const save = vi.spyOn(pageClient, 'save').mockImplementation(savedAs('hash-early'))
    const editor = new Editor({ element: document.createElement('div'), extensions: PAGE_SCHEMA, content: pageContent(readPageSource(BEFORE)) })
    const { result, unmount } = renderHook(() => usePageWriting(page))
    editor.commands.insertContentAt(1, 'Vorab. ')
    act(() => result.current.changed())
    act(() => result.current.started(editor))
    expect(result.current.saving).toBe('unsaved')
    await act(() => result.current.flush())
    expect(save).toHaveBeenCalledWith('page-1', `Vorab. ${BEFORE}`, 'hash-before', { leaving: false })
    expect(result.current.saving).toBe('saved')
    unmount()
  })
})
