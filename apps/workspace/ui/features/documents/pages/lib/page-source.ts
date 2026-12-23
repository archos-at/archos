import type { JSONContent } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { PAGE_LIMITS, normalizeDirectiveFences } from '@/lib/text/directive-fences'
import { blockToMdast, isEmptyParagraph } from './blocks-to-markdown'
import { blockOrSource, eachListApart, readingOf } from './markdown-to-blocks'
import { parseMarkdown, writeMarkdown } from './page-syntax'

export interface SourceBlock {
  readonly raw: string
  readonly content: JSONContent
}

export interface PageSource {
  readonly blocks: readonly SourceBlock[]
  readonly before: string
  readonly gaps: readonly string[]
  readonly after: string
}

export function readPageSource(markdown: string): PageSource {
  const source = normalizeDirectiveFences(markdown, PAGE_LIMITS)
  const tree = parseMarkdown(source)
  const reading = readingOf(source, tree)
  const spans = eachListApart(tree.children).map((node) => {
    const start = node.position?.start.offset ?? 0
    const lineStart = source.lastIndexOf('\n', start - 1) + 1
    return { node, start: source.slice(lineStart, start).trim() === '' ? lineStart : start, end: node.position?.end.offset ?? source.length }
  })
  return {
    blocks: spans.map(({ node, start, end }) => ({ raw: source.slice(start, end), content: blockOrSource(node, reading) })),
    before: source.slice(0, spans[0]?.start ?? source.length),
    gaps: spans.slice(1).map(({ start }, index) => source.slice(spans[index]?.end, start)),
    after: source.slice(spans[spans.length - 1]?.end ?? source.length),
  }
}

export function pageContent({ blocks }: PageSource): JSONContent {
  return { type: 'doc', content: blocks.length > 0 ? blocks.map(({ content }) => content) : [{ type: 'paragraph' }] }
}

const BETWEEN = '\n\n'
const PAIR = '\u0000'
const LIST_MARKER = /^\s*(?:([-*+])|\d+([.)]))\s/

const listMarkerOf = (markdown: string): string | undefined => {
  const match = LIST_MARKER.exec(markdown)
  return match?.[1] ?? match?.[2]
}

export class PageText {
  private readonly raws = new Map<string, string>()
  private readonly gaps = new Map<string, string>()
  private readonly keys = new WeakMap<PageNode, string>()
  private readonly written = new WeakMap<PageNode, string>()
  private before = ''
  private after = '\n'

  remember(page: PageNode, source: PageSource): void {
    source.blocks.forEach(({ raw }, index) => {
      const node = page.maybeChild(index)
      if (node) this.raws.set(this.keyOf(node), raw)
      const next = source.blocks[index + 1]
      if (next) this.gaps.set(raw + PAIR + next.raw, source.gaps[index] ?? BETWEEN)
    })
    this.before = source.before
    this.after = source.after.trim() === '' && source.after !== '' ? source.after : `${source.after}\n`
    if (source.blocks.length === 0) this.before = ''
  }

  blocksOf(page: PageNode): string[] {
    const nodes = page.children.slice(0, lastWithContent(page) + 1)
    const texts: string[] = []
    for (const node of nodes) {
      const text = this.textOf(node)
      const previous = texts[texts.length - 1]
      const marker = listMarkerOf(text)
      const stoodSo = previous !== undefined && this.gaps.has(previous + PAIR + text)
      const joins = previous !== undefined && !stoodSo && marker !== undefined && isList(node) && marker === listMarkerOf(previous)
      texts.push(joins ? writeMarkdown(blockToMdast(node.toJSON() as JSONContent), 'second') : text)
    }
    return texts
  }

  write(page: PageNode): string {
    const texts = this.blocksOf(page)
    if (texts.length === 0) return '\n'
    const body = texts.reduce((text, next, index) => (index === 0 ? next : text + (this.gaps.get((texts[index - 1] as string) + PAIR + next) ?? BETWEEN) + next), '')
    return this.before + body + this.after
  }

  private keyOf(node: PageNode): string {
    const known = this.keys.get(node)
    if (known !== undefined) return known
    const key = JSON.stringify(node.toJSON())
    this.keys.set(node, key)
    return key
  }

  private textOf(node: PageNode): string {
    const raw = this.raws.get(this.keyOf(node))
    if (raw !== undefined) return raw
    const known = this.written.get(node)
    if (known !== undefined) return known
    const text = writeMarkdown(blockToMdast(node.toJSON() as JSONContent))
    this.written.set(node, text)
    return text
  }
}

const isList = (node: PageNode): boolean => ['bulletList', 'orderedList', 'taskList'].includes(node.type.name)

function lastWithContent(page: PageNode): number {
  let last = page.childCount - 1
  while (last >= 0 && isEmptyParagraph(page.child(last).toJSON() as JSONContent)) last -= 1
  return last
}
