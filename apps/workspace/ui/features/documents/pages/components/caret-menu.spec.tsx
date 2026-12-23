import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { createAgent } from '@ui-sdk/react/agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTriggerMenuController } from '@/components/ui/trigger-menu'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import type { BlockHost } from '../lib/page-blocks'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { PageText, pageContent, readPageSource } from '../lib/page-source'
import { CaretMenu, type InsertAs } from './caret-menu'

const DOC = '0f8fad5b-d9cb-469f-a165-70867728950e'
const { postSearch, listAssignmentCandidates } = vi.hoisted(() => ({ postSearch: vi.fn(), listAssignmentCandidates: vi.fn() }))
vi.mock('@/features/search', () => ({ postSearch, documentHitHref: ({ id }: { id: string }) => `/app/projects/p1/files?doc=${id}` }))
vi.mock('@/lib/assignments/client', () => ({ listAssignmentCandidates }))

const page = { id: 'page', projectId: 'p1', links: [], linkedFrom: [], parent: null } as unknown as PageView
const agent = createAgent()
let editor: Editor | null = null

function open(markdown: string, insertAs: InsertAs = 'link') {
  const element = document.body.appendChild(document.createElement('div'))
  const made = new Editor({ element, extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  editor = made
  const onCreate = vi.fn()
  const host = { projectId: 'p1', template: () => '', blocksFrom: () => [], addSubpage: vi.fn(), pickImage: vi.fn(), pickDocument: vi.fn() } satisfies BlockHost
  render(
    <I18nProvider initialLocale="de">
      <CaretMenu editor={made} controller={createTriggerMenuController()} host={host} page={page} insertAs={insertAs} onCreate={onCreate} onClosed={vi.fn()} />
    </I18nProvider>
  )
  act(() => {
    made.view.focus()
    made.commands.setTextSelection(made.state.doc.content.size - 1)
  })
  const write = async (text: string): Promise<void> => {
    for (const letter of text) await act(async () => made.view.dispatch(made.state.tr.insertText(letter)))
  }
  const press = async (key: string): Promise<void> => act(async () => void fireEvent.keyDown(made.view.dom, { key }))
  const written = (): string => new PageText().write(made.state.doc).trimEnd()
  return { made, host, onCreate, write, press, written }
}
const offered = (): string[] => screen.queryAllByRole('option').map((option) => option.textContent ?? '')

beforeEach(() => {
  vi.stubGlobal('__UI_SDK_STRICT__', true)
  postSearch.mockResolvedValue({ sections: {} })
  listAssignmentCandidates.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
  vi.unstubAllGlobals()
})

describe('the menu a slash opens', () => {
  it('narrows as the person types, and Enter puts the element in place of what was typed', async () => {
    const { write, press, written } = open('')
    await write('/')
    expect(offered().length).toBeGreaterThan(20)
    await write('hinw')
    expect(offered()).toEqual([expect.stringContaining('Hinweis')])
    await press('Enter')
    expect(written()).toBe(':::callout{tone="note"}\n:::')
    await waitFor(() => expect(offered()).toEqual([]))
  })

  it('is walked with the arrows', async () => {
    const { write, press, written } = open('')
    await write('/')
    await press('ArrowDown')
    await press('Enter')
    await write('Dach')
    expect(written()).toBe('# Dach')
  })

  it('leaves the text alone on Escape and in the middle of a word', async () => {
    const { write, press, written } = open('')
    await write('/')
    await press('Escape')
    expect(offered()).toEqual([])
    await write('h und/oder')
    expect(offered()).toEqual([])
    expect(written()).toBe('/h und/oder')
  })

  it('does not open in a cell of a table, where no element fits', async () => {
    const { made, write } = open('| Bauteil |\n| - |\n| Dach |')
    act(() => void made.commands.setTextSelection(4))
    await write(' /')
    expect(offered()).toEqual([])
  })
})

describe('the menu an at sign opens', () => {
  beforeEach(() => {
    postSearch.mockResolvedValue({
      sections: { document: { hits: [{ kind: 'document', id: DOC, name: 'Brandschutz', filename: 'Brandschutz.md', title: null, projectName: 'Schule' }] }, project: { hits: [{ kind: 'project', id: 'p2', name: 'Brandner Haus' }] } },
    })
    listAssignmentCandidates.mockResolvedValue([{ userId: 'user_1', name: 'Brigitte Brand', profilePictureUrl: null }])
  })

  it('offers people, pages and projects, and links the page that was picked', async () => {
    const { write, written } = open('Siehe')
    await write(' @brand')
    await waitFor(() => expect(offered().map((text) => text.replace(/^BB/, ''))).toEqual(['Brigitte Brand', 'BrandschutzSchule', expect.stringContaining('brand'), 'Brandner Haus']))
    await act(async () => void fireEvent.click(screen.getByTestId(`page-menu-document-${DOC}`)))
    expect(written()).toBe(`Siehe [Brandschutz](/app/projects/p1/files?doc=${DOC})`)
  })

  it('creates the page nobody has written yet', async () => {
    const { write, onCreate } = open('')
    await write('@Brandwand')
    await waitFor(() => expect(screen.queryByTestId('page-menu-create')).not.toBeNull())
    await act(async () => void fireEvent.click(screen.getByTestId('page-menu-create')))
    expect(onCreate).toHaveBeenCalledWith('Brandwand', { from: 1, to: 11 }, 'link')
  })
})

it('names its list for a screen reader, and a browser agent picks from it like a person', async () => {
  const { write, written } = open('')
  await write('/')
  expect(screen.getByRole('listbox', { name: 'Bausteine' })).toBeDefined()
  const menu = agent.snapshot().find(({ component, offPage }) => component === 'trigger-menu' && !offPage)
  const chosen = await act(async () => agent.act({ steps: [{ ref: menu?.ref ?? '', action: 'choose', args: ['divider'] }] }))
  expect(chosen.error).toBeUndefined()
  expect(written()).toBe('---')
})
