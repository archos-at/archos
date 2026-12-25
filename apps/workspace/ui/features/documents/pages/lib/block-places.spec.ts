import type { Node as PageNode } from '@tiptap/pm/model'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { surfaceBlocks } from './block-places'
import type { SurfaceBlocks } from './block-surface'
import { isToggle, isToggleOpen } from './open-toggles'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

afterEach(() => {
  closeEditedPages()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const LINE = 20
const PADDING = 10
const TEXT = { left: 200, right: 800 }
const SHEET = { left: 100, right: 900 }
const INSETS: Readonly<Record<string, number>> = { callout: 40, toggle: 20, listItem: 20, taskItem: 20 }

interface LaidOut extends EditedPage {
  readonly blocks: SurfaceBlocks
  readonly scroller: HTMLElement
  readonly sheet: HTMLElement
  readonly boxOf: (text: string) => DOMRect
}

function layoutOf({ editor: { state } }: EditedPage): Map<number, DOMRect> {
  const boxes = new Map<number, DOMRect>()
  const lay = (node: PageNode, at: number, left: number, top: number): number => {
    const padding = node.type.name === 'callout' ? PADDING : 0
    const isClosed = isToggle(node) && !isToggleOpen(state, at)
    let bottom = top + padding + (node.isTextblock || node.isAtom ? LINE : 0)
    if (!node.isTextblock)
      node.forEach((child, offset, index) => {
        if (!isClosed || index === 0) bottom = lay(child, at + 1 + offset, left + (INSETS[node.type.name] ?? 0), bottom)
      })
    boxes.set(at, new DOMRect(left, top, TEXT.right - left, bottom + padding - top))
    return bottom + padding
  }
  let top = 0
  state.doc.forEach((node, at) => (top = lay(node, at, TEXT.left, top)))
  return boxes
}

/** A sheet in a grey area, with every line of the page 20 px high. */
function laidOut(markdown: string): LaidOut {
  const page = editPage(markdown)
  const { view } = page.editor
  const [scroller, sheet] = [document.createElement('main'), document.createElement('article')]
  sheet.dataset.pageCanvas = ''
  document.body.append(scroller)
  scroller.append(sheet)
  sheet.append(view.dom)
  view.dom.style.padding = '0px'
  Object.defineProperty(scroller, 'clientWidth', { value: 1000 })
  const boxes = new Map<Element, DOMRect>([
    [scroller, new DOMRect(0, 0, 1015, 1000)],
    [sheet, new DOMRect(SHEET.left, 0, SHEET.right - SHEET.left, 1000)],
    [view.dom, new DOMRect(TEXT.left, 0, TEXT.right - TEXT.left, 1000)],
  ])
  const { lastElementChild } = view.dom
  if (lastElementChild) boxes.set(lastElementChild, new DOMRect(TEXT.left, 0, TEXT.right - TEXT.left, Math.max(...[...layoutOf(page).values()].map(({ bottom }) => bottom))))
  const elementAt = (at: number): HTMLElement => {
    const element = document.createElement('div')
    boxes.set(element, layoutOf(page).get(at) ?? new DOMRect())
    return element
  }
  vi.spyOn(view, 'nodeDOM').mockImplementation(elementAt)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return boxes.get(this) ?? new DOMRect()
  })
  return {
    ...page,
    blocks: surfaceBlocks(page.editor, { moved: () => '', typography: '' }),
    scroller,
    sheet,
    boxOf: (text) => layoutOf(page).get(page.placeOf(text)) ?? new DOMRect(),
  }
}

const runOf = (page: LaidOut, text: string) => {
  const from = page.placeOf(text)
  return { from, to: from + (page.editor.state.doc.nodeAt(from)?.nodeSize ?? 0) }
}
const entryOf = (page: LaidOut, text: string) => {
  const from = page.placeOf(text) - 1
  return { from, to: from + (page.editor.state.doc.nodeAt(from)?.nodeSize ?? 0) }
}

function dropped(page: LaidOut, run: { from: number; to: number }, x: number, y: number): number {
  const goal = page.blocks.dropAt(x, y, run)
  if (!goal) throw new Error('no place there')
  page.blocks.drop(run, goal.place)
  return goal.line.left
}

