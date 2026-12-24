import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { nameOfRun, runAround } from './block-around'
import { mayMove, moveRun, selectBlocks } from './block-moves'
import { selectedRun, type BlockRun } from './block-selection'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'

let editor: Editor | null = null

function open(markdown: string, at: string): { page: Editor; run: () => BlockRun } {
  const page = new Editor({ element: document.createElement('div'), extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  editor = page
  page.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(at)) page.commands.setTextSelection(pos + 1)
  })
  return { page, run: () => selectedRun(page.state) ?? { from: -1, to: -1 } }
}
const written = ({ state }: Editor): string => new PageText().write(state.doc).trimEnd()

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('the blocks around a line', () => {
  it.each([
    ['a callout', ':::callout{tone="tip"}\ninnen\n\nzwei\n:::', ['paragraph', 'callout']],
    ['a column', '::::columns\n:::column\ninnen\n:::\n\n:::column\nzwei\n:::\n::::', ['paragraph', 'columnsBlock']],
    ['a list in a callout', ':::callout{tone="tip"}\n- innen\n- zwei\n:::', ['item', 'bulletList', 'callout']],
    ['a quote', '> innen', ['quote']],
    ['a table', '| innen | zwei |\n| - | - |\n| a | b |', ['table']],
  ])('are named one by one outwards from %s', (_name, markdown, names) => {
    const { page, run } = open(markdown, 'innen')
    const seen = [nameOfRun(page.state.doc, run())]
    for (let around = runAround(page.state.doc, run()); around; around = runAround(page.state.doc, run())) {
      selectBlocks(page, around)
      seen.push(nameOfRun(page.state.doc, run()))
    }
    expect(seen).toEqual(names)
  })
})

describe('moving what stands in a callout', () => {
  it('takes the callout along when nothing would stay in it, and keeps the caret', () => {
    const { page, run } = open('oben\n\n:::callout{tone="tip"}\ninnen\n:::\n\nunten', 'innen')
    expect(moveRun(page, run(), -1)).toBe(true)
    expect(written(page)).toBe(':::callout{tone="tip"}\ninnen\n:::\n\noben\n\nunten')
    expect(page.state.selection.$from.parent.textContent).toBe('innen')
    expect(mayMove(page.state, run(), -1)).toBe(false)
  })

  it('takes a line out of it while another one stays', () => {
    const { page, run } = open('oben\n\n:::callout{tone="tip"}\ninnen\n\nzwei\n:::', 'innen')
    expect(moveRun(page, run(), -1)).toBe(true)
    expect(written(page)).toBe('oben\n\ninnen\n\n:::callout{tone="tip"}\nzwei\n:::')
  })
})
