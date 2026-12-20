export function readTemplateFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null
    return new URL(window.location.href).searchParams.get('template')
  } catch {
    return null
  }
}

export function clearTemplateFromUrl(): void {
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('template')) return
    url.searchParams.delete('template')
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    // History unavailable (embedded preview).
  }
}

export interface PanelPlace {
  taskId: string | null
  runId: string | null
  allRuns: boolean
}

export const TASK_LIST_PLACE: PanelPlace = { taskId: null, runId: null, allRuns: false }

export function samePlace(a: PanelPlace, b: PanelPlace): boolean {
  return a.taskId === b.taskId && a.runId === b.runId && a.allRuns === b.allRuns
}

export function readPlaceFromUrl(): PanelPlace {
  try {
    if (typeof window === 'undefined') return TASK_LIST_PLACE
    const params = new URL(window.location.href).searchParams
    const taskId = params.get('schedule')
    const runId = params.get('task')
    return { taskId, runId, allRuns: !taskId && !runId && params.get('view') === 'runs' }
  } catch {
    return TASK_LIST_PLACE
  }
}

export function writePlaceToUrl(place: PanelPlace, how: 'push' | 'replace'): void {
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('task')
    url.searchParams.delete('schedule')
    url.searchParams.delete('view')
    if (place.taskId) url.searchParams.set('schedule', place.taskId)
    if (place.runId) url.searchParams.set('task', place.runId)
    if (place.allRuns) url.searchParams.set('view', 'runs')
    const next = `${url.pathname}${url.search}${url.hash}`
    if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
    if (how === 'push') window.history.pushState(null, '', next)
    else window.history.replaceState(null, '', next)
  } catch {
    // History unavailable (embedded preview) — panels still work.
  }
}
