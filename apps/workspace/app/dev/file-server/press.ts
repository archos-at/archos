const PATIENCE_MS = 8_000

function typed(words: string): boolean {
  const field = document.querySelector<HTMLInputElement>('input[type="text"], input[type="search"]')
  if (!field) return false
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, words)
  return field.dispatchEvent(new Event('input', { bubbles: true }))
}

function pressed(one: string): boolean {
  if (one.startsWith('search=')) return typed(one.slice('search='.length))
  const [name, at = '0'] = one.split(':')
  const target = document.querySelectorAll<HTMLElement>(`[data-testid="${name}"], [data-attr="${name}"]`)[Number(at)]
  if (!target || target.matches(':disabled')) return false
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
  target.click()
  return true
}

/** Leads a preview to a state that only presses reach, so that every state has an address. */
export function pressInTurn(all: readonly string[]): () => void {
  let [at, since] = [0, Date.now()]
  const timer = setInterval(() => {
    if (at >= all.length || Date.now() - since > PATIENCE_MS) return clearInterval(timer)
    if (pressed(all[at])) [at, since] = [at + 1, Date.now()]
  }, 250)
  return () => clearInterval(timer)
}
