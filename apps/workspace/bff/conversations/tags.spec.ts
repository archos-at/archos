/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest'
import {
  canonicalConversationTagKey,
  isConversationTagKey,
  LEGACY_CONVERSATION_TAG_KEYS,
  normalizeConversationTags,
} from './tags'

describe('conversation tags vocabulary', () => {
  it('maps every key stored before the English names onto the vocabulary, and never lists one as current', () => {
    for (const [legacy, mapped] of Object.entries(LEGACY_CONVERSATION_TAG_KEYS)) {
      expect(isConversationTagKey(legacy), legacy).toBe(false)
      expect(isConversationTagKey(mapped), legacy).toBe(true)
      expect(canonicalConversationTagKey(legacy)).toBe(mapped)
    }
    expect(normalizeConversationTags(['statik', 'structural', 'allgemein'])).toEqual(['structural', 'general'])
    expect(canonicalConversationTagKey('hygiene')).toBe('hygiene')
  })

  it('keeps only known keys, lowercased and trimmed', () => {
    expect(normalizeConversationTags(['Brandschutz', ' schallschutz ', 'nope'])).toEqual([
      'fire_safety',
      'sound_insulation',
    ])
  })

  it('de-duplicates while preserving first-seen order', () => {
    expect(normalizeConversationTags(['energy', 'structural', 'energy'])).toEqual(['energy', 'structural'])
  })
})
