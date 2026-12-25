const TEXTLESS_INPUTS = new Set(['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'button', 'submit', 'reset'])

const typedInto = new Set<Element>()

function textOf(field: Element): string {
  if (field instanceof HTMLTextAreaElement) return field.value
  if (field instanceof HTMLInputElement) return TEXTLESS_INPUTS.has(field.type) ? '' : field.value
  return field.textContent ?? ''
}

function remember(event: Event): void {
  if (event.target instanceof Element) typedInto.add(event.target)
}

export function watchTypedText(): () => void {
  document.addEventListener('input', remember, { capture: true })
  return () => {
    document.removeEventListener('input', remember, { capture: true })
    typedInto.clear()
  }
}

export function pageHoldsTypedText(): boolean {
  for (const field of typedInto) if (!field.isConnected) typedInto.delete(field)
  return [...typedInto].some((field) => textOf(field).trim() !== '')
}
