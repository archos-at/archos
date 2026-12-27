import type { Paragraph, PhrasingContent, Root, RootContent, Text } from 'mdast'
import type { Parent } from 'unist'
import { MARKDOWN_SLOT_TAG } from '@/shared/components/MarkdownRenderer/slot-context'
import { documentContinues } from '@/shared/components/MarkdownRenderer/markdown-blocks'
import { closesCodeFence, openingCodeFence, type CodeFence, type CodeFenceOptions } from '@/lib/text/code-fence'
import { directiveDepths } from '@/lib/text/directive-fences'

export interface CardMarkerOptions {
  count: number
  callout?: boolean
  pending?: boolean
}

export const CALLOUT_SLOT_INDEX = -1

export const remarkCardMarkers =
  ({ count, callout = false, pending = false }: CardMarkerOptions) =>
  (tree: Root, file?: Parameters<typeof documentContinues>[0]): void => {
    const children: RootContent[] = []
    let changed = false

    for (const child of tree.children) {
      const placed =
        child.type === 'paragraph' ? placeMarkers(child, pending ? Infinity : count, callout) : null
      if (placed) {
        children.push(...placed)
        changed = true
        continue
      }
      children.push(child)
    }
    if (changed) tree.children = children

    stripMarkers(tree)
    if (!documentContinues(file)) stripPartialTail(tree)
  }

const cardSlot = (index: number): Paragraph => ({
  type: 'paragraph',
  children: [],
  data: { hName: MARKDOWN_SLOT_TAG, hProperties: { index: String(index) } },
})

interface Marker {
  start: number
  end: number
  number: number | 'callout'
}

const MARKER = /\[\[card:(\d+)\]\]|\[\[callout\]\]/g

const findMarkers = (value: string): Marker[] => {
  const markers: Marker[] = []
  for (const match of value.matchAll(MARKER)) {
    markers.push({
      start: match.index,
      end: match.index + match[0].length,
      number: match[1] === undefined ? 'callout' : Number(match[1]),
    })
  }
  return markers
}

const placeMarkers = (paragraph: Paragraph, count: number, callout: boolean): RootContent[] | null => {
  const out: RootContent[] = []
  let run: PhrasingContent[] = []
  let found = false

  const flush = (): void => {
    const trimmed = trimRun(run)
    if (trimmed.length > 0) out.push({ type: 'paragraph', children: trimmed })
    run = []
  }

  paragraph.children.forEach((child, position) => {
    if (child.type !== 'text') {
      run.push(child)
      return
    }

    const markers = findMarkers(child.value).filter((marker) =>
      isOwnLine(marker, child, paragraph, position)
    )
    if (markers.length === 0) {
      run.push(child)
      return
    }
    found = true

    let cursor = 0
    for (const marker of markers) {
      const before = child.value.slice(cursor, marker.start)
      if (before.length > 0) run.push({ type: 'text', value: before })
      flush()
      if (marker.number === 'callout') {
        if (callout) out.push(cardSlot(CALLOUT_SLOT_INDEX))
      } else if (marker.number >= 1 && marker.number <= count) {
        out.push(cardSlot(marker.number - 1))
      }
      cursor = marker.end
      if (child.value[cursor] === '\n') cursor += 1
    }
    const after = child.value.slice(cursor)
    if (after.length > 0) run.push({ type: 'text', value: after })
  })

  if (!found) return null
  flush()
  return out
}

const isOwnLine = (marker: Marker, node: Text, paragraph: Paragraph, position: number): boolean => {
  const startsLine =
    marker.start === 0
      ? position === 0 || paragraph.children[position - 1]?.type === 'break'
      : node.value[marker.start - 1] === '\n'
  const endsLine =
    marker.end === node.value.length
      ? position === paragraph.children.length - 1 ||
        paragraph.children[position + 1]?.type === 'break'
      : node.value[marker.end] === '\n'
  return startsLine && endsLine
}

