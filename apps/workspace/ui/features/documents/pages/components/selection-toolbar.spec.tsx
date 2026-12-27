import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import { pageExtensions } from '../lib/page-extensions'
import { PageText, pageContent, readPageSource } from '../lib/page-source'
import { SelectionToolbar } from './selection-toolbar'

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'
const HREF = `/app/projects/p1/files?doc=${DOC}`
const { postSearch } = vi.hoisted(() => ({ postSearch: vi.fn() }))
vi.mock('@/features/search', () => ({ postSearch, documentHitHref: ({ id }: { id: string }) => `/app/projects/p1/files?doc=${id}` }))

const page = { id: 'page', projectId: 'p1', links: [], linkedFrom: [], parent: null } as unknown as PageView
let editor: Editor | null = null

function open(markdown: string, words: string) {
  const element = document.body.appendChild(document.createElement('div'))
  const made = new Editor({ element, extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false }), content: pageContent(readPageSource(markdown)) })
  editor = made
  made.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
  render(
    <I18nProvider initialLocale="de">
      <SelectionToolbar editor={made} page={page} onMark={null} onAsk={null} />
    </I18nProvider>
  )
  const from = made.state.doc.textBetween(0, made.state.doc.content.size, '\n').indexOf(words) + 1
  act(() => {
    made.view.focus()
    made.commands.setTextSelection({ from, to: from + words.length })
  })
  return { made, written: () => new PageText().write(made.state.doc).trimEnd(), stillMarked: () => made.view.dom.querySelector('.page-selection')?.textContent ?? null }
}
const field = (): Promise<HTMLElement> => screen.findByRole('combobox')

let isTold = false
/** A browser tells of a new selection once it stands, the test DOM halfway through setting it. */
const tellLater = (event: Event): void => {
  if (isTold) return
  event.stopImmediatePropagation()
  setTimeout(() => {
    isTold = true
    document.dispatchEvent(new Event('selectionchange'))
    isTold = false
  })
}
const focusOfTheBrowser = HTMLElement.prototype.focus
const focused: { readonly element: HTMLElement; readonly staysInPlace: boolean }[] = []

beforeEach(() => {
  postSearch.mockResolvedValue({ sections: {} })
  document.addEventListener('selectionchange', tellLater, true)
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
    focused.push({ element: this, staysInPlace: options?.preventScroll === true })
    focusOfTheBrowser.call(this, options)
  })
})
afterEach(() => {
  cleanup()
  document.removeEventListener('selectionchange', tellLater, true)
  focused.length = 0
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
  vi.restoreAllMocks()
})

describe('turning the marked words into another element', () => {
  it('opens the choice, keeps the words marked meanwhile, and does what is chosen', async () => {
    const { made, written, stillMarked } = open('Siehe Protokoll dazu.', 'Protokoll')
    fireEvent.click(screen.getByTestId('page-turn-into'))
    const heading = await screen.findByTestId('page-turn-heading2')
    await waitFor(() => expect(made.view.hasFocus()).toBe(false))
    expect(screen.getByTestId('page-selection-toolbar')).toBeInTheDocument()
    expect(stillMarked()).toBe('Protokoll')
    fireEvent.click(heading)
    expect(written()).toBe('## Siehe Protokoll dazu.')
    await waitFor(() => expect(screen.queryByTestId('page-turn-heading2')).not.toBeInTheDocument())
    expect(made.view.hasFocus()).toBe(true)
    expect(stillMarked()).toBeNull()
    expect(screen.getByTestId('page-selection-toolbar')).toBeInTheDocument()
  })

  it('closes with Escape, back to the words that were marked', async () => {
    const { made, written } = open('Siehe Protokoll dazu.', 'Protokoll')
    fireEvent.click(screen.getByTestId('page-turn-into'))
    fireEvent.keyDown(await screen.findByTestId('page-turn-heading2'), { key: 'Escape' })
    await waitFor(() => expect(made.view.hasFocus()).toBe(true))
    expect(written()).toBe('Siehe Protokoll dazu.')
    const { from, to } = made.state.selection
    expect(made.state.doc.textBetween(from, to)).toBe('Protokoll')
  })
})

describe('a link on marked words', () => {
  it('leaves the page where it is on a phone, however the field is left', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('iPhone')
    const { made, written, stillMarked } = open('Siehe Protokoll dazu.', 'Protokoll')
    focused.length = 0
    const leave = async (key: string, address?: string): Promise<void> => {
      fireEvent.click(screen.getByRole('button', { name: 'Link' }))
      expect(stillMarked()).toBe('Protokoll')
      if (address !== undefined) fireEvent.change(await field(), { target: { value: address } })
      await act(async () => void fireEvent.keyDown(await field(), { key }))
      await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
      await new Promise((settled) => requestAnimationFrame(settled))
    }
    await leave('Escape')
    await leave('Enter', 'https://example.com')
    expect(written()).toBe('Siehe [Protokoll](https://example.com) dazu.')
    await leave('Escape')
    const backInText = focused.filter(({ element }) => element === made.view.dom)
    expect(backInText.length).toBeGreaterThanOrEqual(3)
    expect(backInText.filter(({ staysInPlace }) => !staysInPlace)).toEqual([])
  })

  it('is asked for by Ctrl+K, before the search of the workspace hears of it', async () => {
    const { made } = open('Siehe Protokoll dazu.', 'Protokoll')
    const heard = fireEvent.keyDown(made.view.dom, { key: 'k', ctrlKey: true })
    expect(heard).toBe(false)
    expect(document.activeElement).toBe(await field())
  })

  it('leaves Ctrl+K to the search of the workspace when nothing is marked', () => {
    const { made } = open('Siehe Protokoll dazu.', '')
    expect(fireEvent.keyDown(made.view.dom, { key: 'k', ctrlKey: true })).toBe(true)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('goes to a page found by its name and keeps the words', async () => {
    postSearch.mockResolvedValue({ sections: { document: { hits: [{ id: DOC, filename: 'Besprechung 7.md', name: 'Besprechung 7.md', isPage: true, shelf: 'project', projectId: 'p1' }] } } })
    const { made, written } = open('Siehe Protokoll dazu.', 'Protokoll')
    fireEvent.keyDown(made.view.dom, { key: 'k', ctrlKey: true })
    fireEvent.change(await field(), { target: { value: 'bespr' } })
    await waitFor(() => expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Besprechung 7']))
    await act(async () => void fireEvent.keyDown(await field(), { key: 'Enter' }))
    expect(written()).toBe(`Siehe [Protokoll](${HREF} "Besprechung 7") dazu.`)
    const again = pageContent(readPageSource(written()))
    expect(JSON.stringify(again)).toContain('"text":"Protokoll"')
  })

  it('goes to an address, and Escape leaves the words as they were', async () => {
    const { made, written } = open('Siehe Protokoll dazu.', 'Protokoll')
    fireEvent.keyDown(made.view.dom, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(await field(), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
    expect(written()).toBe('Siehe Protokoll dazu.')

    fireEvent.keyDown(made.view.dom, { key: 'k', ctrlKey: true })
    fireEvent.change(await field(), { target: { value: 'example.com/plan' } })
    await act(async () => void fireEvent.keyDown(await field(), { key: 'Enter' }))
    expect(written()).toBe('Siehe [Protokoll](https://example.com/plan) dazu.')
  })
})
