import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageWriting } from '../hooks/use-page-writing'
import { addLineBelow } from '../lib/block-moves'
import { PageText } from '../lib/page-source'
import { NO_DISCUSSION, PageEditor } from './page-editor'

vi.mock('@/features/search', () => ({ postSearch: vi.fn().mockResolvedValue({ sections: {} }), documentHitHref: () => '/app' }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Anna Maier' } }) }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates: vi.fn().mockResolvedValue([]) }))

interface Opened {
  readonly editor: Editor
  readonly written: () => string
  readonly caret: () => string
}

async function open(markdown: string, { mayEdit = true, id = 'page' } = {}): Promise<Opened> {
  const page = { id, projectId: 'p1', links: [], linkedFrom: [], parent: null, markdown } as unknown as PageView
  let made: Editor | undefined
  const writing = { mayEdit, view: page, started: (editor: Editor) => (made = editor), changed: vi.fn() } as unknown as PageWriting
  render(
    <I18nProvider initialLocale="de">
      <PageEditor page={page} writing={writing} discussion={NO_DISCUSSION} openDocument={vi.fn()} onReady={vi.fn()} onLeaveTop={vi.fn()} titleRest={{ onReturned: vi.fn(), onTakenAgain: vi.fn() }} starter={{ onStarted: vi.fn(), onTakenBack: vi.fn() }} />
    </I18nProvider>
  )
  await waitFor(() => expect(made).toBeDefined())
  const editor = made as Editor
  return {
    editor,
    written: () => new PageText().write(editor.state.doc).trimEnd(),
    caret: () => {
      const { $from } = editor.state.selection
      return `${$from.parent.textContent.slice(0, $from.parentOffset)}|${$from.parent.textContent.slice($from.parentOffset)}`
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('__UI_SDK_STRICT__', true)
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the language of code', () => {
  it('is found by a short name and kept with the rest of the fence', async () => {
    const { editor, written } = await open('```js title="a"\nlet a\n```')
    await userEvent.click(await screen.findByRole('button', { name: 'Sprache des Codes: JavaScript' }))
    await userEvent.type(await screen.findByTestId('page-code-language-search'), 'py{Enter}')
    expect(written()).toBe('```python title="a"\nlet a\n```')
    expect(await screen.findByRole('button', { name: 'Sprache des Codes: Python' })).toBeInTheDocument()
    expect(editor.view.hasFocus()).toBe(true)
  })

  it('can be taken away again', async () => {
    const { written } = await open('```ts\nlet a\n```')
    await userEvent.click(await screen.findByTestId('page-code-language'))
    await userEvent.click(await screen.findByRole('option', { name: 'Nur Text' }))
    expect(written()).toBe('```\nlet a\n```')
  })

  it('stays as somebody wrote it when the list does not have it', async () => {
    const { written } = await open('```brainfuck\n+\n```')
    await userEvent.click(await screen.findByRole('button', { name: 'Sprache des Codes: brainfuck' }))
    await userEvent.keyboard('{Escape}')
    expect(written()).toBe('```brainfuck\n+\n```')
  })

  it('is only named where the page may be read', async () => {
    await open('```ts\nlet a\n```', { mayEdit: false })
    expect(await screen.findByText('TypeScript')).toBeInTheDocument()
    expect(screen.queryByTestId('page-code-language')).toBeNull()
  })
})

describe('the field of a diagram or a formula', () => {
  const edit = async (): Promise<HTMLTextAreaElement> => {
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Woraus dieser Baustein entsteht' })
  }
  const PAGE = 'Vor\n\n$$\nE\n$$\n\nNach'

  it('takes any text without the block ending early', async () => {
    const { written } = await open(PAGE)
    fireEvent.change(await edit(), { target: { value: 'a\n$$\nb' } })
    expect(written()).toBe('Vor\n\n$$$\na\n$$\nb\n$$$\n\nNach')
    expect(screen.getByRole('textbox', { name: 'Woraus dieser Baustein entsteht' })).toHaveValue('a\n$$\nb')
  })

  it('keeps the caret where it is while a person types in the middle', async () => {
    const { written } = await open('Vor\n\n$$\nab\n$$\n\n![cd](/api/documents/x/file)')
    await userEvent.type(await edit(), '123', { initialSelectionStart: 1 })
    await userEvent.type(await screen.findByDisplayValue('cd'), '123', { initialSelectionStart: 1 })
    expect(written()).toBe('Vor\n\n$$\na123b\n$$\n\n![c123d](/api/documents/x/file)')
  })

  it('gives the caret back behind the block on Escape', async () => {
    const { editor, caret, written } = await open(PAGE)
    fireEvent.change(await edit(), { target: { value: 'E = m' } })
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Woraus dieser Baustein entsteht' })).toBeNull()
    expect(editor.view.hasFocus()).toBe(true)
    expect(caret()).toBe('|Nach')
    expect(written()).toBe('Vor\n\n$$\nE = m\n$$\n\nNach')
  })

  it('closes and keeps its words when a person goes elsewhere', async () => {
    const { written } = await open(PAGE)
    const field = await edit()
    fireEvent.change(field, { target: { value: 'F' } })
    act(() => field.blur())
    expect(screen.queryByRole('textbox', { name: 'Woraus dieser Baustein entsteht' })).toBeNull()
    expect(written()).toBe('Vor\n\n$$\nF\n$$\n\nNach')
  })

  it('takes a change back with the keys of the page', async () => {
    const { written } = await open(PAGE)
    const field = await edit()
    fireEvent.change(field, { target: { value: 'F' } })
    fireEvent.keyDown(field, { key: 'z', ctrlKey: true })
    expect(written()).toBe(PAGE)
    await waitFor(() => expect(field).toHaveValue('E'))
  })
})

describe('the caption of a picture', () => {
  const PAGE = 'Vor\n\n![Foto](/api/documents/x/file)\n\nNach'
  const caption = () => screen.findByDisplayValue<HTMLInputElement>('Foto')

  it('leads on below the picture with Enter', async () => {
    const { editor, written, caret } = await open(PAGE)
    fireEvent.keyDown(await caption(), { key: 'Enter' })
    expect(editor.view.hasFocus()).toBe(true)
    act(() => void editor.commands.insertContent('neu'))
    expect(caret()).toBe('neu|')
    expect(written()).toBe('Vor\n\n![Foto](/api/documents/x/file)\n\nneu\n\nNach')
  })

  it('leads back into the text with Escape and writes nothing', async () => {
    const { editor, written, caret } = await open(PAGE)
    fireEvent.keyDown(await caption(), { key: 'Escape' })
    expect(editor.view.hasFocus()).toBe(true)
    expect(caret()).toBe('|Nach')
    expect(written()).toBe(PAGE)
  })

  it('takes its words back with undo', async () => {
    const { written } = await open(PAGE)
    const field = await caption()
    fireEvent.change(field, { target: { value: 'Foto neu' } })
    expect(written()).toContain('![Foto neu]')
    fireEvent.keyDown(field, { key: 'z', ctrlKey: true })
    expect(written()).toBe(PAGE)
  })
})

it('puts the caret behind a formula in the text when its field closes with a key', async () => {
  const { editor } = await open('Vor $x$ nach')
  await userEvent.click(within(await screen.findByTestId('page-inline-math')).getByRole('button'))
  const field = await screen.findByRole('textbox', { name: 'Woraus dieser Baustein entsteht' })
  fireEvent.change(field, { target: { value: 'x^2' } })
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(editor.view.hasFocus()).toBe(true))
  const { $from } = editor.state.selection
  expect($from.nodeBefore?.attrs.value).toBe('x^2')
})

describe('a to-do ticked before anybody wrote', () => {
  it('has the focus, so undo takes the tick back and no key writes into the page', async () => {
    const { editor, written } = await open('Oben\n\n- [ ] Statik')
    const box = screen.getByRole('checkbox', { name: 'Statik' })
    await userEvent.click(box)
    expect(written()).toBe('Oben\n\n- [x] Statik')
    expect(box).toHaveFocus()
    await userEvent.keyboard('Y')
    expect(written()).toBe('Oben\n\n- [x] Statik')
    fireEvent.keyDown(box, { key: 'z', ctrlKey: true })
    expect(written()).toBe('Oben\n\n- [ ] Statik')
    expect(editor.view.hasFocus()).toBe(false)
  })
})

describe('a toggle', () => {
  const TOGGLE = ':::details[Klappe]\nInnen\n:::'
  const isOpen = async (): Promise<string | undefined> => (await screen.findByTestId('page-toggle')).dataset.open

  it('stands open again when the page is opened the next time, and only there', async () => {
    await open(TOGGLE)
    expect(await isOpen()).toBe('false')
    await userEvent.click(await screen.findByRole('button', { name: /Klappe|klappen/ }))
    expect(await isOpen()).toBe('true')
    cleanup()
    await open(TOGGLE)
    expect(await isOpen()).toBe('true')
    cleanup()
    await open(TOGGLE, { id: 'andere' })
    expect(await isOpen()).toBe('false')
  })

  it('opens where the page may only be read, too', async () => {
    await open(TOGGLE, { mayEdit: false })
    await userEvent.click(await screen.findByRole('button', { name: /Klappe|klappen/ }))
    expect(await isOpen()).toBe('true')
  })
})

describe('the menu that "+" opens', () => {
  it('opens on a page nobody has clicked into, and takes its slash along on Escape', async () => {
    const { editor, written } = await open('Eins\n\nZwei')
    act(() => addLineBelow(editor, 0))
    expect(await screen.findByTestId('page-caret-menu')).toBeInTheDocument()
    expect(editor.view.hasFocus()).toBe(true)
    expect(editor.state.doc.child(1).textContent).toBe('/')
    await act(async () => void fireEvent.keyDown(editor.view.dom, { key: 'Escape' }))
    await waitFor(() => expect(editor.state.doc.child(1).textContent).toBe(''))
    expect(written()).not.toContain('/')
  })
})
