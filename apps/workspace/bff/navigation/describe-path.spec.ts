/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { describeAppPath } from './describe-path'
import { en } from '@/i18n/dictionaries'
import { getByPath } from '@/i18n/translate'

describe('describeAppPath', () => {
  test('every label it can return resolves to a real string in the dictionary', () => {
    const paths = [
      '/app/projects',
      '/app/projects/p1',
      '/app/projects/p1/chat',
      '/app/projects/p1/files',
      '/app/projects/p1/knowledge',
      '/app/projects/p1/history',
      '/app/projects/p1/skills',
      '/app/projects/p1/jobs',
      '/app/projects/p1/intake',
      '/app/projects/p1/settings',
      '/app/projects/p1/research',
      '/app/projects/p1/members',
      '/app/projects/p1/model',
      '/app/office-shelf',
      '/app/inbox',
      '/app/chat',
      '/app/organization',
      '/app/platform',
      '/app/profile',
    ]
    for (const path of paths) {
      const label = describeAppPath(path)
      expect(label, path).not.toBeNull()
      expect(typeof getByPath(en, `${label!.namespace}.${label!.key}`), path).toBe('string')
    }
  })
})
