/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { APP_ROUTE_URLS } from './app-routes'
import { describeAppPath } from './describe-path'
import { en } from '@/i18n/dictionaries'
import { getByPath } from '@/i18n/translate'

describe('describeAppPath', () => {
  test.each(APP_ROUTE_URLS)('what it calls %s is a text in the dictionary', (path) => {
    const label = describeAppPath(path)
    if (label) expect(typeof getByPath(en, `${label.namespace}.${label.key}`)).toBe('string')
  })

  test.each([
    ['/app/projects', 'projectSwitcher.projects'],
    ['/app/projects/p1', 'returnTargets.project'],
    ['/app/projects/p1/files', 'sections.files'],
    ['/app/projects/p1/members', 'returnTargets.members'],
    ['/app/organization/connectors', 'returnTargets.organization'],
    ['/app/profile', 'returnTargets.profile'],
    ['/app/profile/connectors?connector=c1', 'returnTargets.connectors'],
  ])('names %s', (path, key) => {
    expect(describeAppPath(path)).toEqual({ namespace: 'nav', key })
  })
})
