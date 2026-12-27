import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMenuController } from '@/components/ui/menu'
import { I18nProvider } from '@/i18n'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { pageContent, readPageSource } from '../lib/page-source'
import { BlockActions } from './block-actions'

let editor: Editor | null = null

function open(markdown: string, at: string): Editor {
  const element = document.body.appendChild(document.createElement('div'))
  const made = new Editor({ element, extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  editor = made
  const menu = createMenuController()
  render(
    <I18nProvider initialLocale="de">
      <BlockActions editor={made} menu={menu} onOpenChange={() => undefined} />
    </I18nProvider>
  )
  made.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(at)) made.commands.setTextSelection(pos + node.text.indexOf(at) + at.length)
  })
  act(() => made.view.focus())
  act(() => void menu.open({ anchor: made.view.dom }))
  return made
}

const lineOfBrowserCaret = (): string | null | undefined => {
  const at = document.getSelection()?.anchorNode
  return (at instanceof Element ? at : at?.parentElement)?.closest('p, h1, h2, h3, h4')?.textContent
}
const outline = ({ state }: Editor): string[] => state.doc.content.content.map((node) => `${node.type.name}: ${node.textContent}`)
const choose = async (testId: string): Promise<void> => act(async () => void fireEvent.click(await screen.findByTestId(testId)))

afterEach(() => {
  cleanup()
  editor?.destroy()
  editor = null
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('the menu of a block', () => {
  it.each([
    ['page-block-down', 'Ziel'],
    ['page-block-delete', 'Eins'],
  ])('gives the browser’s caret back where %s put the page’s own', async (testId, line) => {
    const page = open('Eins\n\nZiel\n\nZwei\n\nDrei', 'Ziel')
    await choose(testId)
    await waitFor(() => expect(document.activeElement).toBe(page.view.dom))
    expect(page.state.selection.$from.parent.textContent).toBe(line)
    expect(lineOfBrowserCaret()).toBe(line)
  })

  it('names the block it acts on and hands over to the one around it', async () => {
    const page = open('Oben\n\n::::columns\n:::column\nLinks\n:::\n\n:::column\nRechts\n:::\n::::\n\nUnten', 'Links')
    expect(await screen.findByTestId('page-block-name')).toHaveTextContent('Text')
    await choose('page-block-around')
    expect(screen.getByTestId('page-block-name')).toHaveTextContent('Spalten')
    expect(screen.queryByTestId('page-block-around')).toBeNull()
    await choose('page-block-up')
    expect(outline(page)).toEqual(['columns: LinksRechts', 'paragraph: Oben', 'paragraph: Unten'])
  })

  it('greys out a move that leads nowhere', async () => {
    open('Oben\n\n::::columns\n:::column\nLinks\n:::\n\n:::column\nRechts\n:::\n::::', 'Links')
    expect(await screen.findByTestId('page-block-up')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('page-block-down')).toHaveAttribute('aria-disabled', 'true')
  })
})
