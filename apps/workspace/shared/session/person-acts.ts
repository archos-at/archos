const CONTROL = [
  'button',
  'a[href]',
  'summary',
  'input:is([type=submit], [type=button], [type=checkbox], [type=radio])',
  '[role=button]',
  '[role^=menuitem]',
  '[role=option]',
  '[role=switch]',
].join(',')
const ACT_STARTS_REQUESTS_FOR_MS = 1_000

let actedAt: number | null = null

function note(): void {
  actedAt = performance.now()
}

function noteControl(event: Event): void {
  if (event.target instanceof Element && event.target.closest(CONTROL)) note()
}

function noteChoice(event: Event): void {
  if (event.target instanceof HTMLInputElement && event.target.type === 'file') note()
}

function noteEnter(event: Event): void {
  if (event instanceof KeyboardEvent && event.key === 'Enter' && !event.shiftKey && !event.isComposing) note()
}

export function watchActs(): () => void {
  const watched = [
    ['click', noteControl],
    ['submit', note],
    ['keydown', noteEnter],
    ['drop', note],
    ['change', noteChoice],
  ] as const
  for (const [type, listener] of watched) document.addEventListener(type, listener, { capture: true })
  return () => {
    for (const [type, listener] of watched) document.removeEventListener(type, listener, { capture: true })
    actedAt = null
  }
}

export function actBehindARequest(): number | null {
  return actedAt !== null && performance.now() - actedAt < ACT_STARTS_REQUESTS_FOR_MS ? actedAt : null
}
