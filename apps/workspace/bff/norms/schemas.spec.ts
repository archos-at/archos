/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import {
  normEntrySchema,
  normRegistryEnvelopeSchema,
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
        states: { vienna: 'Wien', outside_austria: null },
        entries: [
          validEntry,
          { id: 'ma37', title: 'MA 37', short: 'MA 37', rank: 'authority_info', verify: null },
        ],
      },
    }
    const parsed = normRegistryEnvelopeSchema.parse(envelope)
    expect(parsed.registry.entries).toHaveLength(2)
    expect(parsed.registry.states.outside_austria).toBeNull()
  })
})
