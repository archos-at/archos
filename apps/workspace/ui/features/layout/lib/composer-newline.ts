export interface TextEdit {
  from: number
  to: number
  insert: string
}

const LIST_ITEM = /^(\s*)(?:([-*•]) |(\d+)([.)]) )(.*)$/

export function newlineEdit(value: string, start: number, end: number): TextEdit | null {
  if (start !== end) return null
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const nextBreak = value.indexOf('\n', start)
  const lineEnd = nextBreak === -1 ? value.length : nextBreak
  const match = LIST_ITEM.exec(value.slice(lineStart, lineEnd))
  if (!match) return null
  const [, indent = '', bullet, number, delimiter, rest = ''] = match
  const marker = bullet ? `${bullet} ` : `${number}${delimiter} `
  if (start < lineStart + indent.length + marker.length) return null
  if (!rest.trim()) return { from: lineStart, to: lineEnd, insert: '' }
  const next = bullet ? marker : `${Number(number) + 1}${delimiter} `
  return { from: start, to: start, insert: `\n${indent}${next}` }
}

export function applyEdit(field: HTMLTextAreaElement, edit: TextEdit): void {
  field.focus({ preventScroll: true })
  field.setSelectionRange(edit.from, edit.to)
  const command = edit.insert ? 'insertText' : 'delete'
  if (edit.from === edit.to && !edit.insert) return
  if (document.execCommand?.(command, false, edit.insert)) return
  field.setRangeText(edit.insert, edit.from, edit.to, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

export const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)'

export function entersNewlineByDefault(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.(TOUCH_ONLY_QUERY).matches === true
}
