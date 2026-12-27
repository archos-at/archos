import { Editor, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { BlockKeys } from './block-keys'
import { deleteRun, dropRun, duplicateRun, mayDrop, moveRun, selectBlocks, turnRun } from './block-moves'
import { BlockSelection, blocksInOrder, selectedRun, type BlockRun } from './block-selection'
import { runBlock, matchesBlock, type BlockHost } from './page-blocks'
import { PageKeys } from './page-keys'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'
import { TURN_INTO, turnBlockInto } from './turn-into'

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor = new Editor({ element: document.createElement('div'), extensions: [...PAGE_SCHEMA, PageKeys, BlockKeys], content: pageContent(readPageSource(markdown)) })
  return editor
}
const written = (page: Editor): string => {
  page.state.doc.check()
  return new PageText().write(page.state.doc).trimEnd()
}
const press = (page: Editor, key: string, held: KeyboardEventInit = {}): boolean =>
  page.view.someProp('handleKeyDown', (handle) => handle(page.view, new KeyboardEvent('keydown', { key, ...held }))) ?? false
const caretIn = (page: Editor, text: string): void => {
  page.state.doc.descendants((node, at) => {
    if (node.isText && node.text?.includes(text)) page.commands.setTextSelection(at + node.text.indexOf(text))
  })
}
const NONE: BlockRun = { from: -1, to: -1 }
const caretBlock = (page: Editor): BlockRun => selectedRun(page.state) ?? NONE
const blockOf = (page: Editor, text: string): BlockRun => blocksInOrder(page.state.doc).findLast(({ from, to }) => page.state.doc.textBetween(from, to, ' ').includes(text)) ?? NONE
const chosenText = (page: Editor): string | null => {
  const { selection, doc } = page.state
  return selection instanceof BlockSelection ? doc.textBetween(selection.from, selection.to, ' ') : null
}

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('a table', () => {
  it('takes a row and a column, and gives them back', () => {
    const page = open('| Bauteil | U-Wert |\n| - | -: |\n| Dach | 0,15 |')
    caretIn(page, 'Dach')
    expect(page.chain().addColumnAfter().addRowAfter().run()).toBe(true)
    expect(written(page).split('\n').map((line) => line.split('|').length - 2)).toEqual([3, 3, 3, 3])
    expect(written(page)).toMatch(/-: \|$/m)
    expect(page.chain().deleteRow().deleteColumn().run()).toBe(true)
    expect(written(page)).not.toContain('Dach')
  })
})

describe('moving a block', () => {
  it('swaps it with its neighbour and keeps the caret in it', () => {
    const page = open('eins\n\nzwei\n\ndrei')
    caretIn(page, 'zwei')
    expect(moveRun(page, caretBlock(page), -1)).toBe(true)
    expect(written(page)).toBe('zwei\n\neins\n\ndrei')
    expect(page.state.selection.$from.parent.textContent).toBe('zwei')
    expect(moveRun(page, caretBlock(page), -1)).toBe(false)
  })

  it('moves one entry of a list, not the list', () => {
    const page = open('- eins\n- zwei')
    caretIn(page, 'zwei')
    moveRun(page, caretBlock(page), -1)
    expect(written(page)).toBe('- zwei\n- eins')
  })

  it('moves out of a toggle rather than above the line that names it', () => {
    const page = open(':::details[Titel]\ninnen\n\nunten\n:::')
    caretIn(page, 'innen')
    expect(moveRun(page, caretBlock(page), -1)).toBe(true)
    expect(written(page)).toBe('innen\n\n:::details[Titel]\nunten\n:::')
    expect(page.state.selection.$from.parent.textContent).toBe('innen')
  })

  it('leaves the list at its edge and takes the kind of list along', () => {
    const page = open('oben\n\n- [ ] eins\n- [ ] zwei')
    caretIn(page, 'eins')
    moveRun(page, caretBlock(page), -1)
    expect(written(page)).toBe('- [ ] eins\n\noben\n\n- [ ] zwei')
    moveRun(page, caretBlock(page), 1)
    expect(written(page)).toBe('oben\n\n- [ ] eins\n- [ ] zwei')
  })
})

