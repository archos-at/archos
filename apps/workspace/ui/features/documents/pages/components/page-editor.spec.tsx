import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageWriting } from '../hooks/use-page-writing'
import { NO_DISCUSSION, PageEditor } from './page-editor'

vi.mock('@/features/search', () => ({ postSearch: vi.fn().mockResolvedValue({ sections: {} }), documentHitHref: () => '/app' }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))

async function open(markdown: string): Promise<Editor> {
  const page = { id: 'page', projectId: 'p1', links: [], linkedFrom: [], parent: null, markdown } as unknown as PageView
  let editor: Editor | undefined
  const writing = { mayEdit: true, view: page, started: (made: Editor) => (editor = made), changed: vi.fn() } as unknown as PageWriting
  render(
    <I18nProvider initialLocale="de">
      <PageEditor page={page} writing={writing} discussion={NO_DISCUSSION} openDocument={vi.fn()} onReady={vi.fn()} onStart={vi.fn()} onLeaveTop={vi.fn()} titleRest={{ onReturned: vi.fn(), onTakenAgain: vi.fn() }} />
    </I18nProvider>
  )
  await waitFor(() => expect(editor).toBeDefined())
  return editor as Editor
}

const boxAt = (left: number, top: number, width: number, height: number) => () => new DOMRect(left, top, width, height)

beforeEach(() => vi.stubGlobal('__UI_SDK_STRICT__', true))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the menu of a block', () => {
  const turnInto = async (): Promise<HTMLElement> => screen.findByTestId('page-block-turn')
  const openedBy = (item: HTMLElement): string | null | undefined => item.closest('[data-modality]')?.getAttribute('data-modality')

  it('marks its first entry for the keyboard only when the keyboard opened it', async () => {
    const editor = await open('Dach')
    act(() => void editor.commands.focus('end'))
    await act(async () => void fireEvent.keyDown(editor.view.dom, { key: '/', ctrlKey: true }))
    expect(openedBy(await turnInto())).toBe('keyboard')
  })

  it('opens without that mark for a press', async () => {
    const editor = await open('Dach')
    act(() => void editor.commands.focus('end'))
    const bar = await screen.findByTestId('page-phone-bar')
    const click = Object.defineProperty(new MouseEvent('click', { bubbles: true, detail: 1 }), 'isTrusted', { value: true })
    await act(async () => void bar.querySelector('[data-attr=page-block-menu]')?.dispatchEvent(click))
    expect(openedBy(await turnInto())).toBe('pointer')
  })
})

describe('the menu of a table', () => {
  it('keeps off the words of a table nobody has entered yet', async () => {
    const editor = await open('| Bauteil | U-Wert |\n| - | - |\n| Dach | 0,15 |')
    const wrapper = editor.view.dom.querySelector('.tableWrapper') as HTMLElement
    vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(boxAt(50, 20, 500, 60))
    vi.spyOn(editor.view.dom.querySelector('th') as HTMLElement, 'getBoundingClientRect').mockImplementation(boxAt(50, 20, 100, 30))
    act(() => void editor.commands.setTextSelection(4))
    expect(screen.queryByTestId('page-table-menu')).toBeNull()
    act(() => void editor.commands.focus())
    expect(await screen.findByTestId('page-table-menu')).toBeTruthy()
  })

  it('stays at its cell while the words in it make the column wider', async () => {
    const editor = await open('| Bauteil | U-Wert |\n| - | - |\n| Dach | 0,15 |')
    const cell = editor.view.dom.querySelector('th') as HTMLElement
    const wrapper = editor.view.dom.querySelector('.tableWrapper') as HTMLElement
    vi.spyOn(editor.view.dom.parentElement as HTMLElement, 'getBoundingClientRect').mockImplementation(boxAt(0, 0, 600, 400))
    vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(boxAt(50, 20, 500, 60))
    const cellBox = vi.spyOn(cell, 'getBoundingClientRect').mockImplementation(boxAt(50, 20, 100, 30))
    act(() => void editor.chain().focus().setTextSelection(4).run())
    const place = (): string | undefined => screen.getByTestId('page-table-menu').parentElement?.style.left
    await screen.findByTestId('page-table-menu')
    expect(place()).toBe('146px')
    cellBox.mockImplementation(boxAt(50, 20, 180, 30))
    act(() => void editor.view.dispatch(editor.state.tr.insertText('e')))
    expect(place()).toBe('226px')
  })
})