const trimRun = (run: PhrasingContent[]): PhrasingContent[] => {
  const isBlank = (node: PhrasingContent): boolean =>
    node.type === 'break' || (node.type === 'text' && node.value.trim().length === 0)

  let start = 0
  let end = run.length
  while (start < end && isBlank(run[start])) start += 1
  while (end > start && isBlank(run[end - 1])) end -= 1
  if (start >= end) return []

  const trimmed = run.slice(start, end)
  const first = trimmed[0]
  if (first.type === 'text') trimmed[0] = { type: 'text', value: first.value.replace(/^\n+/, '') }
  const last = trimmed[trimmed.length - 1]
  if (last.type === 'text') {
    trimmed[trimmed.length - 1] = { type: 'text', value: last.value.replace(/\n+$/, '') }
  }
  return trimmed
}

const stripMarkers = (parent: Parent): void => {
  const kept: RootContent[] = []
  let changed = false

  for (const child of parent.children as RootContent[]) {
    if (child.type === 'text') {
      const stripped = child.value.replace(MARKER, '')
      if (stripped !== child.value) {
        changed = true
        if (stripped.length === 0) continue
        kept.push({ ...child, value: stripped })
        continue
      }
    } else if ('children' in child) {
      stripMarkers(child)
      if (child.type === 'paragraph' && child.children.length === 0 && !child.data?.hName) {
        changed = true
        continue
      }
    }
    kept.push(child)
  }

  if (changed) parent.children = kept
}

const PARTIAL_TAIL = /\[\[(?:c(?:a(?:r(?:d(?::\d*\]?)?)?|l(?:l(?:o(?:u(?:t\]?)?)?)?)?)?)?)?$/

const stripPartialTail = (tree: Root): void => {
  const last = lastText(tree)
  if (!last) return
  last.value = last.value.replace(PARTIAL_TAIL, '')
}

const lastText = (node: Parent): Text | null => {
  const child = node.children[node.children.length - 1]
  if (!child) return null
  if (child.type === 'text') return child as Text
  if ('children' in child) return lastText(child as Parent)
  return null
}

const ANSWER_FENCE: CodeFenceOptions = { math: true, maxIndent: 3 }
const MARKER_LINE = /^ {0,3}\[\[(?:card:(\d+)|callout)\]\][ \t]*$/

interface AnswerLine {
  text: string
  marker: Marker['number'] | null
}

/** The lines of an answer, with the marker a line places; one inside code or a container block places nothing. */
const answerLines = (markdown: string): AnswerLine[] => {
  const lines = markdown.split('\n')
  const depths = directiveDepths(lines)
  let fence: CodeFence | null = null
  return lines.map((text, index) => {
    if (fence) {
      if (closesCodeFence(text, fence, ANSWER_FENCE)) fence = null
      return { text, marker: null }
    }
    fence = openingCodeFence(text, ANSWER_FENCE)
    const match = fence || depths[index] > 0 ? null : MARKER_LINE.exec(text)
    return { text, marker: match ? (match[1] === undefined ? 'callout' : Number(match[1])) : null }
  })
}

export const placedCardIndices = (markdown: string, count: number): ReadonlySet<number> => {
  const placed = new Set<number>()
  if (count <= 0) return placed
  for (const { marker } of answerLines(markdown)) {
    if (typeof marker === 'number' && marker >= 1 && marker <= count) placed.add(marker - 1)
  }
  return placed
}

export const hasPlacedCalloutMarker = (markdown: string): boolean =>
  answerLines(markdown).some(({ marker }) => marker === 'callout')

export const unplacedCardIndices = (markdown: string, count: number): number[] => {
  const placed = placedCardIndices(markdown, count)
  const rest: number[] = []
  for (let index = 0; index < count; index += 1) {
    if (!placed.has(index)) rest.push(index)
  }
  return rest
}

/** Each card's first marker only, in a block of its own, so markdown cannot take it into the list, table or quote above it. */
export const cardMarkersApart = (markdown: string): string => {
  if (!markdown.includes('[[c')) return markdown
  const seen = new Set<Marker['number']>()
  const kept: string[] = []
  let afterMarker = false
  for (const { text, marker } of answerLines(markdown)) {
    if (typeof marker === 'number' && seen.has(marker)) continue
    const blank = text.trim() === ''
    if (!blank && kept.length > 0 && (afterMarker || (marker !== null && kept[kept.length - 1].trim() !== ''))) kept.push('')
    if (marker !== null) seen.add(marker)
    kept.push(marker === null ? text : text.trim())
    afterMarker = marker !== null
  }
  return kept.join('\n')
}
