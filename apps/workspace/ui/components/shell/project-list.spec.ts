/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'

import { projectInitials } from './project-list'

describe('projectInitials', () => {
  test('keeps German letters', () => {
    expect(projectInitials('Bürohaus Änderung')).toBe('BÄ')
  })

  test('skips words that do not start with a letter', () => {
    expect(projectInitials('2024-017 Wohnhaus Leitner')).toBe('WL')
  })
})
