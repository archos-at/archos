import { isLeavingPage } from '@/shared/utils/settle-address'

/** Answers false when it kept the layer open to ask something first. */
type CloseLayer = () => boolean

interface Layer {
  close: CloseLayer
  key: string
  open: boolean
}

const STORED_KEYS = 'layer-steps'

let layers: Layer[] = []
let returning = false
const waiting = new Set<() => void>()

function historySteps(): Navigation | null {
  return typeof window !== 'undefined' && 'navigation' in window && window.navigation.currentEntry ? window.navigation : null
}

const keyHere = (steps: Navigation): string => steps.currentEntry?.key ?? ''

function storedKeys(): string[] {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(STORED_KEYS) ?? '[]')
    return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

function remember(steps: Navigation, key: string): void {
  const known = new Set(steps.entries().map((entry) => entry.key))
  try {
    window.sessionStorage.setItem(STORED_KEYS, JSON.stringify([...storedKeys().filter((old) => known.has(old)), key]))
  } catch {
    // Without storage a reload forgets which steps belonged to a layer.
  }
}

function addStep(steps: Navigation, layer: Layer): void {
  window.history.pushState(null, '')
  layer.key = keyHere(steps)
  remember(steps, layer.key)
  layers.push(layer)
}

function dropClosed(): Layer[] {
  const dropped: Layer[] = []
  while (layers.at(-1)?.open === false) dropped.push(...layers.splice(-1))
  return dropped
}

function stepsInARow(steps: Navigation, closed: readonly Layer[]): number {
  const here = steps.currentEntry?.index ?? 0
  const entries = steps.entries()
  const broken = closed.findIndex((layer, back) => entries[here - back]?.key !== layer.key)
  return broken === -1 ? closed.length : broken
}

function takeBackClosed(steps: Navigation): void {
  const top = layers.at(-1)
  if (!top || top.open) return
  const stillHere = keyHere(steps) === top.key && !isLeavingPage()
  const closed = dropClosed()
  if (!stillHere) return settle()
  returning = true
  window.history.go(-stepsInARow(steps, closed))
}

function settle(): void {
  if (returning || layers.length > 0) return
  const due = [...waiting]
  waiting.clear()
  for (const run of due) run()
}

export function afterLayerSteps(run: () => void): () => void {
  if (!returning && layers.length === 0) {
    run()
    return () => {}
  }
  waiting.add(run)
  return () => void waiting.delete(run)
}

/** Gives a layer a step in the history, so that Back closes it. What it returns waits for the click that closed the layer, which may follow a link. */
export function openLayer(close: CloseLayer): () => void {
  const steps = historySteps()
  if (!steps) return () => {}
  const layer: Layer = { close, key: '', open: true }
  addStep(steps, layer)
  return () => {
    layer.open = false
    window.setTimeout(() => takeBackClosed(steps), 0)
  }
}

function skipStepWithoutLayer(steps: Navigation, forward: boolean): void {
  const key = keyHere(steps)
  if (layers.some((layer) => layer.key === key) || !storedKeys().includes(key)) return
  if (forward && steps.canGoForward) window.history.forward()
  else window.history.back()
}

function onStep(steps: Navigation, from: NavigationHistoryEntry): void {
  const landed = layers.findIndex((layer) => layer.key === keyHere(steps))
  const passed = layers.slice(landed + 1)
  layers = layers.slice(0, landed + 1)
  while (passed.length > 0) {
    const top = passed.at(-1)
    if (top?.open && !top.close()) {
      const kept = passed.filter((layer) => layer.open)
      window.setTimeout(() => kept.filter((layer) => layer.open).forEach((layer) => addStep(steps, layer)), 0)
      return
    }
    passed.pop()
  }
  dropClosed()
  skipStepWithoutLayer(steps, (steps.currentEntry?.index ?? 0) > from.index)
}

export function watchLayerSteps(): () => void {
  const steps = historySteps()
  if (!steps) return () => {}
  skipStepWithoutLayer(steps, false)
  const changed = (event: NavigationCurrentEntryChangeEvent): void => {
    returning = false
    if (event.navigationType !== 'traverse') return
    onStep(steps, event.from)
    window.setTimeout(settle, 0)
  }
  steps.addEventListener('currententrychange', changed)
  return () => steps.removeEventListener('currententrychange', changed)
}
