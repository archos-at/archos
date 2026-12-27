/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { excerptAround } from './excerpt'

const long = `${'Vorne steht viel Text. '.repeat(12)}Die Brandschutztür im Stiegenhaus fehlt. ${'Hinten auch. '.repeat(12)}`

describe('excerptAround', () => {
  it('keeps the term in view, any case, and marks both cuts', () => {
    const excerpt = excerptAround(long, 'BRANDSCHUTZTÜR', 80)
    expect(excerpt.length).toBeLessThanOrEqual(80)
    expect(excerpt).toContain('Brandschutztür')
    expect(excerpt.startsWith('…')).toBe(true)
    expect(excerpt.endsWith('…')).toBe(true)
  })
})
