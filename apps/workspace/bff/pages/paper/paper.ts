import type { AlignType, Definition, Heading, List, ListItem, Nodes, PhrasingContent, RootContent, Table } from 'mdast'
import type { TextDirective } from 'mdast-util-directive'
import { DIRECTIVE_MARKERS, ENERGY_CLASS_DIRECTIVE, PLACE_DIRECTIVE, PROJECT_DIRECTIVE, isDirectiveMarker } from '@/lib/text/answer-directives'
import {
  CALLOUT_DIRECTIVE,
  COLUMNS_DIRECTIVE,
  COLUMN_DIRECTIVE,
  CONTENTS_DIRECTIVE,
  FILE_CARD_DIRECTIVE,
  OPEN_POINTS_DIRECTIVE,
  PERSON_DIRECTIVE,
  TOGGLE_DIRECTIVE,
  calloutTone,
  isCardDirective,
  toggleLevel,
  type CalloutTone,
} from '@/lib/text/page-directives'
import { CITE_DIRECTIVE, citationOf, type PageCitation } from '@/lib/text/page-citations'
import { widthsWritten } from '@/lib/text/markdown-table'
import { pageTree } from '@/lib/text/page-tree'
import { pageIconIn } from '../page-icon'
import { documentsNamedIn } from '../page-text'
import { CitedPlaces, type SourceOnPaper } from './cited'
import { INK, SHEET, SMALL, TEXT, TINY } from './look'
import { ALL_EDGES, PictureParts, TAB, gap, grid, inset, line, within, words, type Frame, type LineLook, type Look, type Picture } from './parts'
import { SIGNS, toneSign } from './signs'

export interface NamedDocument {
  readonly title: string
  readonly icon: string | null
  readonly isFile: boolean
}

export interface OpenPoint {
  readonly text: string
  readonly who: string | null
  readonly due: string | null
}

export interface PaperWords {
  readonly untitled: string
  readonly file: string
  readonly gone: string
  readonly awaited: string
  readonly inside: string
  readonly sources: string
  readonly diagram: string
  readonly openPoints: string
  readonly noOpenPoints: string
  readonly openPointsFailed: string
}

export interface PageOnPaper {
  readonly title: string
  readonly icon: string | null
  readonly markdown: string
  readonly named: ReadonlyMap<string, NamedDocument>
  readonly inside: readonly NamedDocument[]
  readonly pictures: ReadonlyMap<string, Picture>
  /** By project; null where they could not be read. */
  readonly openPoints: ReadonlyMap<string, readonly OpenPoint[] | null>
  /** By `citationKey`. */
  readonly sources: ReadonlyMap<string, SourceOnPaper>
  readonly words: PaperWords
}

const PICTURE_OF_DOCUMENT = /^\/api\/documents\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/file$/i
const HEADING_LOOKS = [
  { size: 24, before: 32, after: 8 },
  { size: 20, before: 28, after: 8 },
  { size: 16, before: 20, after: 4 },
] as const
const SMALL_HEADING = { size: SMALL, before: 16, after: 4 } as const
const PARAGRAPH = { before: 6, after: 6 } as const
const ITEM = { before: 3, after: 3 } as const
const ITEM_INSET = 24
const BULLET = '•'
const TALLEST_PICTURE = 640
const ALERT_TONES: Readonly<Record<string, CalloutTone>> = { NOTE: 'note', TIP: 'tip', WARNING: 'warning', CAUTION: 'warning', IMPORTANT: 'important' }
const ALERT = /^\[!(NOTE|TIP|WARNING|CAUTION|IMPORTANT)\][ \t]*(?:\n|$)/
const EMPTY_BOX = /^\[([ xX])\]$/
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g
const DRAWN_FENCES: Readonly<Record<string, 'told' | 'named'>> = { mermaid: 'told', excalidraw: 'named', html: 'named' }

const documentPictured = (url: string): string | null => PICTURE_OF_DOCUMENT.exec(url)?.[1]?.toLowerCase() ?? null

const eachIn = (node: Nodes): Nodes[] => [node, ...('children' in node ? node.children.flatMap(eachIn) : [])]

