import type { ToggleMemory } from './open-toggles'

type Entry = readonly [page: string, open: readonly string[]]

const STORE = 'pages.open-toggles'
const PAGES_KEPT = 50

const isText = (value: unknown): value is string => typeof value === 'string'
const isEntry = (value: unknown): value is Entry => Array.isArray(value) && value.length === 2 && isText(value[0]) && Array.isArray(value[1]) && value[1].every(isText)

function remembered(): Entry[] {
  try {
    const entries: unknown = JSON.parse(window.localStorage.getItem(STORE) ?? '[]')
    return Array.isArray(entries) ? entries.filter(isEntry) : []
  } catch {
    return []
  }
}

function remember(entries: readonly Entry[]): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(entries))
  } catch {
    return
  }
}

export const toggleMemoryOf = (page: string): ToggleMemory => ({
  read: () => remembered().find(([id]) => id === page)?.[1] ?? [],
  write: (open) => {
    const others = remembered().filter(([id]) => id !== page)
    remember((open.length > 0 ? [[page, open] as const, ...others] : others).slice(0, PAGES_KEPT))
  },
})
