import { Node, mergeAttributes, wrappingInputRule, type Extensions } from '@tiptap/core'
import Blockquote from '@tiptap/extension-blockquote'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { widthsOf } from './table-moves'
import { PageTableView } from './table-view'
import { percentOf } from './table-widths'

const DATA = 'data-page-element'

const attributesOf = (names: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(names).map(([name, fallback]) => [
      name,
      {
        default: fallback,
        parseHTML: (element: HTMLElement) => {
          const stored = element.getAttribute(`data-${name}`)
          return stored === null ? fallback : JSON.parse(stored)
        },
        renderHTML: (attributes: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(attributes[name] ?? null) }),
      },
    ])
  )

function element(name: string, tag: 'div' | 'span', attributes: Record<string, unknown>, more: Parameters<typeof Node.create>[0] = {}) {
  const holds = 'content' in more
  return Node.create({
    name,
    ...(tag === 'span' ? { group: 'inline', inline: true } : { group: 'block' }),
    ...(holds ? { defining: true } : { atom: true }),
    addAttributes: () => attributesOf(attributes),
    parseHTML: () => [{ tag: `${tag}[${DATA}="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes, { [DATA]: name }), ...(holds ? [0 as const] : [])],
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
export const InlineMath = element('inlineMath', 'span', { value: '' }, withText('value'))
export const RawInline = element('rawInline', 'span', { value: '' }, withText('value'))

const ONE_LINE = { content: 'paragraph' }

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
}).configure({ resizable: false, allowTableNodeSelection: true, View: PageTableView })
export const PageTableHeader = TableHeader.extend(ONE_LINE)
export const PageTableCell = TableCell.extend(ONE_LINE)
export const PageImage = Image.configure({ inline: false, allowBase64: false })
export const PageTaskList = TaskList
export const PageTaskItem = TaskItem.configure({ nested: true })

export const pageStarterKit = StarterKit.configure({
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
  InlineMath,
  RawInline,
]
