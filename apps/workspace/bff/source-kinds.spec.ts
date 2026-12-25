/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { chatCopy } from '@/i18n/namespaces/chat'
import {
  CITATION_KEY_QUALIFIERS,
  SHELVES,
  accentForLane,
  asShelf,
  asSourceKind,
  authorityTag,
  kindForLane,
  modernizeLane,
  scopeForQualifier,
  type Shelf,
  type SourceKind,
} from './source-kinds'

describe('asSourceKind', () => {
  test('accepts the four canonical kinds', () => {
    for (const k of ['building_law', 'office', 'project', 'web'] as SourceKind[]) {
      expect(asSourceKind(k)).toBe(k)
    }
  })

  test('rejects unknown / empty values', () => {
    expect(asSourceKind('law')).toBeUndefined()
    expect(asSourceKind('')).toBeUndefined()
    expect(asSourceKind(null)).toBeUndefined()
    expect(asSourceKind(undefined)).toBeUndefined()
  })
})

describe('the German spellings a stored lane still carries', () => {
  test('a lane reads as its English key, and still means the same kind and tag', () => {
    expect(modernizeLane('baurecht_oib_leitfaden')).toBe('building_law_oib_guide')
    expect(modernizeLane('norm_extern')).toBe('external_standard')
    expect(kindForLane('baurecht_land')).toBe('building_law')
    expect(kindForLane('behoerde')).toBe('building_law')
    expect(authorityTag('norm_extern')).toBe('ÖNORM')
    expect(authorityTag('baurecht_oib')).toBe('OIB')
    expect(modernizeLane('building_law_oib')).toBe('building_law_oib')
  })
})

describe('authorityTag', () => {
  test('distinguishes OIB from RIS within the Baurecht family', () => {
    expect(authorityTag('building_law_oib')).toBe('OIB')
    expect(authorityTag('building_law_oib_guide')).toBe('OIB')
    expect(authorityTag('building_law_ris')).toBe('RIS')
    expect(authorityTag('building_law_federal')).toBe('RIS')
    expect(authorityTag('building_law_ordinance')).toBe('RIS')
  })

  test('tags external norms and authority info distinctly', () => {
    expect(authorityTag('external_standard')).toBe('ÖNORM')
    expect(authorityTag('authority')).toBe('Behörde')
  })

  test('office/project/web carry no authority tag', () => {
    expect(authorityTag('office')).toBeNull()
    expect(authorityTag('project')).toBeNull()
    expect(authorityTag('web')).toBeNull()
    expect(authorityTag(null)).toBeNull()
  })

  test('an unclassified document does not claim to be an Austrian legal source', () => {
    expect(authorityTag('building_law_base')).toBeNull()
  })
})

describe('the agent-authored lane', () => {
  const lanes = ['office_agent', modernizeLane('buero_piloti')]

  test('is a sub-label inside the office kind, never a kind of its own, under its old key too', () => {
    for (const lane of lanes) {
      expect(kindForLane(lane)).toBe('office')
      expect(asSourceKind(lane)).toBeUndefined()
    }
  })

  test('carries no authority tag — it is not a rung of the legal ladder', () => {
    for (const lane of lanes) expect(authorityTag(lane)).toBeNull()
  })
})

describe('the mail lanes', () => {
  test("are sub-labels inside the shelf's kind, never a kind of their own", () => {
    expect(kindForLane('project_mail')).toBe('project')
    expect(kindForLane('office_mail')).toBe('office')
    expect(asSourceKind('project_mail')).toBeUndefined()
  })

  test('carry no authority tag, whoever sent the mail', () => {
    expect(authorityTag('project_mail')).toBeNull()
    expect(authorityTag('office_mail')).toBeNull()
    expect(accentForLane('project_mail', 'project')).toBe('project')
  })
})

describe('Shelf (ADR-0047)', () => {
  test('is exactly the five wire shelves', () => {
    expect([...SHELVES]).toEqual(['office_shelf', 'project', 'session', 'base', 'personal'])
  })

  test('accepts a shelf the wire states, case- and whitespace-tolerantly', () => {
    for (const shelf of SHELVES) expect(asShelf(shelf)).toBe(shelf)
    expect(asShelf(' Session ')).toBe('session')
  })

  test('an unknown or missing shelf is UNKNOWN — never a default', () => {
    expect(asShelf('building_law')).toBeUndefined()
    expect(asShelf('projekt')).toBeUndefined()
    expect(asShelf('archiv_org1')).toBeUndefined()
    expect(asShelf('archiv')).toBeUndefined()
    expect(asShelf('')).toBeUndefined()
    expect(asShelf(null)).toBeUndefined()
    expect(asShelf(undefined)).toBeUndefined()
  })
})

describe('the shelf labels in the dictionary', () => {
  test('every shelf has a distinct label, in both languages', () => {
    for (const dictionary of [chatCopy.messages.de.sourceTabs.shelves, chatCopy.messages.en.sourceTabs.shelves]) {
      const labels = SHELVES.map((shelf: Shelf) => dictionary[shelf])
      expect(labels.every((label) => typeof label === 'string' && label.length > 0)).toBe(true)
      expect(new Set(labels).size).toBe(SHELVES.length)
    }
  })
})

describe('scopeForQualifier (citation keys — the versioned fallback)', () => {
  test('every qualifier a writer can emit parses back to its shelf', () => {
    for (const [qualifier, shelf] of CITATION_KEY_QUALIFIERS) {
      expect(scopeForQualifier(qualifier)).toBe(shelf)
    }
    expect(CITATION_KEY_QUALIFIERS.map(([, shelf]) => shelf)).toEqual([
      'office_shelf',
      'project',
      'base',
      'session',
      'personal',
      'office_shelf',
      'office_shelf',
    ])
  })

  test('the archiv shelf is written „Bürobibliothek" and still read under its old name', () => {
    expect(CITATION_KEY_QUALIFIERS[0]).toEqual(['Bürobibliothek', 'office_shelf'])
    expect(scopeForQualifier('Bürobibliothek')).toBe('office_shelf')
    expect(scopeForQualifier('Büroablage')).toBe('office_shelf')
    expect(scopeForQualifier('Büroarchiv')).toBe('office_shelf')
  })

  test('the shelf label the reader sees is the qualifier the backend writes', () => {
    expect(chatCopy.messages.de.sourceTabs.shelves.office_shelf).toBe(CITATION_KEY_QUALIFIERS[0][0])
    expect(chatCopy.messages.en.sourceTabs.shelves.office_shelf).toBe('Office library')
  })

  test('every shelf is reachable from a key, so no key can go unread', () => {
    const qualified = new Set(CITATION_KEY_QUALIFIERS.map(([, shelf]) => shelf))
    for (const shelf of SHELVES) expect(qualified.has(shelf)).toBe(true)
  })

  test('qualifiers are matched case-insensitively', () => {
    expect(scopeForQualifier('projektwissen')).toBe('project')
    expect(scopeForQualifier('  BÜROARCHIV  ')).toBe('office_shelf')
    expect(scopeForQualifier('private sitzung')).toBe('session')
    expect(scopeForQualifier('Internal')).toBeUndefined()
    expect(scopeForQualifier('')).toBeUndefined()
    expect(scopeForQualifier(null)).toBeUndefined()
  })
})
