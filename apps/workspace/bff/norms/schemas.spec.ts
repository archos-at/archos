/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import {
  normEntrySchema,
  normsFileSchema,
  putNormRegistryBodySchema,
} from './schemas'

const validEntry = {
  id: 'oib-rl2-2023',
  title: 'OIB-Richtlinie 2 — Brandschutz (Ausgabe 2023)',
  short: 'OIB-RL 2',
  rank: 'ordinance',
  federal_state: 'Wien',
  topics: ['Brandschutz', 'Fluchtwege'],
  relevance: 'hoch',
  application: 'LrKons',
  document_number: 'NOR40251234',
  citation_url: 'https://ris.example/cite',
  full_law_url: 'https://ris.example/full',
  aliases: ['Richtlinie 2'],
  binding_note: 'Verbindlich in Wien.',
  review_note: 'Neuauflage 2024 prüfen.',
  verify: { title_query: 'OIB Richtlinie 2', exclude: ['Salzburg'], statute_number: '20000123' },
  verified_at: '2026-01-15',
}

describe('normEntrySchema', () => {
  it('reads the German ranks a stored registry still carries', () => {
    expect(normEntrySchema.parse({ ...validEntry, rank: 'landesgesetz' }).rank).toBe('state_law')
    expect(normEntrySchema.parse({ ...validEntry, rank: 'behoerdliche_info' }).rank).toBe('authority_info')
    expect(normEntrySchema.parse({ ...validEntry, rank: 'norm_extern' }).rank).toBe('external_standard')
  })
})

describe('normsFileSchema', () => {
  it('round-trips the CountryProfile override fields verbatim', () => {
    const input = {
      version: 1 as const,
      corpus_collection: 'de_knowledge',
      language: 'de-DE',
      states: { bayern: 'Bayern', ausserhalb: null },
      corpus_note: 'Korpus-Hinweis',
      doctrine: 'Custom doctrine',
      parcel_tags: ['Bebauungsplan'],
      entries: [validEntry],
    }
    const parsed = normsFileSchema.parse(input)
    expect(parsed.corpus_collection).toBe('de_knowledge')
    expect(parsed.language).toBe('de-DE')
    expect(parsed.states).toEqual({ bayern: 'Bayern', ausserhalb: null })
    expect(parsed.corpus_note).toBe('Korpus-Hinweis')
    expect(parsed.doctrine).toBe('Custom doctrine')
    expect(parsed.parcel_tags).toEqual(['Bebauungsplan'])
  })
})

describe('backend null contract (regression: Register konnte nicht geladen werden)', () => {
  it('parses an entry whose verify seed is null (pydantic VerifySeed | None)', () => {
    const parsed = normEntrySchema.parse({
      id: 'ma37-merkblaetter',
      title: 'MA 37 Merkblätter',
      short: 'MA 37',
      rank: 'authority_info',
      federal_state: 'Wien',
      source_url: 'https://www.wien.gv.at/x',
      binding_note: null,
      review_note: null,
      verify: null,
    })
    expect(parsed.verify).toBeNull()
    expect(parsed.id).toBe('ma37-merkblaetter')
  })

  it('parses the full GET envelope shape with a null-verify entry present', () => {
    const envelope = {
      version: 1,
      registry: {
        version: 1,
        corpus_collection: 'base_corpus',
        language: '',
        states: { wien: 'Wien', ausserhalb_oesterreichs: null },
        corpus_note: '',
        doctrine: '',
        parcel_tags: [],
        entries: [
          validEntry,
          { id: 'ma37', title: 'MA 37', short: 'MA 37', rank: 'authority_info', verify: null },
        ],
      },
    }
    const parsed = putNormRegistryBodySchema.parse(envelope)
    expect(parsed.registry.entries).toHaveLength(2)
    expect(parsed.registry.states.outside_austria).toBeNull()
  })
})

describe('a registry stored before the English names', () => {
  it('reads `bundesland` as `federal_state` and the German tokens of `states` as English ones', () => {
    const parsed = putNormRegistryBodySchema.parse({
      version: 1,
      registry: {
        version: 1,
        states: { wien: 'Wien', ausserhalb_oesterreichs: null },
        entries: [{ id: 'bo-wien', title: 'Bauordnung für Wien', short: 'BO', rank: 'state_law', bundesland: 'Wien' }],
      },
    })
    expect(parsed.registry.entries[0]).toMatchObject({ federal_state: 'Wien' })
    expect(parsed.registry.entries[0]).not.toHaveProperty('bundesland')
    expect(parsed.registry.states).toEqual({ vienna: 'Wien', outside_austria: null })
  })
})