describe('dropping blocks', () => {
  const drop = (markdown: string, what: string, where: string, side: Parameters<typeof dropRun>[2]['side']): string => {
    const page = open(markdown)
    expect(dropRun(page, blockOf(page, what), { at: blockOf(page, where).from, side })).toBe(true)
    expect(chosenText(page)).toBe(what)
    return written(page)
  }

  it('puts a line between two entries of a list, and an entry between two lines', () => {
    expect(drop('Satz\n\n- eins\n- zwei', 'Satz', 'eins', 'below')).toBe('- eins\n\nSatz\n\n- zwei')
    expect(drop('eins\n\nzwei\n\n1. Punkt\n2. Rest', 'Punkt', 'eins', 'below')).toBe('eins\n\n1. Punkt\n\nzwei\n\n1. Rest')
  })

  it('makes an entry the kind of the list it lands in', () => {
    expect(drop('- eins\n\n---\n\n1. zwei', 'eins', 'zwei', 'above')).toBe('---\n\n1. eins\n2. zwei')
  })

  it('makes columns when a block lands beside another, and takes them apart again', () => {
    const page = open('links\n\nrechts\n\nunten')
    dropRun(page, blockOf(page, 'rechts'), { at: blockOf(page, 'links').from, side: 'right' })
    expect(written(page)).toBe('::::columns\n:::column\nlinks\n:::\n\n:::column\nrechts\n:::\n::::\n\nunten')
    dropRun(page, blockOf(page, 'unten'), { at: blockOf(page, 'links').from, side: 'left' })
    expect(page.state.doc.child(0).childCount).toBe(3)
    dropRun(page, blockOf(page, 'unten'), { at: blockOf(page, 'links').from, side: 'above' })
    expect(page.state.doc.child(0).childCount).toBe(2)
    dropRun(page, blockOf(page, 'rechts'), { at: blockOf(page, 'links').from, side: 'below' })
    expect(written(page)).toBe('unten\n\nlinks\n\nrechts')
  })

  it('refuses to drop a block into itself or where it already is', () => {
    const page = open(':::callout{tone="tip"}\ninnen\n:::\n\nunten')
    const callout = { from: 0, to: page.state.doc.child(0).nodeSize }
    expect(mayDrop(page, callout, { at: 1, side: 'below' })).toBe(false)
    expect(mayDrop(page, blockOf(page, 'unten'), { at: 0, side: 'below' })).toBe(false)
  })

  it.each([
    ['eins\n\nzwei', 'zwei', 'eins', 'right'],
    ['eins\n\nzwei', 'zwei', 'eins', 'left'],
    ['- eins\n- zwei\n\nSatz', 'Satz', 'eins', 'below'],
    ['::::columns\n:::column\neins\n:::\n\n:::column\nzwei\n:::\n::::', 'zwei', 'eins', 'below'],
  ] as const)('undoes %j in one step', (markdown, what, where, side) => {
    const page = open(markdown)
    dropRun(page, blockOf(page, what), { at: blockOf(page, where).from, side })
    expect(written(page)).not.toBe(markdown)
    page.commands.undo()
    expect(written(page)).toBe(markdown)
  })
})

describe('selecting blocks', () => {
  it('takes the block with Escape, its neighbours with Shift, and all of it on the second Mod+A', () => {
    const page = open('eins\n\nzwei\n\ndrei')
    caretIn(page, 'zwei')
    press(page, 'Escape')
    expect(chosenText(page)).toBe('zwei')
    press(page, 'ArrowDown', { shiftKey: true })
    expect(chosenText(page)).toBe('zwei drei')
    press(page, 'ArrowUp', { shiftKey: true })
    expect(chosenText(page)).toBe('zwei')
    press(page, 'ArrowUp', { shiftKey: true })
    expect(chosenText(page)).toBe('eins zwei')
    press(page, 'ArrowUp')
    expect(chosenText(page)).toBe('eins')
    press(page, 'Enter')
    expect(page.state.selection.$from.parent.textContent).toBe('eins')
    press(page, 'a', { ctrlKey: true })
    expect(chosenText(page)).toBeNull()
    press(page, 'a', { ctrlKey: true })
    expect(chosenText(page)).toBe('eins zwei drei')
  })

  it('deletes, turns and copies all of them at once', () => {
    const page = open('eins\n\nzwei\n\ndrei')
    selectBlocks(page, { from: 0, to: page.state.doc.child(0).nodeSize + page.state.doc.child(1).nodeSize })
    turnRun(page, caretBlock(page), 'taskList')
    expect(written(page)).toBe('- [ ] eins\n- [ ] zwei\n\ndrei')
    duplicateRun(page, caretBlock(page))
    expect(written(page)).toBe('- [ ] eins\n- [ ] zwei\n- [ ] eins\n- [ ] zwei\n\ndrei')
    press(page, 'Backspace')
    expect(written(page)).toBe('- [ ] eins\n- [ ] zwei\n\ndrei')
  })

  it('does not overwrite the blocks when a letter is typed, which starts a line below them', () => {
    const page = open('eins')
    press(page, 'Escape')
    if (!page.view.someProp('handleTextInput', (handle) => handle(page.view, 1, 1, 'x', () => page.state.tr))) page.commands.insertContent('x')
    expect(written(page)).toBe('eins\n\nx')
  })
})

