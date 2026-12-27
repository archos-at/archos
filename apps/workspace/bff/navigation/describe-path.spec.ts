/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { APP_ROUTE_URLS } from './app-routes'
import { describeAppPath } from './describe-path'
import { de, en } from '@/i18n/dictionaries'
import { getByPath } from '@/i18n/translate'

describe('describeAppPath', () => {
  test.each(APP_ROUTE_URLS)('what it calls %s is a text in the dictionary', (path) => {
    const label = describeAppPath(path)
    if (label) expect(typeof getByPath(en, `${label.namespace}.${label.key}`)).toBe('string')
  })

  test.each([
    ['/app/projects', { namespace: 'nav', key: 'projectSwitcher.projects' }],
    ['/app/projects/p1', { namespace: 'nav', key: 'railModeProject', back: 'returnTargets.project' }],
    ['/app/projects/p1/files', { namespace: 'nav', key: 'sections.files' }],
    ['/app/projects/p1/members', { namespace: 'nav', key: 'projectTeam', back: 'returnTargets.members' }],
    ['/app/organization/connectors', { namespace: 'nav', key: 'userMenu.organization', back: 'returnTargets.organization' }],
    ['/app/profile', { namespace: 'nav', key: 'userMenu.profile', back: 'returnTargets.profile' }],
    ['/app/profile/connectors?connector=c1', { namespace: 'nav', key: 'sections.connectors', back: 'returnTargets.connectors' }],
  ])('names %s', (path, label) => {
    expect(describeAppPath(path)).toEqual(label)
  })

  test.each(APP_ROUTE_URLS)('a way back from %s is one whole phrase in every language, its article bent with its preposition', (path) => {
    const back = describeAppPath(path)?.back
    if (!back) return
    for (const words of [en, de].map((dictionary) => getByPath(dictionary, `nav.${back}`))) {
      expect(words).toMatch(/^(Zurück|Back) /)
      expect(words).not.toMatch(/\bzu (dem|der)\b/)
    }
  })
})
