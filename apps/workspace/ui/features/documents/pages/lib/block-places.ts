import type { Editor } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { dropRun, mayDrop, selectBlocks, type DropPlace } from './block-moves'
import { BlockSelection, blocksInOrder, blocksOf, isList, runBetween, type BlockRun } from './block-selection'
import type { BlockSpot, Box, SurfaceBlocks } from './block-surface'

interface FoundBlock {
  readonly at: number
  readonly node: PageNode
  readonly box: DOMRect
  readonly head: DOMRect | null
}

const CONTROLS = 'a, button, input, textarea, [role=toolbar], [role=menu], [role=listbox], [data-review-card]'
const HOVER_REACH = 14
const EDGE = 6
const BESIDE = 48
const LEFT_OF_HANDLE = 56
const LINE = 3
const MARKER = 20

const runOf = ({ at, node }: FoundBlock): BlockRun => ({ from: at, to: at + node.nodeSize })
const isLayout = (node: PageNode): boolean => isList(node) || node.type.name === 'columns' || node.type.name === 'column'
const distance = (from: number, to: number, value: number): number => Math.max(from - value, value - to, 0)
const touches = (box: DOMRect, area: Box): boolean => box.height > 0 && box.left <= area.left + area.width && box.right >= area.left && box.top <= area.top + area.height && box.bottom >= area.top

