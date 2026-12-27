// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { buildCitationModel, resolveCitationTarget } from './index'
import { citationFromWire } from '../wire-citation'

const OIB = 'oib-rl-2-2023-text-80c174ce27a0.pdf'
const CORPUS_ID = '4fa70c30-4935-5918-a250-cc9005c212cc'

const fromSaved = (wire: Record<string, unknown>) => {
  const [built] = buildCitationModel({ citations: [citationFromWire({ content: `[KB] ${OIB}, p.4`, ...wire }, { isCited: true })] })
  if (!built) throw new Error('fixture produced no document')
  return built
}

describe('a saved citation of the shared building-law corpus', () => {
  test('opens its file at the cited page, though the answer saved the id the corpus keeps it under', () => {
    const doc = fromSaved({
      shelf: 'base',
      collection: 'base_corpus',
      file_name: OIB,
      citation_key: `${OIB}, p.4`,
      page: 4,
      document_id: `doc:id:${CORPUS_ID}`,
      stored_document_id: CORPUS_ID,
      public_url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien1/richtlinien/oib-richtlinien-2023/',
    })

    const target = resolveCitationTarget(doc, { storedDocuments: [], baseCorpusFiles: [OIB] })

    expect(target).toMatchObject({ kind: 'document', page: 4, document: { type: 'base', fileName: OIB } })
  })

  test('a project file keeps its stored id, so it opens as that file and never as a corpus file of its name', () => {
    const doc = fromSaved({
      shelf: 'project',
      collection: 'proj_1',
      file_name: OIB,
      citation_key: `${OIB}, p.4`,
      page: 4,
      stored_document_id: CORPUS_ID,
    })

    expect(doc.storedDocumentId).toBe(CORPUS_ID)
    expect(resolveCitationTarget(doc, { storedDocuments: [], baseCorpusFiles: [OIB] }).kind).not.toBe('document')
  })
})
