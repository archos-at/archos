/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearComplianceCache,
  readComplianceCache,
  writeComplianceCache,
  type CachedCompliance,
} from './compliance-cache'
const value = (label: string): CachedCompliance => ({
  compliance: [],
  complianceSummary: { subjects: 1, subjectsWithoutElements: 0, subjectsWithGaps: 0, elementsRead: 1, elementsUnread: 0 },
  complianceShoppingList: [{ path: label, elements: 1, rules: ['r'] }],
  truncated: false,
})

const model = (id: string, updatedAt = '2026-11-06T10:00:00.000Z') => ({
  id,
  updatedAt: new Date(updatedAt),
})

describe('the compliance cache', () => {
  beforeEach(() => clearComplianceCache())

  it('misses on a different model', () => {
    writeComplianceCache(model('m-1'), value('rev3'))

    expect(readComplianceCache(model('m-2'))).toBeNull()
  })

  it('misses once the same model has been extracted again', () => {
    writeComplianceCache(model('m-1', '2026-11-06T10:00:00.000Z'), value('old'))

    expect(readComplianceCache(model('m-1', '2026-11-06T10:05:00.000Z'))).toBeNull()
  })

  it('carries the truncation flag through, so the warning survives a hit', () => {
    writeComplianceCache(model('m-1'), { ...value('a'), truncated: true })

    expect(readComplianceCache(model('m-1'))?.truncated).toBe(true)
  })

  it('expires an entry after an hour', () => {
    const t0 = 1_000_000
    writeComplianceCache(model('m-1'), value('a'), t0)

    expect(readComplianceCache(model('m-1'), t0 + 59 * 60 * 1000)).not.toBeNull()
    expect(readComplianceCache(model('m-1'), t0 + 61 * 60 * 1000)).toBeNull()
  })

  it('evicts the least recently READ, not the oldest written', () => {
    for (let i = 0; i < 64; i += 1) writeComplianceCache(model(`m-${i}`), value(`v${i}`))
    expect(readComplianceCache(model('m-0'))).not.toBeNull()
    writeComplianceCache(model('m-new'), value('new'))

    expect(readComplianceCache(model('m-0'))).not.toBeNull()
    expect(readComplianceCache(model('m-1'))).toBeNull()
  })

  it('never grows past its cap', () => {
    for (let i = 0; i < 200; i += 1) writeComplianceCache(model(`m-${i}`), value(`v${i}`))

    const present = Array.from({ length: 200 }, (_, i) =>
      readComplianceCache(model(`m-${i}`))
    ).filter(Boolean)
    expect(present).toHaveLength(64)
  })
})