export function surfaceBlocks(editor: Editor, words: { readonly moved: () => string; readonly typography: string }): SurfaceBlocks {
  const { view } = editor
  const elementAt = (at: number): HTMLElement | null => {
    const element = view.nodeDOM(at)
    return element instanceof HTMLElement ? element : null
  }

  const closestIn = (holder: PageNode, start: number, x: number, y: number, skipped: number): Omit<FoundBlock, 'head'> | null => {
    let best: (Omit<FoundBlock, 'head'> & { away: number }) | null = null
    holder.forEach((node, offset, index) => {
      if (index < skipped) return
      const box = elementAt(start + offset)?.getBoundingClientRect()
      if (!box || box.height === 0) return
      const away = node.type.name === 'column' && holder.childCount > 1 ? distance(box.top, box.bottom, y) + distance(box.left, box.right, x) : distance(box.top, box.bottom, y)
      if (!best || away < best.away) best = { at: start + offset, node, box, away }
    })
    return best
  }

  const headOf = (node: PageNode, at: number): DOMRect | null => {
    const isSplit = ['callout', 'toggle', 'listItem', 'taskItem'].includes(node.type.name) && node.childCount > 1
    return isSplit ? (elementAt(at + 1)?.getBoundingClientRect() ?? null) : null
  }

  const blockUnder = (x: number, y: number): FoundBlock | null => {
    let holder = editor.state.doc
    let start = 0
    let skipped = 0
    let found: FoundBlock | null = null
    for (;;) {
      const next = closestIn(holder, start, x, y, skipped)
      if (!next) return found
      holder = next.node
      start = next.at + 1
      skipped = 0
      if (isLayout(next.node)) continue
      const head = headOf(next.node, next.at)
      const isItem = next.node.type.name === 'listItem' || next.node.type.name === 'taskItem'
      if (isItem && found && !isList(editor.state.doc.resolve(next.at).parent)) return found
      found = { ...next, head }
      if (!head || y <= head.bottom || y >= next.box.bottom - (isItem ? 0 : EDGE)) return found
      if (isItem && !isList(next.node.child(next.node.childCount - 1))) return found
      skipped = 1
    }
  }

  const holderBoxOf = (at: number): { box: DOMRect; at: number; isBeside: boolean } | null => {
    const $at = editor.state.doc.resolve(at)
    for (let depth = $at.depth; depth >= 0; depth -= 1) {
      const name = $at.node(depth).type.name
      if (name !== 'doc' && name !== 'column') continue
      const outer = depth === $at.depth ? at : $at.before(depth + 1)
      const box = elementAt(outer)?.getBoundingClientRect()
      return box ? { box, at: outer, isBeside: name === 'column' && $at.index(depth - 1) > 0 } : null
    }
    return null
  }

  const spotOf = (block: FoundBlock): BlockSpot | null => {
    const element = elementAt(block.at)
    const outer = holderBoxOf(block.at)
    if (!element || !outer) return null
    const line = element.querySelector('p, h1, h2, h3, h4, h5, h6, [data-page-element=toggleSummary]')
    const measured = element.matches('p, h1, h2, h3, h4, h5, h6') ? element : line
    const first = (measured ?? element).getBoundingClientRect()
    const height = Math.min(Number.parseFloat(getComputedStyle(measured ?? element).lineHeight) || first.height, first.height)
    const parent = editor.state.doc.resolve(block.at).parent
    const left = isList(parent) ? block.box.left - (parent.type.name === 'taskList' ? 0 : MARKER) : parent.type.name === 'callout' ? outer.box.left : block.box.left
    return { run: runOf(block), x: left, y: first.top + height / 2, isNarrow: outer.isBeside }
  }

  const horizontal = (box: DOMRect, y: number): Box => ({ left: box.left, top: y - LINE / 2, width: box.width, height: LINE })

  const goalAt = (x: number, y: number): { place: DropPlace; line: Box } | null => {
    const block = blockUnder(x, y)
    const outer = block && holderBoxOf(block.at)
    if (!block || !outer) return null
    const { box, head } = block
    if (x > outer.box.right - BESIDE || x < outer.box.left - LEFT_OF_HANDLE) {
      const side = x > outer.box.right - BESIDE ? 'right' : 'left'
      return { place: { at: outer.at, side }, line: { left: (side === 'right' ? outer.box.right + EDGE : outer.box.left - EDGE) - LINE / 2, top: outer.box.top, width: LINE, height: outer.box.height } }
    }
    const line = head ?? box
    if (y < line.top + line.height / 2) return { place: { at: block.at, side: 'above' }, line: horizontal(box, box.top) }
    if (!head || y >= box.bottom - EDGE) return { place: { at: block.at, side: 'below' }, line: horizontal(box, box.bottom) }
    const second = block.at + 1 + block.node.child(0).nodeSize
    const inner = block.node.child(1)
    const inside = isList(inner) ? second + 1 : second
    const below = elementAt(inside)?.getBoundingClientRect()
    return below && below.height > 0 ? { place: { at: inside, side: 'above' }, line: horizontal(below, below.top) } : { place: { at: block.at, side: 'below' }, line: horizontal(box, box.bottom) }
  }

  const textEdges = (): { left: number; right: number; bottom: number } => {
    const box = view.dom.getBoundingClientRect()
    const style = getComputedStyle(view.dom)
    const last = view.dom.lastElementChild?.getBoundingClientRect()
    return { left: box.left + Number.parseFloat(style.paddingLeft), right: box.right - Number.parseFloat(style.paddingRight), bottom: last?.bottom ?? box.top }
  }

  let tried: { readonly doc: PageNode; readonly key: string; readonly isAllowed: boolean } | null = null

  return {
    spotAt: (x, y) => {
      const block = blockUnder(x, y)
      return block && distance(block.box.top, block.box.bottom, y) <= HOVER_REACH ? spotOf(block) : null
    },
    isMargin: (x, y, target) => {
      if (!editor.isEditable || !(target instanceof Element) || (target !== view.dom && view.dom.contains(target)) || target.closest(CONTROLS)) return false
      const { left, right, bottom } = textEdges()
      return x < left || x > right || (target === view.dom && y > bottom)
    },
    pick: (run) => {
      const { selection } = editor.state
      if (selection instanceof BlockSelection && selection.from <= run.from && selection.to >= run.to) return { from: selection.from, to: selection.to }
      return run
    },
    pictureOf: (run) => {
      const from = elementAt(run.from)
      if (!from) return null
      const picture = document.createElement('div')
      picture.className = words.typography
      const holder = from.parentElement?.matches('ul, ol') ? (from.parentElement.cloneNode(false) as HTMLElement) : picture
      if (holder !== picture) picture.append(holder)
      let at = run.from
      for (const node of blocksOf(editor.state.doc, run)) {
        const element = elementAt(at)
        if (element) holder.append(element.cloneNode(true))
        at += node.nodeSize
      }
      return { from, picture }
    },
    dropAt: (x, y, run) => {
      const goal = goalAt(x, y)
      if (!goal) return null
      const { doc } = editor.state
      const key = `${run.from}:${run.to}:${goal.place.at}:${goal.place.side}`
      if (tried?.doc !== doc || tried.key !== key) tried = { doc, key, isAllowed: mayDrop(editor, run, goal.place) }
      return tried.isAllowed ? goal : null
    },
    drop: (run, place) => {
      dropRun(editor, run, place)
      view.focus()
      return words.moved()
    },
    sweep: () => {
      const before = editor.state.selection.getBookmark()
      const order = blocksInOrder(editor.state.doc)
      view.focus()
      return {
        cover: (area) => {
          const { doc, selection } = editor.state
          const touched = order.filter(({ from }) => {
            const box = elementAt(from)?.getBoundingClientRect()
            return box !== undefined && touches(box, area)
          })
          const [first, last] = [touched[0], touched.at(-1)]
          const run = first && last && runBetween(doc, first.from, Math.max(last.to, first.to))
          if (run && !(selection instanceof BlockSelection && selection.from === run.from && selection.to === run.to)) selectBlocks(editor, run)
        },
        cancel: () => view.dispatch(editor.state.tr.setSelection(before.resolve(editor.state.doc))),
      }
    },
    putCaret: (x, y) => {
      const { left, right, bottom } = textEdges()
      const { doc, schema, tr } = editor.state
      view.focus()
      if (y > bottom && editor.isEditable) {
        const last = doc.lastChild
        if (last?.type.name !== 'paragraph' || last.content.size > 0) tr.insert(doc.content.size, schema.node('paragraph'))
        view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView())
        return
      }
      const found = view.posAtCoords({ left: Math.min(Math.max(x, left + 1), right - 1), top: y })
      if (found) view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(found.pos))))
    },
    onChange: (listener) => {
      editor.on('update', listener)
      return () => editor.off('update', listener)
    },
  }
}
