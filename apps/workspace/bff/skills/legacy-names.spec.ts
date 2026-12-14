/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import * as agent from '@/shared/vocabularies.generated'
import * as agentLegacyBrand from './legacy-brand-names.generated'
import {
  LEGACY_METADATA_KEYS,
  LEGACY_PLATFORM_SKILL_NAMES,
  LEGACY_SKILL_NAMES,
  findSkillNamed,
  readMetadata,
} from './legacy-names'

describe('retired platform skill names', () => {
  it('is the table the Python agent resolves with', () => {
    expect(LEGACY_SKILL_NAMES).toEqual(agent.LEGACY_SKILL_NAMES)
    expect(LEGACY_PLATFORM_SKILL_NAMES).toEqual(agentLegacyBrand.LEGACY_PLATFORM_SKILL_NAMES)
    expect(LEGACY_METADATA_KEYS).toEqual(agentLegacyBrand.LEGACY_METADATA_KEYS)
  })
})

describe('house skills stored under their old names', () => {
  it('finds a stored row under either name, the exact name first', () => {
    const [[legacy, current]] = Object.entries(LEGACY_PLATFORM_SKILL_NAMES)
    expect(findSkillNamed([{ name: legacy, id: 'old' }], current)?.id).toBe('old')
    expect(findSkillNamed([{ name: legacy, id: 'old' }], legacy)?.id).toBe('old')
    expect(findSkillNamed([{ name: current, id: 'new' }], legacy)?.id).toBe('new')
    const both = [
      { name: legacy, id: 'old' },
      { name: current, id: 'new' },
    ]
    expect(findSkillNamed(both, current)?.id).toBe('new')
    expect(findSkillNamed(both, legacy)?.id).toBe('old')
    expect(findSkillNamed([{ name: legacy, id: 'old' }], 'excalidraw-sketch')).toBeUndefined()
  })
})

describe('metadata keys: readers take the new key and the old one, new winning', () => {
  const { agents: stored } = LEGACY_METADATA_KEYS

  it('reads a key from its new spelling, its old spelling, or prefers the new one', () => {
    expect(readMetadata({ agents: 'researcher' }, 'agents')).toBe('researcher')
    expect(readMetadata({ [stored]: 'deep_researcher' }, 'agents')).toBe('deep_researcher')
    expect(readMetadata({ agents: 'researcher', [stored]: 'deep_researcher' }, 'agents')).toBe('researcher')
    expect(readMetadata({}, 'agents')).toBeUndefined()
  })
})
