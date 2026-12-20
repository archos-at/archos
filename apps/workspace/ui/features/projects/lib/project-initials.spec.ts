/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'

import { projectInitials } from './project-initials'

describe('projectInitials', () => {
  test('keeps German letters', () => {
    expect(projectInitials('Bürohaus Änderung')).toBe('BÄ')
  })
})
