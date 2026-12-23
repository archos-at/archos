import type { Editor } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import { appendToTable, changeTable, setWidths, widthsOf, type CellPlace } from './table-moves'
import type { SurfaceTables, TableSpot } from './table-surface'
import { showWidths } from './table-view'
import { movedBorder, sharesOf, type ColumnWidths } from './table-widths'

const NEAR_BORDER = 4
const STRIP_REACH = 20
const NARROWEST = 48

interface ShownTable {
  readonly at: number
  readonly node: PageNode
  readonly wrapper: HTMLElement
  readonly element: HTMLTableElement
}

function tablesIn(doc: PageNode): number[] {
  const found: number[] = []
  doc.descendants((node, at) => {
    if (node.type.name === 'table') found.push(at)
    return node.type.name !== 'table' && !node.isTextblock
  })
  return found
}

function shownTable({ state, view }: Editor, at: number): ShownTable | null {
  const node = state.doc.nodeAt(at)
  const wrapper = node?.type.name === 'table' ? view.nodeDOM(at) : null
  const element = wrapper instanceof HTMLElement ? wrapper.querySelector('table') : null
  return node && wrapper instanceof HTMLElement && element ? { at, node, wrapper, element } : null
}

function bordersOf({ view }: Editor, { at, node, element }: ShownTable): number[] {
  const { map, width, height } = TableMap.get(node)
  let border = element.getBoundingClientRect().left
  return Array.from({ length: width }, (_, column) => {
    for (let row = 0; row < height; row += 1) {
      const index = row * width + column
      const cell = map[index] ?? 0
      if (column < width - 1 && map[index + 1] === cell) continue
      const shown = view.nodeDOM(at + 1 + cell)
      if (shown instanceof HTMLElement) border = shown.getBoundingClientRect().right
      break
    }
    return border
  })
}

function measuredWidths(editor: Editor, table: ShownTable): ColumnWidths {
  const borders = bordersOf(editor, table)
  return borders.map((border, column) => border - (column === 0 ? table.element.getBoundingClientRect().left : (borders[column - 1] ?? 0)))
}

const WIDER = 0.05

export function widenColumn(editor: Editor, { table: at, column, columns }: CellPlace, by: 1 | -1): void {
  const table = shownTable(editor, at)
  if (!table) return
  const widths = measuredWidths(editor, table)
  const isLast = column === columns - 1
  const distance = widths.reduce((total, width) => total + width, 0) * WIDER * by * (isLast ? -1 : 1)
  changeTable(editor, (tr) => setWidths(tr, at, sharesOf(movedBorder(widths, isLast ? column - 1 : column, distance, NARROWEST))))
}

export function surfaceTables(editor: Editor): SurfaceTables {
  let known: { readonly doc: PageNode; readonly tables: readonly number[] } | null = null
  const tables = (): readonly number[] => {
    const { doc } = editor.state
    if (known?.doc !== doc) known = { doc, tables: tablesIn(doc) }
    return known.tables
  }

  const spotOf = (table: ShownTable, borderAt: (borders: readonly number[]) => number): TableSpot => {
    const [outer, inner] = [table.wrapper.getBoundingClientRect(), table.element.getBoundingClientRect()]
    const left = Math.max(outer.left, inner.left)
    const right = Math.min(outer.right, inner.right)
    const borders = bordersOf(editor, table)
    const column = borderAt(borders)
    const x = borders[column]
    const isInside = x !== undefined && column < borders.length - 1 && x > left && x < right
    return { table: table.at, frame: { left, top: inner.top, width: right - left, height: inner.height }, foot: outer.bottom, border: isInside ? { column, x } : null }
  }

  return {
    spotAt: (x, y) => {
      for (const at of tables()) {
        const table = shownTable(editor, at)
        const outer = table?.wrapper.getBoundingClientRect()
        if (!table || !outer || outer.height === 0) continue
        if (x < outer.left - NEAR_BORDER || x > outer.right + STRIP_REACH || y < outer.top || y > outer.bottom + STRIP_REACH) continue
        const isBelow = y > table.element.getBoundingClientRect().bottom
        return spotOf(table, (borders) => (isBelow ? -1 : borders.findIndex((border) => Math.abs(border - x) <= NEAR_BORDER)))
      }
      return null
    },
    resize: (at, column) => {
      const table = shownTable(editor, at)
      const before = table && measuredWidths(editor, table)
      if (!table || !before || !sharesOf(before)) return null
      const putBack = (): void => showWidths(table.element, widthsOf(table.node))
      let widths = before
      return {
        by: (distance) => {
          widths = movedBorder(before, column, distance, NARROWEST)
          showWidths(table.element, widths)
          return spotOf(table, () => column)
        },
        keep: () => {
          putBack()
          if (widths !== before) changeTable(editor, (tr) => setWidths(tr, at, sharesOf(widths)))
        },
        cancel: putBack,
      }
    },
    append: (at, what) => appendToTable(editor, at, what),
    onChange: (listener) => {
      editor.on('update', listener)
      return () => editor.off('update', listener)
    },
  }
}
