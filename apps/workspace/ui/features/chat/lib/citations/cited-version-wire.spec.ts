/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import { encodeBackendSources } from '@/lib/conversations/agent-answer-metadata'
import { citationFromWire } from '../wire-citation'
import type { WireCitationSource } from '../../types'
import { decodeCitations, encodeCitations } from './index'

const VERSION = { id: 'cccccccc-0000-4000-8000-000000000002', number: 2, content_hash: 'sha256:ab12' }

const READ: WireCitationSource = {
  number: 1,
  content: '[KB] Plan.pdf, p.2',
  citation_key: 'Plan.pdf, p.2',
  title: 'Plan.pdf',
  file_name: 'Plan.pdf',
  page: 2,
  kind: 'project',
  stored_document_id: 'bbbbbbbb-0000-4000-8000-00000000000b',
  tool: 'read_file',
  version: VERSION,
}

const AT = new Date('2026-12-15T09:00:00Z')

describe('the version a passage was read from travels with its citation', () => {
  test('the live normalizer keeps it', () => {
    expect(citationFromWire(READ).line?.version).toEqual(VERSION)
  })

  test('the browser’s stored payload gives it back', () => {
    const stored = encodeCitations([citationFromWire(READ)])
    expect(decodeCitations(JSON.parse(JSON.stringify(stored)), AT)?.[0]?.line?.version).toEqual(VERSION)
  })

  test('the BFF’s stored payload keeps it, for an answer no browser was there to store', () => {
    const stored = encodeBackendSources([READ])
    expect(decodeCitations(stored, AT)?.[0]?.line?.version).toEqual(VERSION)
  })

  test('a malformed version is dropped on its own, never the source', () => {
    const bent = { ...READ, version: { id: 'not-a-uuid', number: 2 } } as unknown as WireCitationSource
    const citation = citationFromWire(bent)
    expect(citation.line?.version).toBeUndefined()
    expect(citation.storedDocumentId).toBe(READ.stored_document_id)
  })

  test('a version named only by the hash the search read keeps that hash', () => {
    const indexed = { content_hash: 'sha256:ab12' }
    expect(citationFromWire({ ...READ, version: indexed }).line?.version).toEqual(indexed)
  })

  test('a version with a number but neither id nor hash is dropped', () => {
    const bent = { ...READ, version: { number: 2 } } as unknown as WireCitationSource
    expect(citationFromWire(bent).line?.version).toBeUndefined()
  })

  test('a citation stored before versions were cited carries none', () => {
    expect(citationFromWire({ ...READ, version: undefined }).line).toBeUndefined()
  })
})
