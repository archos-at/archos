// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { skillDisplayName } from './display-name'

describe('skillDisplayName', () => {
  test('names a skill the way a person reads it, not by its slug', () => {
    expect(skillDisplayName('listen-abgleich')).toBe('Listen-Abgleich')
    expect(skillDisplayName('plan-checks')).toBe('Plan-Checks')
  })
})
