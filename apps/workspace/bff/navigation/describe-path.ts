import type { ProjectSectionKey } from '@/components/shell/project-sections'

export interface PathLabel {
  namespace: 'nav' | 'collaboration'
  key: string
  /** The whole way back, where the place's name cannot follow „Zurück zu“ unbent: „Zurück zur Organisation“. */
  back?: string
}

const PROJECT: PathLabel = { namespace: 'nav', key: 'railModeProject', back: 'returnTargets.project' }

const PROJECT_SECTION_SEGMENTS: readonly ProjectSectionKey[] = [
  'chat',
  'files',
  'knowledge',
  'automation',
  'intake',
  'settings',
]

const EXTRA_PROJECT_SEGMENTS: Record<string, PathLabel> = {
  research: { namespace: 'nav', key: 'sections.research' },
  'open-points': { namespace: 'nav', key: 'sections.open-points' },
  setup: { namespace: 'nav', key: 'sections.setup' },
  members: { namespace: 'nav', key: 'projectTeam', back: 'returnTargets.members' },
  model: { namespace: 'nav', key: 'sections.model', back: 'returnTargets.model' },
  referenzen: { namespace: 'nav', key: 'sections.referenzen' },
  topics: { namespace: 'nav', key: 'sections.topics' },
}

const APP_SECTIONS: Record<string, PathLabel> = {
  'office-shelf': { namespace: 'nav', key: 'sections.officeShelf' },
  'base-knowledge': { namespace: 'nav', key: 'sections.baseKnowledge' },
  archiv: { namespace: 'nav', key: 'sections.officeShelf' },
  inbox: { namespace: 'collaboration', key: 'inbox.navLabel' },
  organization: { namespace: 'nav', key: 'userMenu.organization', back: 'returnTargets.organization' },
  help: { namespace: 'nav', key: 'userMenu.help', back: 'returnTargets.help' },
  platform: { namespace: 'nav', key: 'userMenu.platform', back: 'returnTargets.platform' },
  profile: { namespace: 'nav', key: 'userMenu.profile', back: 'returnTargets.profile' },
  'profile/connectors': { namespace: 'nav', key: 'sections.connectors', back: 'returnTargets.connectors' },
  chat: { namespace: 'nav', key: 'sections.chat' },
}

export function describeAppPath(path: string): PathLabel | null {
  const segments = path.split('?')[0].split('/').filter(Boolean)
  if (segments[0] !== 'app') return null

  if (segments[1] === 'projects') {
    if (segments.length === 2) return { namespace: 'nav', key: 'projectSwitcher.projects' }
    if (segments.length === 3) return PROJECT

    const segment = segments[3]
    if ((PROJECT_SECTION_SEGMENTS as readonly string[]).includes(segment)) {
      return { namespace: 'nav', key: `sections.${segment}` }
    }
    return EXTRA_PROJECT_SEGMENTS[segment] ?? PROJECT
  }

  return APP_SECTIONS[segments.slice(1, 3).join('/')] ?? APP_SECTIONS[segments[1] ?? ''] ?? null
}
