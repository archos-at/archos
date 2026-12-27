import type { PathLabel } from '@/lib/navigation/describe-path'
import { describeAppPath } from '@/lib/navigation/describe-path'

const PAGES_OF_THE_PERSON: Readonly<Record<string, string>> = {
  memory: 'userMenu.memory',
  'whats-new': 'userMenu.whatsNew',
  help: 'userMenu.help',
  'personal-shelf': 'personalShelf',
  search: 'sections.search',
}

const REACHED_FROM_ANYWHERE: ReadonlySet<string> = new Set(['organization', 'platform', 'profile', 'memory', 'whats-new', 'help', 'inbox'])

const appSegment = (pathname: string): string => pathname.split('/')[2] ?? ''

export function phonePageTitle(pathname: string): PathLabel | null {
  const own = PAGES_OF_THE_PERSON[appSegment(pathname)]
  return own ? { namespace: 'nav', key: own } : describeAppPath(pathname)
}

export function returnsToLastPage(pathname: string): boolean {
  return REACHED_FROM_ANYWHERE.has(appSegment(pathname))
}
