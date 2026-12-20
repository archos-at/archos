/** A menu opened at the pointer has no focusable trigger: closing it puts focus back where it was, unless an entry moved it on. */
export function focusBack(before: Element | null): (event: Event) => void {
  return (event) => {
    event.preventDefault()
    const now = document.activeElement
    if (now !== null && now !== document.body) return
    if (before instanceof HTMLElement && before.isConnected) before.focus()
  }
}
