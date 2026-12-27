import { getSchema, type JSONContent } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { PAGE_SCHEMA } from '../page-schema'
import { PageText, pageContent, readPageSource } from '../page-source'

export const SCHEMA = getSchema(PAGE_SCHEMA)
export const pageOf = (markdown: string): PageNode => SCHEMA.nodeFromJSON(pageContent(readPageSource(markdown)))
export const writtenOf = (page: PageNode): string => new PageText().write(page)

type Parent = JSONContent & { content: JSONContent[] }

export class Dice {
  constructor(private state: number) {}

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let mixed = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }

  upTo(count: number): number {
    return Math.floor(this.next() * count)
  }

  of<T>(items: readonly T[]): T {
    return items[this.upTo(items.length)] as T
  }
}

const SYLLABLES = ['ba', 'de', 'fi', 'go', 'ku', 'la', 'me', 'ni', 'po', 'ru', 'sa', 'te', 'wi', 'zo'] as const

export class Writer {
  private count = 0

  constructor(
    private readonly name: string,
    private readonly dice: Dice
  ) {}

  word(): string {
    this.count += 1
    return `${this.name}${this.dice.of(SYLLABLES)}${this.dice.of(SYLLABLES)}${this.count}`
  }

  text(words: number): JSONContent[] {
    return [{ type: 'text', text: Array.from({ length: words }, () => this.word()).join(' ') }]
  }

  line(type = 'paragraph', attrs?: Record<string, unknown>): JSONContent {
    return { type, ...(attrs ? { attrs } : {}), content: this.text(2 + this.dice.upTo(7)) }
  }

  list(depth = 0): JSONContent {
    const type = this.dice.of(['bulletList', 'orderedList', 'taskList'])
    const item = type === 'taskList' ? 'taskItem' : 'listItem'
    return {
      type,
      content: Array.from({ length: 1 + this.dice.upTo(4) }, () => ({
        type: item,
        ...(type === 'taskList' ? { attrs: { checked: this.dice.next() < 0.3 } } : {}),
        content: [this.line(), ...(depth < 2 && this.dice.next() < 0.2 ? [this.list(depth + 1)] : [])],
      })),
    }
  }

  table(): JSONContent {
    const columns = 2 + this.dice.upTo(3)
    return {
      type: 'table',
      content: Array.from({ length: 2 + this.dice.upTo(4) }, (_, row) => ({
        type: 'tableRow',
        content: Array.from({ length: columns }, () => ({
          type: row === 0 ? 'tableHeader' : 'tableCell',
          content: [this.dice.next() < 0.15 ? { type: 'paragraph' } : { type: 'paragraph', content: this.text(1 + this.dice.upTo(3)) }],
        })),
      })),
    }
  }

  blocks(count: number): JSONContent[] {
    return Array.from({ length: count }, () => this.dice.of([() => this.line(), () => this.line(), () => this.list()])())
  }

  block(): JSONContent {
    return this.dice.of<() => JSONContent>([
      () => this.line(),
      () => this.line(),
      () => this.line(),
      () => this.line('heading', { level: 1 + this.dice.upTo(3) }),
      () => this.list(),
      () => this.list(),
      () => this.table(),
      () => ({ type: 'blockquote', content: [this.line(), ...(this.dice.next() < 0.5 ? [this.line()] : [])] }),
      () => ({ type: 'callout', attrs: { tone: this.dice.of(['note', 'tip', 'warning']) }, content: this.blocks(1 + this.dice.upTo(2)) }),
      () => ({ type: 'toggle', content: [this.line('toggleSummary'), ...this.blocks(1 + this.dice.upTo(2))] }),
      () => ({ type: 'columns', content: Array.from({ length: 2 + this.dice.upTo(2) }, () => ({ type: 'column', content: this.blocks(1) })) }),
      () => ({ type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: `${this.word()} ${this.word()}\n  ${this.word()}` }] }),
      () => ({ type: 'image', attrs: { src: `/api/documents/${this.word()}/file`, alt: this.word() } }),
      () => ({ type: 'horizontalRule' }),
    ])()
  }

  page(): JSONContent {
    return { type: 'doc', content: Array.from({ length: 1 + this.dice.upTo(7) }, () => this.block()) }
  }
}

export const settledPage = (page: JSONContent): PageNode => pageOf(writtenOf(SCHEMA.nodeFromJSON(page)))

const LINES: ReadonlySet<string> = new Set(['paragraph', 'heading', 'toggleSummary', 'codeBlock'])
const LISTS: ReadonlySet<string> = new Set(['bulletList', 'orderedList', 'taskList'])
const HOLDS_BLOCKS: ReadonlySet<string> = new Set(['doc', 'callout', 'blockquote', 'column', 'toggle'])

