import type { TextSpan } from '@/lib/annotations/find-passage'

export { findPassage, quoteOf, type TextSpan } from '@/lib/annotations/find-passage'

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
