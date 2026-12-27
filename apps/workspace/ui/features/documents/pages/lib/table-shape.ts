import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'

const isTable = (node: PageNode): boolean => node.type.name === 'table'
const typeInRow = (table: PageNode, row: number) => table.type.schema.nodes[row === 0 ? 'tableHeader' : 'tableCell']!
const isUneven = (table: PageNode): boolean => {
  const { width } = TableMap.get(table)
  return table.children.some((row) => row.childCount !== width || row.children.some(({ attrs }) => attrs.colspan > 1 || attrs.rowspan > 1))
}

function alignmentsOf(rows: readonly (readonly (PageNode | null)[])[]): unknown[] {
  return (rows[0] ?? []).map((head, column) => {
    const [first, ...others] = rows.slice(1).flatMap((row) => (row[column] && row[column].textContent !== '' ? [row[column].attrs.align as unknown] : []))
    return first && others.every((align) => align === first) ? first : (head?.attrs.align ?? null)
  })
}

export function plainTable(table: PageNode): PageNode {
  const { map, width, height } = TableMap.get(table)
  const taken = new Set<number>()
  const rows = Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, column) => {
      const at = map[row * width + column]
      if (!at || taken.has(at)) return null
      taken.add(at)
      return table.nodeAt(at)
    })
  )
  const alignments = alignmentsOf(rows)
  const { tableRow, paragraph } = table.type.schema.nodes
  return table.copy(
    Fragment.from(
      rows.map((cells, row) =>
        tableRow!.create(
          null,
          cells.map((cell, column) =>
            typeInRow(table, row).create({ align: alignments[column], colwidth: cell?.attrs.colspan === 1 ? cell.attrs.colwidth : null }, cell?.content ?? paragraph!.create())
          )
        )
      )
    )
  )
}

function putInShape(tr: Transaction, at: number, table: PageNode): void {
  if (isUneven(table)) {
    tr.replaceWith(at, at + table.nodeSize, plainTable(table))
    return
  }
  table.forEach((row, rowAt, index) => {
    const type = typeInRow(table, index)
    let column = 0
    row.forEach((cell, cellAt) => {
      const align: unknown = table.firstChild?.maybeChild(column)?.attrs.align ?? null
      if (cell.type !== type || cell.attrs.align !== align) tr.setNodeMarkup(at + 1 + rowAt + 1 + cellAt, type, { ...cell.attrs, align })
      column += 1
    })
  })
}

export function tablesIn(doc: PageNode): { at: number; table: PageNode }[] {
  const found: { at: number; table: PageNode }[] = []
  doc.descendants((node, at) => {
    if (isTable(node)) found.push({ at, table: node })
    return !isTable(node) && !node.isTextblock
  })
  return found
}

export function tableShape(): Plugin {
  const inShape = new WeakSet<PageNode>()
  return new Plugin({
    appendTransaction: (transactions, _before, { doc, tr }) => {
      if (!transactions.some(({ docChanged }) => docChanged)) return null
      for (const { at, table } of tablesIn(doc).reverse()) {
        if (inShape.has(table)) continue
        const steps = tr.steps.length
        putInShape(tr, at, table)
        if (tr.steps.length === steps) inShape.add(table)
      }
      return tr.docChanged ? tr : null
    },
  })
}
