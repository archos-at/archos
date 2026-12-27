import { NEW_PERSONAL_CHAT_HREF } from './rail-mode'
import { projectIdFromPathname } from './org-sections'
import { CAD_PAGE_PATH } from '@/lib/cad/program-page'

export const PROJECT_OVERVIEW_PATH = '/app/projects'
export const NEW_PROJECT_PATH = `${PROJECT_OVERVIEW_PATH}?new=1`
export { CAD_PAGE_PATH }
export const OWN_COMPUTERS_PATH = '/app/profile#cad-connection'

export function isOverviewPath(pathname: string | null | undefined): boolean {
  return !!pathname && pathname.replace(/\/+$/, '') === PROJECT_OVERVIEW_PATH
}
export const LAST_PLACE_COOKIE = 'last_place'
export const FIRST_PLACE = NEW_PERSONAL_CHAT_HREF

const NOT_A_PLACE = ['/app/onboarding', '/app/chat', PROJECT_OVERVIEW_PATH]

export function isPlace(path: string): boolean {
  if (!path.startsWith('/app/') || path.startsWith('//') || /[\\\s]/.test(path)) return false
  const bare = path.split(/[?#]/)[0]!
  return !NOT_A_PLACE.some((excluded) => bare === excluded || bare === `${excluded}/`) && !bare.startsWith('/app/onboarding/')
}

const PROJECT_ID = /^[\w-]{1,64}$/

/** `reachable`, when the caller knows it, keeps a deleted or withdrawn project from being opened. */
export function landingPath(lastPlace: string | undefined, reachable?: readonly string[]): string {
  if (!lastPlace) return FIRST_PLACE
  const decoded = safeDecode(lastPlace)
  if (!decoded || !isPlace(decoded)) return FIRST_PLACE
  const projectId = projectIdFromPathname(decoded)
  const opens = projectId && PROJECT_ID.test(projectId) && (reachable?.includes(projectId) ?? true)
  return opens ? `/app/projects/${projectId}/chat?new=1` : FIRST_PLACE
}

export function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}
