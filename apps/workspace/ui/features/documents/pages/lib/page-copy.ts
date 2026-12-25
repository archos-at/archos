import { getTextSerializersFromSchema } from '@tiptap/core'
import type { Fragment, Node as PageNode, Slice } from '@tiptap/pm/model'
import { innerSource } from './inner-source'

const BETWEEN_BLOCKS = '\n\n'

const attr = (node: PageNode, name: string): string => String(node.attrs[name] ?? '')

function wordsOf(line: PageNode): string {
  const written = getTextSerializersFromSchema(line.type.schema)
  let words = ''
  line.forEach((node, pos, index) => {
    words += node.isText ? node.text : (written[node.type.name]?.({ node, pos, parent: line, index, range: { from: 0, to: line.content.size } }) ?? '')
  })
  return words
}

const cellWords = (cell: PageNode): string => cell.children.map(wordsOf).join(' ').replace(/\s+/g, ' ').trim()
const tableText = (rows: readonly PageNode[]): string => rows.map((row) => row.children.map(cellWords).join('\t')).join('\n')

function markOf(list: PageNode, at: number): string {
  if (list.type.name === 'orderedList') return `${Number(list.attrs.start ?? 1) + at}. `
  if (list.type.name === 'taskList') return list.child(at).attrs.checked ? '[x] ' : '[ ] '
  return '- '
}

const listText = (list: PageNode): string =>
  list.children
    .map((item, at) => {
      const mark = markOf(list, at)
      return `${mark}${textOf(item.content, '\n').replace(/\n(?!\n)/g, `\n${' '.repeat(mark.length)}`)}`
    })
    .join('\n')

function blockText(node: PageNode): string {
  switch (node.type.name) {
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return listText(node)
    case 'table':
      return tableText(node.children)
    case 'horizontalRule':
      return '---'
    case 'image':
      return attr(node, 'alt')
    case 'source':
      return innerSource(attr(node, 'value'))
    case 'pageCard':
    case 'fileCard':
    case 'openPoints':
      return attr(node, 'label')
    case 'callout':
      return [attr(node, 'icon'), textOf(node.content)].filter(Boolean).join(' ')
    case 'officeBlock':
      return [attr(node, 'label'), textOf(node.content)].filter(Boolean).join(BETWEEN_BLOCKS)
    default:
      return node.isTextblock ? wordsOf(node) : textOf(node.content)
  }
}

const textOf = (content: Fragment, between = BETWEEN_BLOCKS): string =>
  content.content
    .map(blockText)
    .filter((text) => text.trim() !== '')
    .join(between)

function lineInside({ content, openStart, openEnd }: Slice): PageNode | null {
  let [inside, open] = [content, Math.min(openStart, openEnd)]
  while (open > 0 && inside.childCount === 1 && inside.firstChild) {
    if (inside.firstChild.isTextblock) return inside.firstChild
    inside = inside.firstChild.content
    open -= 1
  }
  return null
}

export function copiedText(slice: Slice): string {
  const line = lineInside(slice)
  if (line) return wordsOf(line)
  const isRows = slice.content.content.every(({ type }) => type.spec.tableRole === 'row')
  return isRows ? tableText(slice.content.content) : textOf(slice.content)
}
