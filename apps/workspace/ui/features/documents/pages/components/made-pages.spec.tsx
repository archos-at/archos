import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { I18nProvider } from '@/i18n'
import { server } from '@/mocks/server'
import type { PageWriting } from '../hooks/use-page-writing'
import { createdPage, pageRoute } from '../../hooks/new-page.fixtures'
import { NewPageSheet } from '../../components/new-page-sheet'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { newPageGivenUp, takeTypedAhead } from '../lib/new-page-opening'
import { PageText } from '../lib/page-source'
import { NO_DISCUSSION, PageEditor } from './page-editor'

vi.mock('next/navigation', () => ({ usePathname: () => '/app/projects/proj-1/files', useSearchParams: () => new URLSearchParams() }))
vi.mock('../../lib/new-pages-left', () => ({ newPageStarted: vi.fn(), newPageNeverOpened: vi.fn() }))
vi.mock('@/features/search', () => ({ postSearch: vi.fn().mockResolvedValue({ sections: {} }), documentHitHref: () => '/app' }))
vi.mock('@/features/search/found-documents', () => ({ documentHitHref: ({ id }: { id: string }) => `/app/projects/proj-1/files?doc=${id}` }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))

async function open(markdown: string) {
  const page = createdPage({ id: 'old', title: 'Alt', folderId: 'f-1', markdown })
  let editor: Editor | undefined
  const writing = { mayEdit: true, view: page, started: (made: Editor) => (editor = made), changed: vi.fn() } as unknown as PageWriting
  const openDocument = vi.fn<(href: string) => void>()
  render(
    <I18nProvider initialLocale="de">
      <PageEditor page={page} writing={writing} discussion={NO_DISCUSSION} openDocument={openDocument} onReady={vi.fn()} onLeaveTop={vi.fn()} titleRest={{ onReturned: vi.fn(), onTakenAgain: vi.fn() }} starter={{ onStarted: vi.fn(), onTakenBack: vi.fn() }} />
      <NewPageSheet />
    </I18nProvider>
  )
  await waitFor(() => expect(editor).toBeDefined())
  const made = editor as Editor
  act(() => {
    made.view.focus()
    made.commands.setTextSelection(made.state.doc.content.size - 1)
  })
  const write = async (text: string): Promise<void> => {
    for (const letter of text) await act(async () => made.view.dispatch(made.state.tr.insertText(letter)))
  }
  const enter = async (): Promise<void> => act(async () => void fireEvent.keyDown(made.view.dom, { key: 'Enter' }))
  return { editor: made, openDocument, write, enter, written: () => new PageText().write(made.state.doc).trimEnd() }
}

beforeEach(() => vi.stubGlobal('__UI_SDK_STRICT__', true))
afterEach(() => {
  newPageGivenUp()
  cleanup()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page made from the text of another', () => {
  it.each(['modal', 'peek'] as const)('has what is typed after the press, and the page it was made in only its card (%s)', async (mode) => {
    useFilePreviewStore.setState({ mode })
    const route = pageRoute({ held: true })
    server.use(route.handler)
    const { openDocument, write, enter, written } = await open('Oben.')
    await write(' /Seite')
    await enter()
    expect(written()).toBe('Oben.')
    await userEvent.keyboard('Neue Unterseite{Enter}Ihr Text.')
    expect(written()).toBe('Oben.')
    await act(async () => route.release())
    await waitFor(() => expect(openDocument).toHaveBeenCalledExactlyOnceWith('/app/projects/proj-1/files?doc=page-1'))
    expect(route.asked).toEqual([{ projectId: 'proj-1', title: 'Unbenannte Seite', folderId: 'f-1', parentId: 'old' }])
    expect(written()).toMatch(/^Oben\.\n\n::page.*page-1/)
    expect(takeTypedAhead()).toEqual({ title: 'Neue Unterseite', text: 'Ihr Text.' })
  })

  it('is linked where it was named, and leaves the caret with what is written meanwhile', async () => {
    const route = pageRoute({ held: true })
    server.use(route.handler)
    const { editor, openDocument, write, enter, written } = await open('Siehe')
    await write(' @Dachdetail')
    await screen.findByTestId('page-menu-create')
    await enter()
    await write('und Plan')
    await act(async () => route.release())
    await waitFor(() => expect(written()).toMatch(/^Siehe \[.*page-1.* und Plan$/))
    await write(' 12')
    expect(written()).toMatch(/und Plan 12$/)
    expect(editor.state.selection.empty).toBe(true)
    expect(openDocument).not.toHaveBeenCalled()
  })
})
