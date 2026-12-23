import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageWriting } from '../hooks/use-page-writing'
import { uploadBesidePage } from '../lib/page-upload'
import { NO_DISCUSSION, PageEditor } from './page-editor'

vi.mock('../lib/page-upload', async (original) => ({ ...(await original<typeof import('../lib/page-upload')>()), uploadBesidePage: vi.fn() }))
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

describe('the sign of a callout', () => {
  const toneOf = (editor: Editor) => editor.state.doc.firstChild?.attrs
  const openSigns = async () => {
    await userEvent.click(await screen.findByTestId('page-callout-tone'))
    return within(await screen.findByTestId('page-callout-signs'))
  }

  it('is any emoji, or one of the four that say what it is', async () => {
    const editor = await open(':::callout{tone="warning"}\nFrist\n:::')
    expect(screen.getByTestId('page-callout-tone')).toHaveAccessibleName('Zeichen des Hinweises: Achtung')
    await openSigns()
    await userEvent.type(screen.getByLabelText('Symbol suchen'), 'kran{Enter}')
    expect(toneOf(editor)).toEqual({ tone: 'warning', icon: '🏗️' })
    expect(screen.queryByTestId('page-callout-signs')).not.toBeInTheDocument()
    expect(screen.getByTestId('page-callout-tone')).toHaveAccessibleName('Zeichen des Hinweises: 🏗️')

    await userEvent.click((await openSigns()).getByRole('radio', { name: 'Tipp' }))
    expect(toneOf(editor)).toEqual({ tone: 'tip', icon: null })
  })
})

describe('ticking a to-do', () => {
  const LIST = 'Oben\n\n- [ ] Statik\n- [ ] Gerüst\n  - [ ] Angebot'
  const ticked = (editor: Editor): string[] => {
    const names: string[] = []
    editor.state.doc.descendants((node) => void (node.type.name === 'taskItem' && node.attrs.checked && names.push(node.firstChild?.textContent ?? '')))
    return names
  }
  const settled = () => act(async () => void (await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))))

  it('neither takes the focus nor moves the caret, so nothing scrolls and no keyboard opens', async () => {
    const editor = await open(LIST)
    const focused = vi.spyOn(editor.view.dom, 'focus')
    const { selection } = editor.state
    await userEvent.click(screen.getByRole('checkbox', { name: 'Gerüst' }))
    await settled()
    expect(ticked(editor)).toEqual(['Gerüst'])
    expect(focused).not.toHaveBeenCalled()
    expect(editor.state.selection.eq(selection)).toBe(true)
  })

  it('ticks a to-do inside another alone, and is undone alone', async () => {
    const editor = await open(LIST)
    act(() => void editor.commands.insertContentAt(1, 'Ganz '))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Angebot' }))
    expect(ticked(editor)).toEqual(['Angebot'])
    act(() => void editor.commands.undo())
    expect(ticked(editor)).toEqual([])
    expect(editor.state.doc.firstChild?.textContent).toBe('Ganz Oben')
  })

  it('leaves the box as it was where the page may only be read', async () => {
    const editor = await open(LIST)
    act(() => editor.setEditable(false))
    const box = screen.getByRole('checkbox', { name: 'Statik' })
    await userEvent.click(box)
    expect(box).not.toBeChecked()
    expect(ticked(editor)).toEqual([])
  })
})

describe('focus', () => {
  it('never scrolls the page by itself', async () => {
    const editor = await open('Dach')
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    editor.view.dom.focus()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })
})

describe('the place of a file still missing', () => {
  const blocksIn = (editor: Editor) => (editor.getJSON().content ?? []).map(({ type, attrs }) => ({ type, ...attrs }))
  const PICTURE = new File(['x'], 'IMG_2041.png', { type: 'image/png' })
  const DRAWING = new File(['x'], 'EG_final.pdf', { type: 'application/pdf' })

  beforeEach(() => void vi.mocked(uploadBesidePage).mockImplementation(async (_page, file) => ({ id: 'd1', name: file.name })))

  it('takes the picture a person chooses, under the name it had', async () => {
    const editor = await open('Oben\n\n::file[Ansicht Süd]\n\nUnten')
    expect(await screen.findByTestId('page-awaited-file')).toHaveTextContent('Ansicht Süd')
    await userEvent.upload(screen.getByTestId('page-awaited-input'), PICTURE)
    await waitFor(() => expect(blocksIn(editor)[1]).toMatchObject({ type: 'image', src: '/api/documents/d1/file', alt: 'Ansicht Süd' }))
    expect(blocksIn(editor)).toHaveLength(3)
  })

  it('takes a file dropped on it, wherever writing has moved it meanwhile', async () => {
    const editor = await open('Oben\n\n::file[Grundriss]')
    const place = await screen.findByTestId('page-awaited-file')
    let arrive = (_file: { id: string; name: string }): void => undefined
    vi.mocked(uploadBesidePage).mockImplementation(() => new Promise((done) => (arrive = done)))
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 7, inside: 6, affinity: 1 })
    fireEvent.drop(place, { dataTransfer: { files: [DRAWING], types: ['Files'], getData: () => '' } })
    act(() => void editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Ganz oben' }] }))
    await act(async () => arrive({ id: 'd2', name: 'EG_final.pdf' }))
    await waitFor(() => expect(blocksIn(editor)).toEqual([
      expect.objectContaining({ type: 'paragraph' }),
      expect.objectContaining({ type: 'paragraph' }),
      expect.objectContaining({ type: 'fileCard', href: expect.stringContaining('doc=d2'), label: 'EG_final.pdf' }),
    ]))
  })

  it('stays when the upload fails, so it can be tried again', async () => {
    vi.mocked(uploadBesidePage).mockRejectedValue(new Error('offline'))
    const editor = await open('::file[Grundriss]')
    await userEvent.upload(await screen.findByTestId('page-awaited-input'), DRAWING)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Datei wählen' })).toBeEnabled())
    expect(blocksIn(editor)[0]).toMatchObject({ type: 'fileCard', href: '', label: 'Grundriss' })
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