function everyNode(page: JSONContent, wanted: (node: JSONContent, parent: Parent) => boolean): { node: JSONContent; parent: Parent; at: number }[] {
  return (page.content ?? []).flatMap((node, at) => [...(wanted(node, page as Parent) ? [{ node, parent: page as Parent, at }] : []), ...everyNode(node, wanted)])
}

const plain = (line: JSONContent): boolean => (line.content ?? []).every(({ type, marks }) => type === 'text' && !marks?.length)
const wordsIn = (line: JSONContent): string[] => (line.content?.[0]?.text ?? '').split(' ').filter(Boolean)
const say = (line: JSONContent, words: readonly string[]): void => {
  if (words.length > 0) line.content = [{ type: 'text', text: words.join(' ') }]
  else delete line.content
}

type Edit = (page: JSONContent, writer: Writer, dice: Dice) => void

const onLine =
  (change: (words: string[], writer: Writer, dice: Dice) => string[]): Edit =>
  (page, writer, dice) => {
    const lines = everyNode(page, (node) => LINES.has(node.type ?? '') && plain(node) && node.type !== 'codeBlock')
    if (lines.length === 0) return
    const { node } = dice.of(lines)
    say(node, change(wordsIn(node), writer, dice))
  }

const onNode =
  (wanted: (node: JSONContent, parent: Parent) => boolean, change: (found: { node: JSONContent; parent: Parent; at: number }, writer: Writer, dice: Dice) => void): Edit =>
  (page, writer, dice) => {
    const nodes = everyNode(page, wanted)
    if (nodes.length > 0) change(dice.of(nodes), writer, dice)
  }

const isIn = (types: ReadonlySet<string>) => (_: JSONContent, { type }: Parent) => types.has(type ?? '')
const isOne = (type: string) => (node: JSONContent) => node.type === type
const isBodyBlock = (node: JSONContent, parent: Parent): boolean => HOLDS_BLOCKS.has(parent.type ?? '') && node.type !== 'toggleSummary'

