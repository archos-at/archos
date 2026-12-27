function lineTopAt(mirror: Text, at: number): number | null {
  const range = document.createRange()
  range.setStart(mirror, at)
  range.collapse(true)
  return range.getClientRects()[0]?.top ?? null
}

/** A text field does not tell in which of its lines the caret stands, so its words are set once more beside it and measured. */
export function isOnLastLine(field: HTMLTextAreaElement): boolean {
  const mirror = document.createElement('div')
  mirror.className = field.className
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', width: `${field.clientWidth}px`, height: 'auto' })
  mirror.ariaHidden = 'true'
  const words = document.createTextNode(field.value)
  mirror.append(words)
  field.after(mirror)
  const [caret, end] = [lineTopAt(words, field.selectionEnd), lineTopAt(words, field.value.length)]
  mirror.remove()
  return caret === null || end === null || caret >= end
}
