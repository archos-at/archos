import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import { PAGE_SCHEMA } from '../lib/page-schema'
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
  const made = new Editor({ element, extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  editor = made
  made.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
  render(
    <I18nProvider initialLocale="de">
      <SelectionToolbar editor={made} page={page} onMark={null} onAsk={null} />
    </I18nProvider>
  )
  const from = made.state.doc.textContent.indexOf(words) + 1
  act(() => {
    made.view.focus()
    made.commands.setTextSelection({ from, to: from + words.length })
  })
  return { made, written: () => new PageText().write(made.state.doc).trimEnd() }
}
const field = (): Promise<HTMLElement> => screen.findByRole('combobox')

beforeEach(() => postSearch.mockResolvedValue({ sections: {} }))
afterEach(() => {
  cleanup()
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
})

describe('a link on marked words', () => {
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
    postSearch.mockResolvedValue({ sections: { document: { hits: [{ id: DOC, filename: 'Besprechung 7.md', name: 'Besprechung 7.md', shelf: 'project', projectId: 'p1' }] } } })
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
