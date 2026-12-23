import type { List, Nodes, Root, RootContent } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { PAGE_LIMITS, normalizeDirectiveFences, scanDirectiveFences } from '@/lib/text/answer-directives'
import { withoutBlankEdges } from './page-text'
import type { PageInsert } from './page-wire'

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)

interface PageLines {
  readonly lines: readonly string[]
  readonly tree: Root
}

type Region = Root | ContainerDirective
type Side = 'before' | 'after'

interface Gap {
  readonly within: Region | List
  readonly at: number
}

export type InsertedText =
  | { ok: true; text: string }
  | { ok: false; reason: 'not_found' | 'unbalanced' | 'page_left_open' }
  | { ok: false; reason: 'found_more_than_once'; count: number }

const read = (markdown: string): PageLines => ({ lines: markdown.split('\n'), tree: reader.parse(normalizeDirectiveFences(markdown, PAGE_LIMITS)) })

const isBlank = (line: string): boolean => /^[ \t\r]*$/.test(line)
const firstLineOf = (node: Nodes): number => node.position?.start.line ?? 0
const lastLineOf = (node: Nodes): number => node.position?.end.line ?? 0
const columnOf = (node: Nodes): number => node.position?.start.column ?? 1
const spans = (node: Nodes, line: number): boolean => firstLineOf(node) <= line && line <= lastLineOf(node)
const isList = (node: Nodes | undefined): node is List => node?.type === 'list'

function blocksOf(region: Region): readonly RootContent[] {
  return region.children.filter((child) => !(child.type === 'paragraph' && (child.data as { directiveLabel?: boolean } | undefined)?.directiveLabel))
}

const partsOf = (within: Region | List): readonly Nodes[] => (within.type === 'list' ? within.children : blocksOf(within))

const AFTER = 'after'

function endsOpen(markdown: string): boolean {
  const last = read(`${markdown}\n\n${AFTER}`).tree.children.at(-1)
  const [only] = last?.type === 'paragraph' ? last.children : []
  return !(only?.type === 'text' && only.value === AFTER)
}

const isBalanced = (markdown: string): boolean => !scanDirectiveFences(markdown.split('\n'), PAGE_LIMITS).includes('stray') && !endsOpen(markdown)

function markerOf(list: List, { lines }: PageLines): string {
  const item = lines[firstLineOf(list) - 1]?.slice(columnOf(list) - 1) ?? ''
  return /^\d*([-*+.)])/.exec(item)?.[1] ?? ''
}

function kindOf(list: List, page: PageLines): string {
  if (list.ordered) return `ordered ${markerOf(list, page)}`
  return list.children.some(({ checked }) => typeof checked === 'boolean') ? 'tasks' : 'bullets'
}

function linesNamed(lines: readonly string[], named: string, side: Side): number[] {
  const wanted = named.trim().split('\n').map((line) => line.trim())
  const texts = lines.map((line) => line.trim())
  const last = wanted.length - 1
  const starting = (fits: (text: string, line: string) => boolean): number[] =>
    texts.flatMap((_, at) => (wanted.every((line, index) => (index === last ? fits(texts[at + index] ?? '', line) : texts[at + index] === line)) ? [at + 1] : []))
  const whole = starting((text, line) => text === line)
  const found = whole.length > 0 ? whole : starting((text, line) => text.startsWith(line))
  return side === 'after' ? found.map((line) => line + last) : found
}

function listAt(list: List, line: number, kind: string, page: PageLines): List | null {
  const nested = list.children.find((item) => spans(item, line))?.children.find((child): child is List => isList(child) && spans(child, line))
  return (nested && listAt(nested, line, kind, page)) ?? (kindOf(list, page) === kind ? list : null)
}

function gapBeside(region: Region, line: number, side: Side, kind: string | null, page: PageLines): Gap {
  const beside = (within: Region | List, at: number): Gap => ({ within, at: side === 'before' ? at : at + 1 })
  const blocks = blocksOf(region)
  const at = blocks.findIndex((block) => spans(block, line))
  const block = blocks[at]
  if (!block) return { within: region, at: blocks.filter((each) => lastLineOf(each) < line).length }
  if (block.type === 'containerDirective' && blocksOf(block).some((child) => spans(child, line))) return gapBeside(block, line, side, kind, page)
  const list = isList(block) && kind ? listAt(block, line, kind, page) : null
  return list ? beside(list, list.children.findIndex((item) => spans(item, line))) : beside(region, at)
}

