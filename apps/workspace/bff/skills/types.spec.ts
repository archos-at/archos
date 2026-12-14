/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { LEGACY_METADATA_KEYS } from './legacy-names'
import {
  createCategorySchema,
  createSkillSchema,
  isHiddenSkill,
  METADATA_CARDS,
  patchSkillSchema,
  preferredCardsOf,
} from './types'

describe('createSkillSchema / patchSkillSchema', () => {
  const valid = {
    name: 'my-skill',
    description: 'Does the thing.',
    body: '# Skill\n\nDo the thing.',
  }

  it('rejects a description over 1024 chars and a body over 32000 chars', () => {
    expect(() => createSkillSchema.parse({ ...valid, description: 'x'.repeat(1025) })).toThrow()
    expect(() => createSkillSchema.parse({ ...valid, body: 'x'.repeat(32001) })).toThrow()
  })

  it('rejects non-string metadata values and over-large metadata maps', () => {
    expect(() => createSkillSchema.parse({ ...valid, metadata: { note: 1 } })).toThrow()
    const big = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`k${i}`, 'v']))
    expect(() => createSkillSchema.parse({ ...valid, metadata: big })).toThrow()
  })
})

describe('preferredCardsOf', () => {
  it('parses the comma list, trimming and deduplicating', () => {
    expect(preferredCardsOf({})).toEqual([])
    expect(preferredCardsOf({ [METADATA_CARDS]: '' })).toEqual([])
    expect(preferredCardsOf({ [METADATA_CARDS]: ' calculation , stair_diagram ' })).toEqual([
      'calculation',
      'stair_diagram',
    ])
    expect(preferredCardsOf({ [METADATA_CARDS]: 'calculation,calculation' })).toEqual([
      'calculation',
    ])
  })

  it('drops names the catalogue no longer offers, including system and retired cards', () => {
    expect(
      preferredCardsOf({ [METADATA_CARDS]: 'calculation,memory_proposal,gibt_es_nicht' })
    ).toEqual(['calculation'])
    expect(preferredCardsOf({ [METADATA_CARDS]: 'summary,verdict_header,legal_basis' })).toEqual([])
  })
})

describe('createSkillSchema — grid-cards write boundary', () => {
  const valid = { name: 'my-skill', description: 'Does the thing.', body: 'Do the thing.' }

  it('accepts known card types', () => {
    const parsed = createSkillSchema.parse({
      ...valid,
      metadata: { [METADATA_CARDS]: 'calculation,stair_diagram' },
    })
    expect(parsed.metadata?.[METADATA_CARDS]).toBe('calculation,stair_diagram')
  })

  it('rejects unknown card types and system cards', () => {
    expect(() =>
      createSkillSchema.parse({ ...valid, metadata: { [METADATA_CARDS]: 'gibt_es_nicht' } })
    ).toThrow(/gibt_es_nicht/)
    expect(() =>
      createSkillSchema.parse({ ...valid, metadata: { [METADATA_CARDS]: 'memory_proposal' } })
    ).toThrow(/memory_proposal/)
    expect(() =>
      patchSkillSchema.parse({ metadata: { [METADATA_CARDS]: 'summary,document_grid' } })
    ).toThrow(/document_grid/)
  })

  it('treats an empty value as no preference rather than an error', () => {
    expect(() => createSkillSchema.parse({ ...valid, metadata: { [METADATA_CARDS]: '' } })).not.toThrow()
  })

  it('validates a card list written under the stored spelling the same way', () => {
    expect(() =>
      createSkillSchema.parse({ ...valid, metadata: { [LEGACY_METADATA_KEYS.cards]: 'gibt_es_nicht' } })
    ).toThrow(/gibt_es_nicht/)
  })
})

describe('a skill with only the new keys reads the same as one with only the old', () => {
  it('reads hidden and cards alike', () => {
    const fresh = { hidden: 'true', cards: 'calculation' }
    const stored = Object.fromEntries(
      Object.entries(fresh).map(([key, value]) => [LEGACY_METADATA_KEYS[key as keyof typeof LEGACY_METADATA_KEYS], value]),
    )
    for (const metadata of [fresh, stored]) {
      expect(isHiddenSkill(metadata)).toBe(true)
      expect(preferredCardsOf(metadata)).toEqual(['calculation'])
    }
  })
})

describe('createCategorySchema', () => {
  it('constrains sortOrder to the Postgres 32-bit integer range', () => {
    expect(createCategorySchema.parse({ name: 'a', sortOrder: 2147483647 }).sortOrder).toBe(
      2147483647,
    )
    expect(createCategorySchema.parse({ name: 'a', sortOrder: -2147483648 }).sortOrder).toBe(
      -2147483648,
    )
    expect(() => createCategorySchema.parse({ name: 'a', sortOrder: 2147483648 })).toThrow()
    expect(() => createCategorySchema.parse({ name: 'a', sortOrder: 1.5 })).toThrow()
  })
})