export const picturesOn = (markdown: string): string[] => [
  ...new Set(eachIn(pageTree(markdown).tree).flatMap((node) => (node.type === 'image' ? (documentPictured(node.url) ?? []) : []))),
]

export const openPointsOn = (markdown: string): string[] => [
  ...new Set(eachIn(pageTree(markdown).tree).flatMap((node) => (node.type === 'leafDirective' && node.name === OPEN_POINTS_DIRECTIVE ? (node.attributes?.project ?? []) : []))),
]

const isLabel = (node: Nodes | undefined): boolean => node?.type === 'paragraph' && Boolean((node.data as { directiveLabel?: boolean } | undefined)?.directiveLabel)

const withFace = (look: Look, face: 'medium' | 'mono'): Look => ({ ...look, face: look.face === 'mono' ? 'mono' : face })

class Paper {
  private readonly parts = new PictureParts()
  private readonly cited: CitedPlaces
  private readonly definitions: ReadonlyMap<string, Definition>
  private readonly tree: ReturnType<typeof pageTree>['tree']
  private readonly source: string

  constructor(private readonly page: PageOnPaper) {
    const { source, tree } = pageTree(page.markdown)
    this.source = source
    this.tree = tree
    this.cited = new CitedPlaces(page.sources)
    this.definitions = new Map(tree.children.flatMap((node) => (node.type === 'definition' ? [[node.identifier, node] as const] : [])).reverse())
  }

  wordFile(): Uint8Array {
    const { title, icon, inside, words: said } = this.page
    const frame = within(SHEET.width - 2 * SHEET.side)
    const head = [
      icon ? line(words(icon, { size: 48 }), { size: 40, after: 8 }) : '',
      line(words(title || said.untitled, { face: 'medium', size: 30, ink: title ? INK.text : INK.muted }), { size: 26, after: 16 }),
    ]
    const rest = inside.length > 0 ? [gap(24), line(words(said.inside, { size: TINY, ink: INK.muted }), { size: TINY, after: 4 }), ...inside.map((one) => this.pageRow(one, frame))] : []
    const text = this.blocks(this.tree.children, frame)
    return this.parts.wordFile([...head, text, this.cited.list(said.sources, this.parts, frame), ...rest].join(''))
  }

  private blocks(nodes: readonly RootContent[], frame: Frame): string {
    return nodes.map((node) => this.block(node, frame)).join('')
  }

  private writtenAs({ position }: Nodes): string {
    return this.source.slice(position?.start.offset ?? 0, position?.end.offset ?? 0)
  }

  private plain(node: Nodes): string {
    if (node.type === 'break') return ' '
    if (node.type === 'html' || this.citationIn(node)) return ''
    if (node.type === 'textDirective' && node.name !== PERSON_DIRECTIVE) return this.markerWords(node)
    if ('value' in node) return node.value
    return 'children' in node ? node.children.map((child) => this.plain(child)).join('') : ''
  }

  private markerWords(node: TextDirective): string {
    const label = node.children.map((child) => this.plain(child)).join('')
    if (isDirectiveMarker(node.name) && !label) return `(${DIRECTIVE_MARKERS[node.name]})`
    if (label && [PROJECT_DIRECTIVE, ENERGY_CLASS_DIRECTIVE, PLACE_DIRECTIVE].includes(node.name)) return label
    return this.writtenAs(node)
  }

  private inline(nodes: readonly PhrasingContent[], look: Look = {}): string {
    return nodes
      .map((node, at) => {
        const citation = this.citationIn(node)
        if (citation) return words(`${this.citationIn(nodes[at - 1]) ? ', ' : ''}${this.cited.numberOf(citation)}`, { ...look, raised: true })
        const isBeforeCitation = node.type === 'text' && this.citationIn(nodes[at + 1]) !== null
        return this.run(isBeforeCitation ? { ...node, value: node.value.trimEnd() } : node, look)
      })
      .join('')
  }

  private citationIn(node: Nodes | undefined): PageCitation | null {
    if (node?.type !== 'textDirective' || node.name !== CITE_DIRECTIVE) return null
    return citationOf(node.children.map((child) => this.plain(child)).join(''), node.attributes ?? {})
  }

