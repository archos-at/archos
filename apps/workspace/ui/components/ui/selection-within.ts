export interface SelectionWithin {
  source: string
  text: string
  rect: DOMRect
  element: Element
  range: Range
}

const markedBy = (node: Node | null, attribute: string): Element | null => {
  const element = node instanceof Element ? node : (node?.parentElement ?? null)
  return element?.closest(`[${attribute}]`) ?? null
}

export function selectionWithin(selection: Selection | null, attribute: string): SelectionWithin | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const marked = markedBy(selection.anchorNode, attribute)
  if (!marked || marked !== markedBy(selection.focusNode, attribute)) return null
  const source = marked.getAttribute(attribute)
  const text = selection.toString()
  if (!source || !text.trim()) return null
  const range = selection.getRangeAt(0)
  return { source, text, rect: range.getBoundingClientRect(), element: marked, range }
}