describe('dropping into a block that holds others', () => {
  const CALLOUT = 'Oben\n\n:::callout{tone="tip"}\nKasten\n:::\n\nUnten'
  const TOGGLE = 'Oben\n\n:::details[Klappe]\nInnen\n:::\n\nUnten'

  it('goes below the only line of a callout, and past its lower edge below the callout', () => {
    const inside = laidOut(CALLOUT)
    dropped(inside, runOf(inside, 'Oben'), 500, inside.boxOf('Kasten').bottom - 2)
    expect(inside.shape()).toEqual(['callout[paragraph:Kasten, paragraph:Oben]', 'paragraph:Unten'])

    const below = laidOut(CALLOUT)
    dropped(below, runOf(below, 'Oben'), 500, below.boxOf('Kasten').bottom + PADDING - 1)
    expect(below.shape()).toEqual(['callout[paragraph:Kasten]', 'paragraph:Oben', 'paragraph:Unten'])
  })

  it('goes into a closed toggle right of its title, which opens, and below it at its left', () => {
    const inside = laidOut(TOGGLE)
    const left = dropped(inside, runOf(inside, 'Oben'), 500, inside.boxOf('Klappe').bottom - 2)
    expect(left).toBeGreaterThan(inside.boxOf('Klappe').left)
    expect(inside.shape()).toEqual(['toggle[toggleSummary:Klappe, paragraph:Innen, paragraph:Oben]', 'paragraph:Unten'])
    expect(isToggleOpen(inside.editor.state, 0)).toBe(true)

    const below = laidOut(TOGGLE)
    dropped(below, runOf(below, 'Oben'), TEXT.left + 5, below.boxOf('Klappe').bottom - 2)
    expect(below.shape()).toEqual(['toggle[toggleSummary:Klappe, paragraph:Innen]', 'paragraph:Oben', 'paragraph:Unten'])
  })

  it('goes under an entry that has nothing under it yet, and beside it further left', () => {
    const under = laidOut('- Eins\n- Zwei\n- Drei')
    dropped(under, entryOf(under, 'Drei'), 500, under.boxOf('Eins').bottom - 2)
    expect(under.written()).toBe('- Eins\n  - Drei\n- Zwei')

    const beside = laidOut('- Eins\n- Zwei\n- Drei')
    dropped(beside, entryOf(beside, 'Drei'), TEXT.left + 25, beside.boxOf('Eins').bottom - 2)
    expect(beside.written()).toBe('- Eins\n- Drei\n- Zwei')
  })
})

describe('the handle beside a block', () => {
  it('is there to write with, so a page that is only read has none', () => {
    const { blocks, editor, boxOf } = laidOut('Eins\n\nZwei')
    const beside = (): unknown => blocks.spotAt(500, boxOf('Zwei').top + 5)
    expect(beside()).not.toBeNull()
    editor.setEditable(false, false)
    expect(beside()).toBeNull()
  })
})

describe('the grey area beside the sheet', () => {
  const chosenPage = (): LaidOut => {
    const page = laidOut('Eins\n\nZwei')
    page.caretAt('Zwei')
    page.press('Escape')
    return page
  }

  it('starts a sweep like the margin of the sheet, but not on its scrollbar or on another pane', () => {
    const { blocks, scroller, sheet, editor } = laidOut('Eins')
    const pane = scroller.appendChild(document.createElement('aside'))
    expect(blocks.isMargin(50, 10, scroller)).toBe(true)
    expect(blocks.isMargin(SHEET.left + 20, 10, sheet)).toBe(true)
    expect(blocks.isMargin(1005, 10, scroller)).toBe(false)
    expect(blocks.isMargin(950, 10, pane)).toBe(false)
    expect(blocks.isMargin(500, 10, editor.view.dom)).toBe(false)
  })

  it('lets go of the blocks that are chosen, and leaves a caret where it is', () => {
    const page = chosenPage()
    page.blocks.putCaret(50, 10, false)
    expect(page.chosen()).toBeNull()
    expect(page.caret()).toBe('Zwei|')
    page.caretAt('Eins')
    page.blocks.putCaret(50, 30, false)
    expect(page.caret()).toBe('|Eins')
  })

  it('extends what is chosen up to the block beside it while Shift is held', () => {
    const page = chosenPage()
    vi.spyOn(page.editor.view, 'posAtCoords').mockReturnValue({ pos: page.placeOf('Eins') + 1, inside: page.placeOf('Eins'), affinity: 1 })
    page.blocks.putCaret(50, 10, true)
    expect(page.chosen()).toBe('paragraph:Eins, paragraph:Zwei')
  })
})