  private run(node: PhrasingContent, look: Look): string {
    switch (node.type) {
      case 'text':
        return words(node.value.replace(/\n/g, ' '), look)
      case 'strong':
        return this.inline(node.children, withFace(look, 'medium'))
      case 'emphasis':
        return this.inline(node.children, { ...look, italic: true })
      case 'delete':
        return this.inline(node.children, { ...look, struck: true })
      case 'inlineCode':
      case 'inlineMath':
        return words(node.value.replace(/\n/g, ' '), { ...withFace(look, 'mono'), size: (look.size ?? TEXT) * 0.85, fill: INK.desk })
      case 'break':
        return words('\n', look)
      case 'link':
        return this.linked(node.url, node.children, look)
      case 'linkReference': {
        const target = this.definitions.get(node.identifier)
        return target ? this.linked(target.url, node.children, look) : words(this.writtenAs(node), look)
      }
      case 'image':
        return this.pictured(node.url, 200) ?? words(node.alt || node.url, { ...look, underlined: true })
      case 'textDirective': {
        const label = node.children.map((child) => this.plain(child)).join('')
        return node.name === PERSON_DIRECTIVE && label ? words(`@${label}`, { ...withFace(look, 'medium'), fill: INK.desk }) : words(this.markerWords(node), look)
      }
      case 'html':
        return words(node.value.replace(HTML_COMMENT, ''), { ...look, face: 'mono', ink: INK.muted })
      default:
        return words(this.writtenAs(node), look)
    }
  }

  private linked(url: string, children: readonly PhrasingContent[], look: Look): string {
    const [id] = documentsNamedIn(url)
    if (!id) return this.inline(children, { ...look, underlined: true })
    const label = children.map((child) => this.plain(child)).join('')
    const named = this.page.named.get(id) ?? { title: label, icon: null, isFile: false }
    return this.signOf(named, look.size ?? TEXT) + words('\u00a0', look) + words(named.title || this.page.words.untitled, { ...look, underlined: true })
  }

  private signOf({ icon, isFile }: NamedDocument, size: number): string {
    if (icon) return words(icon, { size: size * 0.9 })
    return this.parts.sign(isFile ? SIGNS.file : SIGNS.page, size * 0.9)
  }

  private pictured(url: string, widest: number): string | null {
    const id = documentPictured(url)
    const picture = id ? this.page.pictures.get(id) : undefined
    if (!picture) return null
    const scale = Math.min(1, widest / picture.width, TALLEST_PICTURE / picture.height)
    return this.parts.picture({ bytes: picture.bytes, width: picture.width * scale, height: picture.height * scale })
  }

  private pageRow(named: NamedDocument, frame: Frame, isGone = false): string {
    const gone = isGone ? words(`   ${this.page.words.gone}`, { size: TINY, ink: INK.muted }) : ''
    return line(this.signOf(named, TEXT) + words('\u00a0\u00a0') + words(named.title || this.page.words.untitled, { face: 'medium', underlined: true }) + gone, { frame, before: 2, after: 2 })
  }

  private block(node: RootContent, frame: Frame): string {
    switch (node.type) {
      case 'heading':
        return this.heading(node, frame)
      case 'paragraph': {
        const [only] = node.children
        if (node.children.length === 1 && only?.type === 'image') return this.figure(only.url, only.alt ?? '', frame)
        return line(this.inline(node.children), { frame, ...PARAGRAPH })
      }
      case 'list':
        return this.list(node, frame)
      case 'blockquote':
        return this.quote(node.children, frame)
      case 'table':
        return this.table(node, frame)
      case 'code':
        return this.code(node.value, node.lang ?? '', frame)
      case 'math':
        return line(words(node.value, { face: 'mono', size: SMALL }), { frame, before: 10, after: 10, align: 'center' })
      case 'thematicBreak':
        return line('', { frame, size: 6, after: 14, ruled: true })
      case 'html': {
        const shown = node.value.replace(HTML_COMMENT, '').trim()
        return shown ? this.box(line(words(shown, { face: 'mono', size: TINY, ink: INK.muted })), frame) : ''
      }
      case 'containerDirective':
        return this.container(node.name, node.attributes ?? {}, node.children, frame)
      case 'leafDirective':
        return this.leaf(node.name, node.attributes ?? {}, this.plain(node).trim(), frame)
      case 'definition':
        return ''
      default:
        return line(words(this.plain(node)), { frame, ...PARAGRAPH })
    }
  }