describe('deleting and copying a block', () => {
  it('leaves an empty line where the only block was', () => {
    const page = open('eins')
    deleteRun(page, caretBlock(page))
    expect(page.state.doc.toJSON()).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })

  it('takes the list along with its last entry', () => {
    const page = open('oben\n\n- eins')
    caretIn(page, 'eins')
    deleteRun(page, caretBlock(page))
    expect(written(page)).toBe('oben')
  })

  it('keeps a toggle whole when its only text goes', () => {
    const page = open(':::details[Titel]\ninnen\n:::')
    caretIn(page, 'innen')
    deleteRun(page, caretBlock(page))
    expect(written(page)).toContain(':::details[Titel]')
  })

  it('copies a callout below itself', () => {
    const page = open(':::callout{tone="tip"}\nText\n:::')
    page.commands.setNodeSelection(0)
    duplicateRun(page, caretBlock(page))
    expect(written(page).match(/:::callout/g)).toHaveLength(2)
  })
})

describe('turning a block into another', () => {
  it('splits a list around the entry that changes', () => {
    const page = open('- eins\n- zwei\n- drei')
    caretIn(page, 'zwei')
    turnRun(page, caretBlock(page), 'heading2')
    expect(written(page)).toBe('- eins\n\n## zwei\n\n- drei')
  })

  it.each(TURN_INTO)('keeps the words and a valid page as %s', (target) => {
    for (const markdown of ['Ein **Satz**', '- eins\n- zwei', '> Zitat', ':::callout{tone="tip"}\nText\n:::', ':::details[Titel]\ninnen\n:::', '```\na\nb\n```', '## Titel']) {
      const page = open(markdown)
      const words = page.state.doc.textContent
      const block = page.state.doc.child(0).toJSON() as JSONContent
      page.commands.setContent({ type: 'doc', content: turnBlockInto(block, target) })
      page.state.doc.check()
      expect(page.state.doc.textContent.replace(/\s/g, '')).toBe(words.replace(/\s/g, ''))
      page.destroy()
    }
  })
})

describe('the keys inside a block', () => {
  it('goes from the line of a toggle into its text', () => {
    const page = open(':::details[Titel]\n\n:::')
    caretIn(page, 'Titel')
    page.commands.setTextSelection(page.state.selection.$from.end())
    expect(press(page, 'Enter')).toBe(true)
    page.commands.insertContent('innen')
    expect(written(page)).toBe(':::details[Titel]\ninnen\n:::')
  })

  it('makes a heading fold away and back without losing its size', () => {
    const page = open('## Dach')
    page.commands.setContent({ type: 'doc', content: turnBlockInto(page.state.doc.child(0).toJSON() as JSONContent, 'toggle') })
    expect(written(page)).toBe(':::details[Dach]{level="2"}\n:::')
    caretIn(page, 'Dach')
    expect(press(page, 'Backspace')).toBe(true)
    expect(written(page)).toBe('## Dach')
  })

  it('makes it fold away when an angle bracket is typed before it', () => {
    const page = open('### Dach')
    caretIn(page, 'Dach')
    page.view.dispatch(page.state.tr.insertText('>'))
    const { from } = page.state.selection
    expect(page.view.someProp('handleTextInput', (handle) => handle(page.view, from, from, ' ', () => page.state.tr))).toBe(true)
    expect(written(page)).toBe(':::details[Dach]{level="3"}\n:::')
  })

  it('takes the text out of a callout when the caret stands at its start', () => {
    const page = open('oben\n\n:::callout{tone="tip"}\nText\n:::')
    caretIn(page, 'Text')
    expect(press(page, 'Backspace')).toBe(true)
    expect(written(page)).toBe('oben\n\nText')
  })
})

describe('the block menu', () => {
  const host: BlockHost = { projectId: 'p1', template: () => '| Soll | Ist |\n| --- | --- |\n| 1 | 2 |', addSubpage: () => undefined, pickImage: () => undefined, drawSketch: () => undefined, pickFromList: () => undefined, cite: () => undefined, blocksFrom: (markdown) => pageContent(readPageSource(markdown)).content ?? [] }
  const choose = (markdown: string, id: Parameters<typeof runBlock>[0]): string => {
    const page = open(markdown)
    const end = page.state.doc.content.size - 1
    page.commands.insertContentAt(end, '/x')
    runBlock(id, page, { from: end, to: end + 2 }, host)
    page.state.doc.check()
    return written(page)
  }

  it('turns the line it is opened on, or adds below it', () => {
    expect(choose('Titel', 'heading1')).toBe('# Titel')
    expect(choose('Text', 'divider')).toBe('Text\n\n---')
    expect(choose('Text', 'openPoints')).toBe('Text\n\n::open-points{project="p1"}')
    expect(choose('Text', 'check')).toContain('Text\n\n:::check')
    expect(choose('Text', 'columns3').match(/:::column\b/g)).toHaveLength(3)
  })

  it('finds a block by the start of any of its words, without accents', () => {
    expect(matchesBlock('uber', ['Überschrift 1'])).toBe(true)
    expect(matchesBlock('schrift', ['Überschrift 1'])).toBe(false)
  })
})
