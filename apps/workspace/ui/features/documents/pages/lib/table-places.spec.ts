import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'
import { cellAt } from './table-moves'
import { surfaceTables, widenColumn } from './table-places'

const PAGE = { left: 100, top: 50, width: 400 }
const ROW = 30
const TABLE = '| Bauteil | U-Wert |\n| - | - |\n| Dach | 0,15 |'
const row = (...lengths: number[]): string => `| ${lengths.map((length) => '-'.repeat(length)).join(' | ')} |`

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  return editor
}
const written = (page: Editor): string => new PageText().write(page.state.doc).trimEnd()
const columnsOf = (table: Element): number[] => {
  const drawn = Array.from(table.querySelectorAll('col'), ({ style }) => (Number.parseFloat(style.width) / 100) * PAGE.width)
  const count = table.querySelector('tr')?.children.length ?? 1
  return drawn.length > 0 ? drawn : Array.from({ length: count }, () => PAGE.width / count)
}

function boxOf(element: Element): DOMRect {
  const table = element.closest('.tableWrapper')?.querySelector('table')
  if (!table) return new DOMRect()
  const rows = Array.from(table.querySelectorAll('tr'))
  if (!element.matches('td, th')) return new DOMRect(PAGE.left, PAGE.top, PAGE.width, rows.length * ROW)
  const column = Array.from(element.parentElement?.children ?? []).indexOf(element)
  const widths = columnsOf(table)
  const before = widths.slice(0, column).reduce((total, width) => total + width, 0)
  return new DOMRect(PAGE.left + before, PAGE.top + rows.findIndex((one) => one === element.parentElement) * ROW, widths[column], ROW)
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return boxOf(this)
  })
})
afterEach(() => {
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
  vi.restoreAllMocks()
})

describe('where the mouse is on a table', () => {
  it('finds the border between two columns, but not the outer ones', () => {
    const tables = surfaceTables(open(`Davor\n\n${TABLE}`))
    expect(tables.spotAt(302, 60)).toEqual({ table: 7, frame: { left: 100, top: 50, width: 400, height: 60 }, foot: 110, border: { column: 0, x: 300 } })
    expect(tables.spotAt(200, 60)?.border).toBeNull()
    expect(tables.spotAt(499, 60)?.border).toBeNull()
  })

  it('reaches over the edges as far as what is shown there, and no further', () => {
    const tables = surfaceTables(open(TABLE))
    expect(tables.spotAt(515, 60)).not.toBeNull()
    expect(tables.spotAt(300, 125)?.border).toBeNull()
    expect(tables.spotAt(530, 60)).toBeNull()
    expect(tables.spotAt(300, 140)).toBeNull()
  })
})

describe('a dragged border', () => {
  it('is saved in the table once it is let go', () => {
    const page = open(TABLE)
    const changed = vi.fn()
    page.on('update', changed)
    const resize = surfaceTables(page).resize(0, 0)
    expect(resize?.by(40)?.border).toEqual({ column: 0, x: 340 })
    expect(resize?.by(80)?.border).toEqual({ column: 0, x: 380 })
    expect(changed).not.toHaveBeenCalled()
    resize?.keep()
    expect(changed).toHaveBeenCalledOnce()
    expect(written(page)).toBe(`| Bauteil | U-Wert |\n${row(70, 30)}\n| Dach | 0,15 |`)
  })

  it('leaves no trace when it is taken back or never moved', () => {
    const page = open(TABLE)
    const tables = surfaceTables(page)
    const taken = tables.resize(0, 0)
    taken?.by(80)
    taken?.cancel()
    tables.resize(0, 0)?.keep()
    expect(written(page)).toBe(TABLE)
    expect(page.view.dom.querySelector('col')).toBeNull()
  })
})

describe('a column made wider from the menu', () => {
  it.each([
    ['first', 'Bauteil', 1, row(55, 45)],
    ['first', 'Bauteil', -1, row(45, 55)],
    ['last', 'U-Wert', 1, row(45, 55)],
  ] as const)('takes the width from its neighbour: the %s one, %s by %d', (_place, text, by, expected) => {
    const page = open(TABLE)
    page.state.doc.descendants((node, at) => {
      if (node.text === text) page.commands.setTextSelection(at + 1)
    })
    const place = cellAt(page.state)
    if (place) widenColumn(page, place, by)
    expect(written(page).split('\n')[1]).toBe(expected)
  })
})
