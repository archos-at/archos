import { Node, mergeAttributes, wrappingInputRule, type Extensions } from '@tiptap/core'
import Blockquote from '@tiptap/extension-blockquote'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import type { DOMOutputSpec } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { cellContentOf } from './cell-lines'
import { CITATION, NO_CITATION, citationOfElement } from './page-citations'
import { widthsOf } from './table-moves'
import { tableShape } from './table-shape'
import { PageTableView } from './table-view'
import { percentOf } from './table-widths'
import { withWholeBlockRules } from './whole-block-rules'
import { TYPED_MARKS } from './typed-marks'

const DATA = 'data-page-element'

const stored = (element: HTMLElement, name: string, fallback: unknown): unknown => {
  const value = element.getAttribute(`data-${name}`)
  return value === null ? fallback : JSON.parse(value)
}
const storedIn = (element: HTMLElement, names: object): Record<string, unknown> => Object.fromEntries(Object.entries(names).map(([name, fallback]) => [name, stored(element, name, fallback)]))

const attributesOf = (names: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(names).map(([name, fallback]) => [
      name,
      {
        default: fallback,
        parseHTML: (element: HTMLElement) => stored(element, name, fallback),
        renderHTML: (attributes: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(attributes[name] ?? null) }),
      },
    ])
  )

const whole = (href: string): string => (typeof window === 'undefined' ? href : new URL(href, window.location.origin).href)

function wordsFor({ href, label, value }: Record<string, unknown>): DOMOutputSpec[] {
  if (href && label) return [['a', { href: whole(String(href)) }, String(label)]]
  const words = String(label ?? value ?? '')
  return words === '' ? [] : [['span', words]]
}

function element(name: string, tag: 'div' | 'span', attributes: Record<string, unknown>, more: Parameters<typeof Node.create>[0] = {}) {
  const holds = 'content' in more
  return Node.create({
    name,
    ...(tag === 'span' ? { group: 'inline', inline: true } : { group: 'block' }),
    ...(holds ? { defining: true } : { atom: true }),
    addAttributes: () => attributesOf(attributes),
    parseHTML: () => [{ tag: `${tag}[${DATA}="${name}"]` }],
    renderHTML: ({ node, HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes, { [DATA]: name }), ...(holds ? [0 as const] : wordsFor(node.attrs))],
    ...more,
  })
}

export const Callout = element('callout', 'div', { tone: 'note', icon: null }, { content: 'block+' })
export const Toggle = element('toggle', 'div', { level: null }, { content: 'toggleSummary block+' })
export const ToggleSummary = element('toggleSummary', 'div', {}, { content: 'inline*', group: '', selectable: false })
export const Columns = element('columns', 'div', {}, { content: 'column{2,4}', isolating: true })
export const Column = element('column', 'div', {}, { content: 'block+', group: '', isolating: true, selectable: false })
export const OfficeBlock = element('officeBlock', 'div', { kind: '', label: '', attributes: null }, { content: 'block+', isolating: true })
export const PageCardNode = element('pageCard', 'div', { href: '', label: '' })
export const FileCardNode = element('fileCard', 'div', { href: '', label: '' })
export const Contents = element('contents', 'div', {})
export const OpenPoints = element('openPoints', 'div', { project: '', label: '' })
export const Source = element('source', 'div', { value: '' })

const withText = (attribute: string) => ({
  renderText: ({ node }: { node: { attrs: Record<string, unknown> } }) => String(node.attrs[attribute] ?? ''),
})
export const DocumentLink = element('documentLink', 'span', { href: '', label: '' }, withText('label'))
export const Person = element('person', 'span', { user: '', label: '' }, { renderText: ({ node }) => `@${String(node.attrs.label)}` })
const spokenCitation = ({ label }: Record<string, unknown>): string => ` [${String(label)}]`
export const Citation = element(CITATION, 'span', { ...NO_CITATION }, { renderText: ({ node }) => spokenCitation(node.attrs) }).extend({
  parseHTML() {
    return (this.parent?.() ?? []).map((rule) => ({ ...rule, getAttrs: (found) => (citationOfElement({ attrs: storedIn(found, NO_CITATION) }) ? null : false) }))
  },
})
export const InlineMath = element('inlineMath', 'span', { value: '' }, withText('value'))
export const RawInline = element('rawInline', 'span', { value: '' }, withText('value'))

const oneCell = (tag: 'td' | 'th') => ({ content: 'paragraph', parseHTML: () => [{ tag, getContent: cellContentOf }] })

const QUOTE_TYPED = /^\s*["|]\s$/

export const PageQuote = Blockquote.extend({
  addInputRules() {
    return [wrappingInputRule({ find: QUOTE_TYPED, type: this.type })]
  },
})
export const PageCode = Code.extend({ excludes: '' })
export const PageCodeBlock = CodeBlock.extend({
  addAttributes() {
    return { ...this.parent?.(), meta: { default: null, rendered: false } }
  },
})
export const PageTable = Table.extend({
  renderHTML({ node, HTMLAttributes }) {
    const widths = widthsOf(node)
    const columns = widths ? [['colgroup', ...percentOf(widths).map((width) => ['col', { style: `width: ${width}` }])]] : []
    return ['table', HTMLAttributes, ...columns, ['tbody', 0]]
  },
  addProseMirrorPlugins() {
    return [tableShape(), ...(this.parent?.() ?? [])]
  },
}).configure({ resizable: false, allowTableNodeSelection: true, View: PageTableView })
export const PageTableHeader = TableHeader.extend(oneCell('th'))
export const PageTableCell = TableCell.extend(oneCell('td'))
export const PageImage = withWholeBlockRules(Image).configure({ inline: false, allowBase64: false })
export const PageTaskList = TaskList
export const PageTaskItem = TaskItem.configure({ nested: true })

export const pageStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => (extension.name === 'horizontalRule' ? withWholeBlockRules(extension) : extension))
  },
}).configure({
  bold: false,
  italic: false,
  strike: false,
  blockquote: false,
  code: false,
  codeBlock: false,
  underline: false,
  link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
  heading: { levels: [1, 2, 3, 4, 5, 6] },
  trailingNode: false,
})

export const PAGE_SCHEMA: Extensions = [
  pageStarterKit,
  ...TYPED_MARKS,
  PageQuote,
  PageCode,
  PageCodeBlock,
  PageTaskList,
  PageTaskItem,
  PageTable,
  TableRow,
  PageTableHeader,
  PageTableCell,
  PageImage,
  Callout,
  Toggle,
  ToggleSummary,
  Columns,
  Column,
  OfficeBlock,
  PageCardNode,
  FileCardNode,
  Contents,
  OpenPoints,
  Source,
  DocumentLink,
  Person,
  Citation,
  InlineMath,
  RawInline,
]
