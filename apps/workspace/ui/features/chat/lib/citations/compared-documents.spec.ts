import { describe, expect, it } from 'vitest'
import type { CitedDocument } from './model'
import { withComparedDocuments } from './compared-documents'

const OLDER = '00000000-0000-4000-8000-0000000000d1'
const NEWER = '00000000-0000-4000-8000-0000000000d2'
const card = { type: 'revision_compare', older_id: OLDER, newer_id: NEWER, older_name: 'Grundriss_C.pdf', newer_name: 'Grundriss_D.pdf', page: 1, changes: [], summary: ['x'] }

describe('withComparedDocuments', () => {
  it('counts the compared sheets as what the answer rests on, each once', () => {
    expect(withComparedDocuments([], [card, card]).map(({ id, isNamedByCard }) => [id, isNamedByCard])).toEqual([[NEWER, true], [OLDER, true]])
  })

  it('leaves a sheet the answer cites itself as it is', () => {
    const cited = [{ id: 'cited', storedDocumentId: NEWER, title: 'D', fileName: 'Grundriss_D.pdf', loci: [] }] as unknown as CitedDocument[]
    expect(withComparedDocuments(cited, [card]).map(({ id }) => id)).toEqual(['cited', OLDER])
  })

  it('changes nothing without a comparison', () => {
    const cited: CitedDocument[] = []
    expect(withComparedDocuments(cited, undefined)).toBe(cited)
  })
})
