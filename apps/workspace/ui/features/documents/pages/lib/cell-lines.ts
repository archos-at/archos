import { DOMParser, Fragment, type Node as PageNode, type Schema } from '@tiptap/pm/model'
import { formulaIn, innerSource } from './inner-source'

type Line = readonly PageNode[]

export interface CellContent {
  readonly words: Fragment
  readonly pictures: readonly PageNode[]
}

const POINT = '•'
const BOX = { open: '☐', done: '☑' }
const UNDER = '\u00a0\u00a0\u00a0'
export const BETWEEN_CELLS = ' · '

const isBreak = (node: PageNode | undefined): boolean => node?.type.name === 'hardBreak'
const isBlank = (line: Line): boolean => line.every((node) => isBreak(node) || (node.isText && node.text?.trim() === ''))

function withoutEdgeBreaks(line: Line): Line {
  let [from, to] = [0, line.length]
  while (from < to && isBreak(line[from])) from += 1
  while (to > from && isBreak(line[to - 1])) to -= 1
  return line.slice(from, to)
}

const writtenLines = (schema: Schema, text: string): Line[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => [schema.text(line)])

const between = (lines: readonly Line[], separator: () => PageNode): Line => lines.flatMap((line, at) => (at === 0 ? line : [separator(), ...line]))

function markOf(list: PageNode, at: number): string {
  if (list.type.name === 'orderedList') return `${Number(list.attrs.start ?? 1) + at}.`
  if (list.type.name === 'taskList') return list.child(at).attrs.checked ? BOX.done : BOX.open
  return POINT
}

function listLines(list: PageNode): Line[] {
  const { schema } = list.type
  return list.children.flatMap((item, at) => {
    const [first = [], ...others] = item.children.flatMap(linesOf)
    return [[schema.text(`${markOf(list, at)} `), ...first], ...others.map((line) => [schema.text(UNDER), ...line])]
  })
}

function linesOf(node: PageNode): Line[] {
  const { schema } = node.type
  switch (node.type.name) {
    case 'codeBlock':
      return writtenLines(schema, node.textContent)
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return listLines(node)
    case 'tableRow':
      return [between(node.children.map((cell) => cell.children.flatMap(linesOf).flat()).filter((words) => words.length > 0), () => schema.text(BETWEEN_CELLS))]
    case 'pageCard':
    case 'fileCard':
      return node.attrs.href ? [[schema.node('documentLink', node.attrs)]] : writtenLines(schema, String(node.attrs.label))
    case 'openPoints':
      return writtenLines(schema, String(node.attrs.label))
    case 'officeBlock':
      return [...writtenLines(schema, String(node.attrs.label)), ...node.children.flatMap(linesOf)]
    case 'source': {
      const value = String(node.attrs.value)
      const formula = formulaIn(value)
      return formula === null ? writtenLines(schema, innerSource(value)) : [[schema.node('inlineMath', { value: formula.replace(/\s*\n\s*/g, ' ') })]]
    }
    default:
      return node.isTextblock ? [node.children] : node.children.flatMap(linesOf)
  }
}

function picturesIn(content: Fragment): PageNode[] {
  const found: PageNode[] = []
  content.descendants((node) => {
    if (node.type.name === 'image') found.push(node)
    return !node.isTextblock
  })
  return found
}

export function inOneCell(content: Fragment, schema: Schema): CellContent {
  const lines = (content.firstChild?.isInline ? [content.content] : content.content.flatMap(linesOf)).map(withoutEdgeBreaks)
  const written = lines.length > 1 ? lines.filter((line) => !isBlank(line)) : lines
  return { words: Fragment.from(between(written, () => schema.node('hardBreak'))), pictures: picturesIn(content) }
}

const isOurs = (element: HTMLElement): boolean => {
  let top: Element = element
  while (top.parentElement) top = top.parentElement
  return top.querySelector('[data-pm-slice]') !== null
}

export function cellContentOf(element: globalThis.Node, schema: Schema): Fragment {
  const inside = DOMParser.fromSchema(schema).parse(element, { preserveWhitespace: element instanceof HTMLElement && isOurs(element) })
  const { words } = inOneCell(inside.content, schema)
  return Fragment.from(schema.node('paragraph', null, isBlank(words.content) ? [] : words))
}