function continuing(gap: Gap, kind: string | null, page: PageLines): Gap {
  if (gap.within.type === 'list' || !kind) return gap
  const [previous, next] = [partsOf(gap.within)[gap.at - 1], partsOf(gap.within)[gap.at]]
  if (isList(previous) && kindOf(previous, page) === kind) return { within: previous, at: previous.children.length }
  if (isList(next) && kindOf(next, page) === kind) return { within: next, at: 0 }
  return gap
}

function withBullet(lines: readonly string[], list: List, bullet: string): string[] {
  const starts = new Set(list.children.map((item) => firstLineOf(item) - 1))
  return lines.map((line, at) => (starts.has(at) ? line.replace(/^([ \t]*)[-*+]/, `$1${bullet}`) : line))
}

function asItemsOf(list: List, added: PageLines, own: List, page: PageLines): string[] {
  const deeper = columnOf(list) - columnOf(own)
  const bulleted = list.ordered ? added.lines : withBullet(added.lines, own, markerOf(list, page))
  return bulleted.map((line) => (isBlank(line) ? '' : deeper >= 0 ? ' '.repeat(deeper) + line : line.replace(new RegExp(`^ {0,${-deeper}}`), '')))
}

const BULLETS = ['-', '*', '+'] as const

function apartFrom(previous: Nodes | undefined, next: Nodes | undefined, added: PageLines, page: PageLines): readonly string[] {
  const blocks = added.tree.children
  const meeting = [
    [blocks[0], previous],
    [blocks.at(-1), next],
  ] as const
  const taken = new Map<List, string[]>()
  for (const [own, other] of meeting) {
    if (isList(own) && isList(other) && !own.ordered && !other.ordered) taken.set(own, [...(taken.get(own) ?? []), markerOf(other, page)])
  }
  return [...taken].reduce<readonly string[]>((lines, [list, bullets]) => {
    const free = BULLETS.find((bullet) => !bullets.includes(bullet))
    return free && bullets.includes(markerOf(list, added)) ? withBullet(lines, list, free) : lines
  }, added.lines)
}

function withoutBlankEnd(lines: readonly string[]): readonly string[] {
  return lines.slice(0, lines.findLastIndex((line) => !isBlank(line)) + 1)
}

function withoutBlankStart(lines: readonly string[]): readonly string[] {
  const first = lines.findIndex((line) => !isBlank(line))
  return first === -1 ? [] : lines.slice(first)
}

function filled({ lines }: PageLines, { within, at }: Gap, added: readonly string[]): string {
  const [previous, next] = [partsOf(within)[at - 1], partsOf(within)[at]]
  const cut = previous ? lastLineOf(previous) : next ? firstLineOf(next) - 1 : 0
  const between = within.type === 'list' && !within.spread ? [] : ['']
  const [head, tail] = [lines.slice(0, cut), lines.slice(cut)]
  return [
    ...(previous ? [...withoutBlankEnd(head), ...between] : within.type === 'list' ? head : withoutBlankEnd(head)),
    ...added,
    ...(next ? [...between, ...withoutBlankStart(tail)] : tail.every(isBlank) ? [''] : tail),
  ].join('\n')
}

export function withInsert(text: string, { markdown, position, before, after }: PageInsert): InsertedText {
  const addition = withoutBlankEdges(markdown)
  if (!isBalanced(addition)) return { ok: false, reason: 'unbalanced' }
  const page = read(text)
  const added = read(addition)
  const [only, ...others] = added.tree.children
  const own = isList(only) && others.length === 0 ? only : null
  const kind = own && kindOf(own, added)

  const side = before === undefined ? 'after' : 'before'
  const named = before ?? after
  const found = named === undefined ? [] : linesNamed(page.lines, named, side)
  if (named !== undefined && found.length === 0) return { ok: false, reason: 'not_found' }
  if (found.length > 1) return { ok: false, reason: 'found_more_than_once', count: found.length }

  const [line] = found
  const beside = line === undefined ? { within: page.tree, at: position === 'start' ? 0 : page.tree.children.length } : gapBeside(page.tree, line, side, kind, page)
  if (beside.within === page.tree && beside.at === page.tree.children.length && endsOpen(text)) return { ok: false, reason: 'page_left_open' }

  const gap = continuing(beside, kind, page)
  const lines =
    gap.within.type === 'list' && own ? asItemsOf(gap.within, added, own, page) : apartFrom(partsOf(gap.within)[gap.at - 1], partsOf(gap.within)[gap.at], added, page)
  return { ok: true, text: filled(page, gap, lines) }
}
