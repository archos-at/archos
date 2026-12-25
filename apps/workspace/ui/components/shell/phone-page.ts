import type { PathLabel } from '@/lib/navigation/describe-path'
import { describeAppPath } from '@/lib/navigation/describe-path'

const NAMED_AS_TITLE: Readonly<Record<string, string>> = {
  'returnTargets.members': 'projectTeam',
  'returnTargets.model': 'railModeProject',
  'returnTargets.project': 'railModeProject',
  'returnTargets.organization': 'userMenu.organization',
  'returnTargets.platform': 'userMenu.platform',
  'returnTargets.profile': 'userMenu.profile',
  'returnTargets.connectors': 'sections.connectors',
}

const PAGES_OF_THE_PERSON: Readonly<Record<string, string>> = {
  memory: 'userMenu.memory',
  'whats-new': 'userMenu.whatsNew',
  'personal-shelf': 'personalShelf',
  search: 'sections.search',
}

const REACHED_FROM_ANYWHERE: ReadonlySet<string> = new Set(['organization', 'platform', 'profile', 'memory', 'whats-new', 'inbox'])

const appSegment = (pathname: string): string => pathname.split('/')[2] ?? ''

/** `returnTargets` read inside „Zurück …“ („zu Ihrem Profil“), so a title takes the word the menu uses. */
export function phonePageTitle(pathname: string): PathLabel | null {
  const own = PAGES_OF_THE_PERSON[appSegment(pathname)]
  if (own) return { namespace: 'nav', key: own }
  const described = describeAppPath(pathname)
  if (described?.namespace !== 'nav') return described
  return { namespace: 'nav', key: NAMED_AS_TITLE[described.key] ?? described.key }
}

export function returnsToLastPage(pathname: string): boolean {
  return REACHED_FROM_ANYWHERE.has(appSegment(pathname))
}
