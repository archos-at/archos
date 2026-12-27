/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import {
  citationFromWire,
  citationsFromWireList,
  normalizeOrigin,
} from './wire-citation'
import type { WireCitationSource } from '../types'

const KB_WIRE: WireCitationSource = {
  content: '[KB] oib-rl_2_ausgabe_mai_2023.pdf, p.12',
  title: 'OIB-Richtlinie 2',
  citation_key: 'oib-rl_2_ausgabe_mai_2023.pdf, p.12',
  collection: 'base_corpus',
  source_type: 'knowledge_layer',
  tool: 'knowledge_search',
  origin: 'kb',
  file_name: 'oib-rl_2_ausgabe_mai_2023.pdf',
  page: 12,
  kind: 'building_law',
  lane: 'building_law_oib',
  lane_label: 'OIB-Richtlinie',
  number: 1,
}

describe('normalizeOrigin', () => {
  test('accepts the three origin tokens, bracketed or bare', () => {
    expect(normalizeOrigin('kb')).toBe('kb')
    expect(normalizeOrigin('[RIS]')).toBe('ris')
    expect(normalizeOrigin(' Web ')).toBe('web')
  })

  test('rejects anything else', () => {
    expect(normalizeOrigin('project')).toBeUndefined()
    expect(normalizeOrigin(null)).toBeUndefined()
  })
})

describe('citationFromWire', () => {
  test('narrows an unknown kind instead of passing it through', () => {
    expect(citationFromWire({ ...KB_WIRE, kind: 'nonsense' }).kind).toBeUndefined()
  })

  test('drops a non-positive or fractional citation number', () => {
    expect(citationFromWire({ ...KB_WIRE, number: 0 }).number).toBeUndefined()
    expect(citationFromWire({ ...KB_WIRE, number: 1.5 }).number).toBeUndefined()
  })

  test('reads the German binding statuses an older pod or a stored row still carries', () => {
    expect(citationFromWire({ ...KB_WIRE, binding_status: 'verbindlich_erklaert' }).bindingStatus).toBe(
      'declared_binding',
    )
    expect(citationFromWire({ ...KB_WIRE, binding_status: 'unbekannt' }).bindingStatus).toBeUndefined()
  })

  test('reads the German lane and Punkt a stored citation still carries', () => {
    const citation = citationFromWire({ ...KB_WIRE, kind: 'building_law', lane: 'baurecht_oib', punkt: '3.5.2' })
    expect(citation.kind).toBe('building_law')
    expect(citation.lane).toBe('building_law_oib')
    expect(citation.clause).toBe('3.5.2')
  })

  test('reads a German kind as no kind: migration 0163 rewrote every stored one', () => {
    expect(citationFromWire({ ...KB_WIRE, kind: 'baurecht' }).kind).toBeUndefined()
  })
})

describe('citationFromWire — the stored document id', () => {
  const ID = '3f1c2a7e-9b4d-4c1e-8a2f-5d6e7f809a1b'
  const wire = (stored_document_id: string | null): WireCitationSource => ({
    content: '[KB] Plan.pdf, p.3',
    file_name: 'Plan.pdf',
    document_id: `doc:id:${stored_document_id}`,
    stored_document_id,
  })

  test('carries a document id, and drops anything else so the preview falls back to the name', () => {
    expect(citationFromWire(wire(ID)).storedDocumentId).toBe(ID)
    expect(citationFromWire(wire('Plan.pdf')).storedDocumentId).toBeUndefined()
    expect(citationFromWire(wire(null)).storedDocumentId).toBeUndefined()
  })
})

describe('citationsFromWireList', () => {
  test('normalizes every entry and skips non-objects', () => {
    const list = citationsFromWireList([KB_WIRE, null, 'nope', { url: 'https://example.com/a' }])
    expect(list).toHaveLength(2)
    expect(list?.[0].kind).toBe('building_law')
  })
})
