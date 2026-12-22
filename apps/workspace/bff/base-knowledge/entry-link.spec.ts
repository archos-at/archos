// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { baseKnowledgeEntryOf } from './entry-link'

describe('a link into Normen & Richtlinien', () => {
  it('reads the entry back from either link, and nothing from elsewhere', () => {
    expect(baseKnowledgeEntryOf('/app/base-knowledge?entry=edition%201')).toBe('edition 1')
    expect(baseKnowledgeEntryOf('/app/base-knowledge?file=edition_2')).toBe('edition_2')
    expect(baseKnowledgeEntryOf('/app/base-knowledge')).toBeNull()
    expect(baseKnowledgeEntryOf('/app/office-shelf?entry=x')).toBeNull()
    expect(baseKnowledgeEntryOf(null)).toBeNull()
  })
})
