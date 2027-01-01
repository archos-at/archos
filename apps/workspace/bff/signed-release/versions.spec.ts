import { describe, expect, it } from 'vitest'
import { isLaterVersion } from './versions'

describe('versions', () => {
  it.each([
    ['0.1.0.148', '0.1.0', true],
    ['0.1.10', '0.1.9', true],
    ['0.1', '0.1.0', false],
    ['1.0', 'x', false],
  ])('%s after %s: %s', (one, other, later) => expect(isLaterVersion(one, other)).toBe(later))
})