  private heading({ depth, children }: Heading, frame: Frame): string {
    const { size, before, after } = HEADING_LOOKS[depth - 1] ?? SMALL_HEADING
    return line(this.inline(children, { face: 'medium', size }), { frame, size: size * 0.85, before, after, keepNext: true })
  }

  private figure(url: string, caption: string, frame: Frame): string {
    const picture = this.pictured(url, frame.width)
    if (!picture) return line(words(caption || url, { size: SMALL, underlined: true }), { frame, ...PARAGRAPH })
    const under = caption ? line(words(caption, { size: TINY, ink: INK.muted }), { frame, size: TINY, before: 4, after: 12 }) : ''
    return line(picture, { frame, before: 12, after: caption ? 0 : 12, keepNext: Boolean(caption) }) + under
  }

  private list(node: List, frame: Frame): string {
    return node.children.map((item, at) => this.item(item, node.ordered ? `${(node.start ?? 1) + at}.` : BULLET, frame)).join('')
  }

  private item(item: ListItem, mark: string, frame: Frame): string {
    const [first, ...rest] = item.children
    const box = first?.type === 'paragraph' ? EMPTY_BOX.exec(this.writtenAs(first).trim()) : null
    const ticked = box ? box[1] !== ' ' : item.checked
    const sign = typeof ticked === 'boolean' ? this.parts.sign(ticked ? SIGNS.ticked : SIGNS.unticked, 16) : words(mark)
    const look: LineLook = { frame, hanging: ITEM_INSET, ...ITEM }
    const text = first?.type === 'paragraph' && !box ? this.inline(first.children, ticked ? { ink: INK.muted, struck: true } : {}) : ''
    const under = first?.type === 'paragraph' ? rest : item.children
    return line(sign + TAB + text, look) + this.blocks(under, inset(frame, ITEM_INSET))
  }

  private box(content: string, frame: Frame, { fill = INK.desk as string | undefined, sign = '' }: { fill?: string; sign?: string } = {}): string {
    const signWidth = sign ? 38 : 0
    const cells = [
      ...(sign ? [{ content: line(sign, PARAGRAPH), width: signWidth, fill, inside: { top: 3, bottom: 9, left: 14 } }] : []),
      { content, width: frame.width - signWidth, fill, inside: { top: 3, bottom: 9, left: sign ? 0 : 14, right: 16 } },
    ]
    return gap(8) + grid(frame, [{ cells }]) + gap(8)
  }

  private quote(children: readonly RootContent[], frame: Frame): string {
    const [first, ...rest] = children
    const lead = first?.type === 'paragraph' && first.children[0]?.type === 'text' ? ALERT.exec(first.children[0].value) : null
    if (lead && first?.type === 'paragraph') {
      const [head, ...others] = first.children
      const value = head?.type === 'text' ? head.value.slice(lead[0].length) : ''
      const opening = { ...first, children: [{ type: 'text' as const, value }, ...others] }
      const hasWords = value !== '' || others.length > 0
      return this.callout(ALERT_TONES[lead[1] as string] as CalloutTone, null, hasWords ? [opening, ...rest] : rest, frame)
    }
    const content = this.blocks(children, within(frame.width - 17))
    return gap(4) + grid(frame, [{ cells: [{ content, width: frame.width, edges: { left: INK.quote }, inside: { left: 16 } }] }]) + gap(4)
  }

  private callout(tone: CalloutTone, icon: string | null, children: readonly RootContent[], frame: Frame): string {
    const sign = icon ? words(icon) : this.parts.sign(toneSign(tone), 16)
    return this.box(this.blocks(children, within(frame.width - 54)), frame, { sign })
  }

