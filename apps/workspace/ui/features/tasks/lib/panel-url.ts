import type { TasksView } from './tasks-view'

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

export function readTaskSelectionFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null
    return new URL(window.location.href).searchParams.get('task')
  } catch {
    return null
  }
}

export function readScheduleSelectionFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null
    return new URL(window.location.href).searchParams.get('schedule')
  } catch {
    return null
  }
}

export function readViewFromUrl(): TasksView | null {
  try {
    if (typeof window === 'undefined') return null
    const value = new URL(window.location.href).searchParams.get('view')
    return value === 'list' || value === 'timetable' ? value : null
  } catch {
    return null
  }
}

export function syncStateToUrl(taskId: string | null, scheduleId: string | null, view: TasksView): void {
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('task')
    url.searchParams.delete('schedule')
    if (taskId) url.searchParams.set('task', taskId)
    if (scheduleId) url.searchParams.set('schedule', scheduleId)
    url.searchParams.set('view', view)
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    // History unavailable (embedded preview) — panels still work.
  }
}
