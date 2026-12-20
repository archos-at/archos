import { PASSAGE_CONTEXT_CHARS, type Passage } from '@/lib/annotations/passage-wire'

export interface TextSpan {
  start: number
  end: number
}

interface Skeleton {
  letters: string
  at: number[]
}

const LETTER = /[\p{L}\p{N}]/u

/** Only the letters and digits of a text, lower case, each with where it stood: the same words match however the page renders spaces, quotes or Markdown marks. */
function skeletonOf(text: string): Skeleton {
  let letters = ''
  const at: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!LETTER.test(char)) continue
    letters += char.toLowerCase()
    at.push(index)
  }
  return { letters, at }
}

function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = []
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) found.push(index)
  return found
}

function sharedTail(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[a.length - 1 - count] === b[b.length - 1 - count]) count += 1
  return count
}

function sharedHead(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[count] === b[count]) count += 1
  return count
}

/** Where the quoted words stand in the text; where they stand twice, the place whose neighbours match the quote's best. */
export function findPassage(text: string, passage: Passage): TextSpan | null {
  const page = skeletonOf(text)
  const exact = skeletonOf(passage.exact).letters
  if (!exact) return null
  const before = skeletonOf(passage.prefix).letters
  const after = skeletonOf(passage.suffix).letters
  let best: { at: number; score: number } | null = null
  for (const at of occurrences(page.letters, exact)) {
    const score =
      sharedTail(page.letters.slice(Math.max(0, at - before.length), at), before) +
      sharedHead(page.letters.slice(at + exact.length, at + exact.length + after.length), after)
    if (!best || score > best.score) best = { at, score }
  }
  if (!best) return null
  return { start: page.at[best.at], end: page.at[best.at + exact.length - 1] + 1 }
}

export function quoteOf(text: string, span: TextSpan): Passage {
  return {
    exact: text.slice(span.start, span.end),
    prefix: text.slice(Math.max(0, span.start - PASSAGE_CONTEXT_CHARS), span.start),
    suffix: text.slice(span.end, span.end + PASSAGE_CONTEXT_CHARS),
  }
}

interface TextNodes {
  text: string
  nodes: { node: Text; start: number }[]
}

export function textNodesOf(root: Node): TextNodes {
  const walker = root.ownerDocument?.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: { node: Text; start: number }[] = []
  let text = ''
  for (let node = walker?.nextNode(); node; node = walker?.nextNode()) {
    nodes.push({ node: node as Text, start: text.length })
    text += node.nodeValue ?? ''
  }
  return { text, nodes }
}

function pointAt(nodes: TextNodes['nodes'], offset: number, atEnd: boolean): { node: Text; offset: number } | null {
  for (const entry of nodes) {
    const length = entry.node.nodeValue?.length ?? 0
    const inside = atEnd ? offset <= entry.start + length : offset < entry.start + length
    if (offset >= entry.start && inside) return { node: entry.node, offset: offset - entry.start }
  }
  return null
}

export function rangeOf(root: Node, span: TextSpan): Range | null {
  const { nodes } = textNodesOf(root)
  const start = pointAt(nodes, span.start, false)
  const end = pointAt(nodes, span.end, true)
  if (!start || !end || !root.ownerDocument) return null
  const range = root.ownerDocument.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  return range
}

export function spanOf(root: Node, range: Range): TextSpan | null {
  const { nodes } = textNodesOf(root)
  const offsetOf = (container: Node, offset: number): number | null => {
    const entry = nodes.find((candidate) => candidate.node === container)
    if (entry) return entry.start + offset
    const probe = root.ownerDocument?.createRange()
    if (!probe) return null
    probe.setStart(root, 0)
    probe.setEnd(container, offset)
    return probe.toString().length
  }
  const start = offsetOf(range.startContainer, range.startOffset)
  const end = offsetOf(range.endContainer, range.endOffset)
  return start === null || end === null || end <= start ? null : { start, end }
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

export function offsetAtPoint(root: Node, x: number, y: number): number | null {
  const doc = root.ownerDocument as CaretDocument | null
  const position = doc?.caretPositionFromPoint?.(x, y)
  const range = position ? null : doc?.caretRangeFromPoint?.(x, y)
  const caret = position ? { node: position.offsetNode, offset: position.offset } : range ? { node: range.startContainer, offset: range.startOffset } : null
  const entry = caret && textNodesOf(root).nodes.find((candidate) => candidate.node === caret.node)
  return entry && caret ? entry.start + caret.offset : null
}