  private code(text: string, language: string, frame: Frame): string {
    const drawn = DRAWN_FENCES[language.toLowerCase()]
    const name = drawn ? line(words(this.page.words.diagram, { face: 'medium', size: SMALL }), { size: SMALL, before: 6, after: 6 }) : ''
    const told = drawn === 'named' ? '' : line(words(text.replace(/\t/g, '  '), { face: 'mono', size: 13 }), { size: 13, before: 6, after: 6 })
    return this.box(name + told, frame)
  }

  private table(node: Table, frame: Frame): string {
    const count = Math.max(...node.children.map(({ children }) => children.length))
    const shares = widthsWritten(this.writtenAs(node)) ?? Array.from({ length: count }, () => 100 / count)
    const whole = shares.reduce((sum, share) => sum + share, 0)
    const rows = node.children.map((row, at) => ({
      repeats: at === 0,
      cells: shares.map((share, column) => ({
        width: (frame.width * share) / whole,
        content: this.cell(row.children[column]?.children ?? [], node.align?.[column], at === 0),
        edges: ALL_EDGES(INK.line),
        inside: { top: 4, bottom: 8, left: 10, right: 10 },
        ...(at === 0 ? { fill: INK.desk } : {}),
      })),
    }))
    return gap(12) + grid(frame, rows) + gap(12)
  }

  private cell(children: readonly PhrasingContent[], align: AlignType | undefined, isHead: boolean): string {
    return line(this.inline(children, { size: SMALL, ...(isHead ? { face: 'medium' } : {}) }), { size: SMALL, align })
  }

  private container(name: string, { tone, icon, level }: Readonly<Record<string, string | null | undefined>>, children: readonly RootContent[], frame: Frame): string {
    const label = isLabel(children[0]) ? children[0] : undefined
    const body = label ? children.slice(1) : children
    const heading = name === TOGGLE_DIRECTIVE ? HEADING_LOOKS[(toggleLevel(level) ?? 0) - 1] : undefined
    const size = heading?.size ?? TEXT
    const labelled = label && 'children' in label ? this.inline(label.children as PhrasingContent[], { face: 'medium', size }) : ''
    if (name === CALLOUT_DIRECTIVE) return this.callout(calloutTone(tone), pageIconIn(icon), body, frame)
    if (name === COLUMNS_DIRECTIVE) return this.columns(body, frame)
    if (name === TOGGLE_DIRECTIVE) {
      const sign = this.parts.sign(SIGNS.open, 16)
      return line(sign + TAB + labelled, { frame, hanging: ITEM_INSET, ...PARAGRAPH, ...(heading ? { before: heading.before } : {}), size: heading ? size * 0.85 : size, keepNext: true }) + this.blocks(body, inset(frame, ITEM_INSET))
    }
    return (labelled ? line(labelled, { frame, ...PARAGRAPH, keepNext: true }) : '') + this.blocks(body, frame)
  }

  private columns(children: readonly RootContent[], frame: Frame): string {
    const columns = children.flatMap((child) => (child.type === 'containerDirective' && child.name === COLUMN_DIRECTIVE ? [child.children] : []))
    if (columns.length < 2) return this.blocks(children, frame)
    const width = (frame.width - ITEM_INSET * (columns.length - 1)) / columns.length
    const cells = columns.flatMap((column, at) => [...(at > 0 ? [{ content: gap(1), width: ITEM_INSET }] : []), { content: this.blocks(column, within(width)), width }])
    return gap(4) + grid(frame, [{ cells }]) + gap(4)
  }

  private leaf(name: string, { href, project }: Readonly<Record<string, string | null | undefined>>, label: string, frame: Frame): string {
    if (isCardDirective(name)) {
      if (!href) return name === FILE_CARD_DIRECTIVE && label ? this.awaitedFile(label, frame) : ''
      const [id = ''] = documentsNamedIn(href)
      const known = this.page.named.get(id)
      const named = known ?? { title: label, icon: null, isFile: name === FILE_CARD_DIRECTIVE }
      return name === FILE_CARD_DIRECTIVE ? this.fileCard(named.title || label, frame, !known) : this.pageRow(named, frame, !known)
    }
    if (name === CONTENTS_DIRECTIVE) return this.contents(frame)
    if (name === OPEN_POINTS_DIRECTIVE) return this.openPoints(project ?? '', label, frame)
    return label ? line(words(label), { frame, ...PARAGRAPH }) : ''
  }

