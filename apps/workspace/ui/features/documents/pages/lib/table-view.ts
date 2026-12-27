import type { Node as PageNode } from '@tiptap/pm/model'
import type { NodeView, ViewMutationRecord } from '@tiptap/pm/view'
import { widthsOf } from './table-moves'
import { percentOf, roomFor, type ColumnWidths } from './table-widths'

export function showWidths(table: HTMLTableElement, widths: ColumnWidths | null): void {
  const columns = (widths ? percentOf(widths) : []).map((width) => {
    const column = document.createElement('col')
    column.style.width = width
    return column
  })
  table.querySelector('colgroup')?.replaceChildren(...columns)
  table.style.tableLayout = widths ? 'fixed' : ''
  table.style.minWidth = widths ? roomFor(widths) : ''
}

export class PageTableView implements NodeView {
  readonly dom = document.createElement('div')
  readonly contentDOM: HTMLElement
  private readonly table: HTMLTableElement
  private shown = String(null)

  constructor(private node: PageNode) {
    this.dom.className = 'tableWrapper'
    this.table = this.dom.appendChild(document.createElement('table'))
    this.table.append(document.createElement('colgroup'))
    this.contentDOM = this.table.appendChild(document.createElement('tbody'))
    this.show()
  }

  update(node: PageNode): boolean {
    if (!node.sameMarkup(this.node)) return false
    this.node = node
    this.show()
    return true
  }

  private show(): void {
    const widths = widthsOf(this.node)
    const shown = String(widths)
    if (shown !== this.shown) showWidths(this.table, widths)
    this.shown = shown
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target)
  }
}
