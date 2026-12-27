/**
 * @vitest-environment node
 */
import { discriminatedOptions } from '@/lib/api/zod-union'
import { describe, expect, test } from 'vitest'
import { answerCardSchema } from '@/shared/cards/schemas'
import {
  CARD_CATALOG,
  SYSTEM_CARD_TYPES,
  formatPreferredCardTypes,
  isSelectableCardType,
  parsePreferredCardTypes,
  searchCardCatalog,
} from './card-catalog'

describe('card catalogue extraction', () => {
  test('covers the generated union minus the withheld cards', () => {
    const union = [...discriminatedOptions(answerCardSchema).keys()]
    expect(CARD_CATALOG).toHaveLength(union.length - SYSTEM_CARD_TYPES.length)
    for (const type of union) {
      if ((SYSTEM_CARD_TYPES as readonly unknown[]).includes(type)) continue
      expect(CARD_CATALOG.map((entry) => entry.type)).toContain(type)
    }
  })

  test('excludes the system cards the backend also withholds', () => {
    for (const type of SYSTEM_CARD_TYPES) {
      expect(discriminatedOptions(answerCardSchema).has(type)).toBe(true)
      expect(CARD_CATALOG.some((entry) => entry.type === type)).toBe(false)
      expect(isSelectableCardType(type)).toBe(false)
    }
  })

  test('search matches the type and the description', () => {
    expect(searchCardCatalog('egress').map((e) => e.type)).toEqual(['egress_diagram'])
    expect(searchCardCatalog('escape').map((e) => e.type)).toContain('egress_diagram')
    expect(searchCardCatalog('  ')).toEqual(CARD_CATALOG)
    expect(searchCardCatalog('nichts dergleichen')).toEqual([])
  })
})

describe('grid-cards value round-trip', () => {
  test('parses a stored value, trimming and deduplicating', () => {
    expect(parsePreferredCardTypes(undefined)).toEqual([])
    expect(parsePreferredCardTypes('')).toEqual([])
    expect(parsePreferredCardTypes(' calculation , stair_diagram ')).toEqual([
      'calculation',
      'stair_diagram',
    ])
    expect(parsePreferredCardTypes('calculation,calculation')).toEqual(['calculation'])
  })

  test('drops names the catalogue no longer offers', () => {
    expect(parsePreferredCardTypes('calculation,memory_proposal,gibt_es_nicht')).toEqual([
      'calculation',
    ])
    expect(parsePreferredCardTypes('summary,legal_basis,condition_tree')).toEqual([])
  })

  test('format is the inverse of parse', () => {
    const stored = formatPreferredCardTypes(['calculation', 'stair_diagram'])
    expect(stored).toBe('calculation,stair_diagram')
    expect(parsePreferredCardTypes(stored)).toEqual(['calculation', 'stair_diagram'])
  })
})
