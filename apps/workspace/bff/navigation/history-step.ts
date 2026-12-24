export interface HistoryEntryLike {
  readonly url: string | null
}

function pathAndQuery(href: string, origin: string): string | null {
  let url: URL
  try {
    url = new URL(href, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  url.searchParams.sort()
  return `${url.pathname}?${url.searchParams.toString()}`
}

export function previousEntryIs(
  entries: readonly HistoryEntryLike[],
  index: number,
  target: string,
  origin: string
): boolean {
  const previousUrl = index > 0 ? entries[index - 1]?.url : null
  if (!previousUrl) return false
  const want = pathAndQuery(target, origin)
  return want !== null && pathAndQuery(previousUrl, origin) === want
}

interface NavigationLike {
  entries(): readonly HistoryEntryLike[]
  readonly currentEntry: { readonly index: number } | null
}

function isNavigationLike(value: unknown): value is NavigationLike {
  if (typeof value !== 'object' || value === null) return false
  return typeof Reflect.get(value, 'entries') === 'function' && 'currentEntry' in value
}

function tabHistory(): { entries: readonly HistoryEntryLike[]; index: number } | null {
  if (typeof window === 'undefined' || !('navigation' in window)) return null
  const navigation: unknown = Reflect.get(window, 'navigation')
  if (!isNavigationLike(navigation) || !navigation.currentEntry) return null
  return { entries: navigation.entries(), index: navigation.currentEntry.index }
}

export function backLandsOn(target: string): boolean {
  const history = tabHistory()
  return history !== null && previousEntryIs(history.entries, history.index, target, window.location.origin)
}

/** Whether one step back is known to end anywhere but at this path, such as at another site. An older browser does not know. */
export function backMisses(path: string): boolean {
  const history = tabHistory()
  if (!history) return false
  const previous = history.index > 0 ? history.entries[history.index - 1]?.url : null
  return !previous || new URL(previous).pathname !== path
}