  private titled(title: string, under: string): string {
    return line(words(title, { face: 'medium', size: SMALL }), { size: SMALL, before: 10 }) + line(words(under, { size: TINY, ink: INK.muted }), { size: TINY, after: 8 })
  }

  private awaitedFile(name: string, frame: Frame): string {
    const [sign, side] = [line(this.parts.sign(SIGNS.awaited, 20), { before: 10 }), 48]
    const { left, ...edges } = ALL_EDGES(INK.edge)
    const cells = [
      { content: sign, width: side, edges: { left, top: edges.top, bottom: edges.bottom }, isDashed: true, inside: { left: 16 } },
      { content: this.titled(name, this.page.words.awaited), width: frame.width - side, edges, isDashed: true, inside: { right: 16 } },
    ]
    return gap(8) + grid(frame, [{ cells }]) + gap(8)
  }

  private fileCard(title: string, frame: Frame, isGone: boolean): string {
    const { file, gone } = this.page.words
    const [edge, side] = [INK.line, 72]
    const sign = line(this.parts.sign(SIGNS.file, 24), { align: 'center', before: 8, after: 8 })
    const cells = [
      { content: sign, width: side, fill: INK.desk, edges: ALL_EDGES(edge) },
      { content: this.titled(title, isGone ? gone : file), width: frame.width - side, edges: ALL_EDGES(edge), inside: { left: 16, right: 16 } },
    ]
    return gap(8) + grid(frame, [{ cells }]) + gap(8)
  }

  private contents(frame: Frame): string {
    const headings = eachIn(this.tree)
      .flatMap((node) => {
        if (node.type === 'heading') return [{ depth: Number(node.depth), text: this.plain(node).trim() }]
        const depth = node.type === 'containerDirective' && node.name === TOGGLE_DIRECTIVE ? toggleLevel(node.attributes?.level) : null
        const label = node.type === 'containerDirective' ? node.children[0] : undefined
        return depth && label && isLabel(label) ? [{ depth, text: this.plain(label).trim() }] : []
      })
      .filter(({ text }) => text !== '')
    const top = Math.min(...headings.map(({ depth }) => depth))
    return headings.map(({ depth, text }) => line(words(text, { size: SMALL, ink: INK.muted }), { frame: inset(frame, 8 + 16 * Math.min(depth - top, 3)), size: SMALL, before: 4, after: 4 })).join('')
  }

  private openPoints(project: string, label: string, frame: Frame): string {
    const { openPoints, noOpenPoints, openPointsFailed } = this.page.words
    const read = this.page.openPoints.get(project)
    const points = read ?? []
    const small = { size: SMALL, before: 4, after: 4 }
    const rows = points.map(({ text, who, due }) => {
      const facts = [who, due].filter(Boolean).join(' · ')
      return line(this.parts.sign(SIGNS.point, 14) + TAB + words(text, { size: SMALL }) + words(facts && `   ${facts}`, { size: TINY, ink: INK.muted }), { ...small, hanging: ITEM_INSET })
    })
    const title = line(words(label ? `${openPoints}, ${label}` : openPoints, { face: 'medium', size: SMALL }), small)
    const none = points.length === 0 ? line(words(read ? noOpenPoints : openPointsFailed, { size: SMALL, ink: INK.muted }), small) : ''
    return gap(8) + grid(frame, [{ cells: [{ content: title + none + rows.join(''), width: frame.width, edges: ALL_EDGES(INK.line), inside: { top: 6, bottom: 10, left: 16, right: 16 } }] }]) + gap(8)
  }
}

/** The page as people see it, as a Word file the converter turns into pages. */
export const pageOnPaper = (page: PageOnPaper): Uint8Array => new Paper(page).wordFile()
