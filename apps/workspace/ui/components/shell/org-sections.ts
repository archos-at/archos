export function projectIdFromPathname(pathname: string): string | null {
  const segments = pathname.split('?')[0].split('/').filter(Boolean)
  if (segments[0] !== 'app' || segments[1] !== 'projects') return null
  if (!segments[2]) return null
  try {
    return decodeURIComponent(segments[2])
  } catch {
    return null
  }
}

export const PERSONAL_CHAT_PATH = '/app/personal/chat'
export const PERSONAL_SHELF_PATH = '/app/personal-shelf'

export type RailMode = 'personal' | 'project'

export const under = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`)

export function railModeOf(pathname: string): RailMode | null {
  const path = pathname.split('?')[0]
  if (under(path, '/app/personal') || under(path, PERSONAL_SHELF_PATH)) return 'personal'
  return projectIdFromPathname(path) ? 'project' : null
}

export function chatSideOf(pathname: string): string | null | undefined {
  const mode = railModeOf(pathname)
  if (mode === 'personal') return null
  return mode === 'project' ? projectIdFromPathname(pathname.split('?')[0]) : undefined
}

export function sideOfThisPage(): string | null | undefined {
  return typeof window === 'undefined' ? undefined : chatSideOf(window.location.pathname)
}