export const EDITS: Readonly<Record<string, Edit>> = {
  'writes on at the end of a line': onLine((words, writer) => [...words, writer.word(), writer.word()]),
  'writes at the start of a line': onLine((words, writer) => [writer.word(), ...words]),
  'writes within a line': onLine((words, writer, dice) => words.toSpliced(dice.upTo(words.length + 1), 0, writer.word())),
  'puts another word for one': onLine((words, writer, dice) => words.toSpliced(dice.upTo(words.length), 1, writer.word())),
  'takes words out': onLine((words, _, dice) => words.toSpliced(dice.upTo(words.length), 1 + dice.upTo(2))),
  'adds a block': onNode(isBodyBlock, ({ parent, at }, writer, dice) => void parent.content.splice(at + dice.upTo(2), 0, writer.block())),
  'takes a block out': onNode(isBodyBlock, ({ parent, at }) => {
    if (parent.content.filter(({ type }) => type !== 'toggleSummary').length > 1) parent.content.splice(at, 1)
  }),
  'adds an item': onNode(isIn(LISTS), ({ node, parent, at }, writer, dice) => void parent.content.splice(at + dice.upTo(2), 0, { type: node.type, ...(node.attrs ? { attrs: { checked: false } } : {}), content: [writer.line()] })),
  'takes an item out': onNode(isIn(LISTS), ({ parent, at }) => void (parent.content.length > 1 && parent.content.splice(at, 1))),
  'ticks a box': onNode(isOne('taskItem'), ({ node }) => void (node.attrs = { ...node.attrs, checked: !node.attrs?.checked })),
  'changes the tone': onNode(isOne('callout'), ({ node }, _, dice) => void (node.attrs = { ...node.attrs, tone: dice.of(['note', 'tip', 'warning', 'danger']) })),
  'changes the level': onNode(isOne('heading'), ({ node }, _, dice) => void (node.attrs = { ...node.attrs, level: 1 + dice.upTo(3) })),
  'adds a row': onNode(isOne('tableRow'), ({ node, parent, at }, writer) => void parent.content.splice(at + 1, 0, { type: 'tableRow', content: (node.content ?? []).map(() => ({ type: 'tableCell', content: [{ type: 'paragraph', content: writer.text(1) }] })) })),
  'takes a row out': onNode(isOne('tableRow'), ({ parent, at }) => void (at > 0 && parent.content.length > 2 && parent.content.splice(at, 1))),
  'adds a column': onNode(isOne('table'), ({ node }, writer, dice) => {
    const at = dice.upTo((node.content?.[0]?.content?.length ?? 0) + 1)
    node.content?.forEach((row, index) => void row.content?.splice(at, 0, { type: index === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: writer.text(1) }] }))
  }),
  'takes a column out': onNode(isOne('table'), ({ node }, _, dice) => {
    const count = node.content?.[0]?.content?.length ?? 0
    const at = dice.upTo(count)
    if (count > 1) node.content?.forEach((row) => void row.content?.splice(at, 1))
  }),
  'cuts a line in two': onNode((node, parent) => isBodyBlock(node, parent) && node.type === 'paragraph' && plain(node) && wordsIn(node).length > 1, ({ node, parent, at }, _, dice) => {
    const words = wordsIn(node)
    const cut = 1 + dice.upTo(words.length - 1)
    say(node, words.slice(0, cut))
    parent.content.splice(at + 1, 0, { type: 'paragraph', content: [{ type: 'text', text: words.slice(cut).join(' ') }] })
  }),
  'cuts an item in two': onNode((node, parent) => LISTS.has(parent.type ?? '') && node.content?.length === 1 && plain(node.content[0] as JSONContent) && wordsIn(node.content[0] as JSONContent).length > 1, ({ node, parent, at }, _, dice) => {
    const line = node.content?.[0] as JSONContent
    const words = wordsIn(line)
    const cut = 1 + dice.upTo(words.length - 1)
    say(line, words.slice(0, cut))
    parent.content.splice(at + 1, 0, { ...node, content: [{ type: 'paragraph', content: [{ type: 'text', text: words.slice(cut).join(' ') }] }] })
  }),
  'joins two lines': onNode((node, parent) => isBodyBlock(node, parent) && node.type === 'paragraph' && plain(node), ({ node, parent, at }) => {
    const next = parent.content[at + 1]
    if (next?.type !== 'paragraph' || !plain(next)) return
    say(node, [...wordsIn(node), ...wordsIn(next)])
    parent.content.splice(at + 1, 1)
  }),
  'draws an item in': onNode((_, parent) => LISTS.has(parent.type ?? '') && parent.content.length > 1, ({ node, parent, at }) => {
    const before = parent.content[at - 1]
    if (!before) return
    parent.content.splice(at, 1)
    const last = before.content?.[before.content.length - 1]
    if (last?.type === parent.type) last?.content?.push(node)
    else before.content?.push({ type: parent.type, content: [node] })
  }),
  'puts a callout around a block': onNode(isBodyBlock, ({ node, parent, at }) => void parent.content.splice(at, 1, { type: 'callout', attrs: { tone: 'tip' }, content: [node] })),
  'drags a block': onNode((_, parent) => parent.type === 'doc' && parent.content.length > 2, ({ node, parent, at }, _, dice) => {
    parent.content.splice(at, 1)
    parent.content.splice(dice.upTo(parent.content.length + 1), 0, node)
  }),
  'drags a row': onNode((node, parent) => node.type === 'tableRow' && parent.content.length > 3, ({ node, parent, at }, _, dice) => {
    if (at === 0) return
    parent.content.splice(at, 1)
    parent.content.splice(1 + dice.upTo(parent.content.length), 0, node)
  }),
  'turns a line into a heading': onNode((node, parent) => isBodyBlock(node, parent) && node.type === 'paragraph', ({ node }) => void Object.assign(node, { type: 'heading', attrs: { level: 2 } })),
  'turns a line into a bullet': onNode((node, parent) => isBodyBlock(node, parent) && node.type === 'paragraph' && node.content !== undefined, ({ node, parent, at }) => void parent.content.splice(at, 1, { type: 'bulletList', content: [{ type: 'listItem', content: [node] }] })),
  'makes a word bold': onNode((node) => node.type === 'paragraph' && plain(node) && wordsIn(node).length > 2, ({ node }, _, dice) => {
    const words = wordsIn(node)
    const at = 1 + dice.upTo(words.length - 2)
    node.content = [
      { type: 'text', text: `${words.slice(0, at).join(' ')} ` },
      { type: 'text', text: words[at], marks: [{ type: 'bold' }] },
      { type: 'text', text: ` ${words.slice(at + 1).join(' ')}` },
    ]
  }),
}

const MOVING: ReadonlySet<string> = new Set(['drags a block', 'drags a row', 'draws an item in', 'puts a callout around a block', 'turns a line into a bullet'])
export const EVERY_EDIT = Object.keys(EDITS)
export const EDITS_IN_PLACE = EVERY_EDIT.filter((edit) => !MOVING.has(edit))

export function editedBy(name: string, page: PageNode, dice: Dice, count: number, edits: readonly string[] = EVERY_EDIT): { page: PageNode; did: string[] } {
  const writer = new Writer(name, dice)
  const next = structuredClone(page.toJSON()) as JSONContent
  const did = Array.from({ length: count }, () => dice.of(edits))
  for (const edit of did) EDITS[edit]?.(next, writer, dice)
  return { page: settledPage(next), did }
}

export const wordsOnPage = (page: PageNode): string[] => writtenOf(page).match(/[a-z]{2,}\d+/g) ?? []
