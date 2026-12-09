/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { collectionFileRef, collectionFileUrl } from './collection-file-ref'

const row = {
  id: 'doc_7',
  collectionName: 'proj_abc',
  filename: 'brandschutz-gutachten-2026-08-20.pdf',
  authoredByProducer: null,
  publishedVersionId: null,
} as const

const publishedAgent = {
  id: 'doc_1',
  collectionName: 'proj_abc',
  filename: 'generated/doc_1/aktenvermerk-2026-09-01.md',
  authoredBy: 'agent',
  authoredByProducer: 'agent_document',
  publishedVersionId: 'ver_2',
} as const

describe('collectionFileRef', () => {
  it('names the pair for a row a person uploaded, with its document id', () => {
    expect(collectionFileRef({ ...row, authoredBy: 'user' })).toMatchObject({
      collectionName: 'proj_abc',
      filename: 'brandschutz-gutachten-2026-08-20.pdf',
      documentId: 'doc_7',
    })
  })

  it('names the pair for a person’s row whatever its version pointer says', () => {
    expect(collectionFileRef({ ...row, authoredBy: 'user', publishedVersionId: 'ver_1' })).not.toBeNull()
    expect(collectionFileRef({ ...row, authoredBy: 'user', publishedVersionId: null })).not.toBeNull()
  })

  it('refuses a row a machine wrote, however ordinary the pair looks', () => {
    expect(collectionFileRef({ ...row, authoredBy: 'agent' })).toBeNull()
  })

  it('names the pair for a PUBLISHED agent document', () => {
    expect(collectionFileRef(publishedAgent)).toMatchObject({
      collectionName: 'proj_abc',
      filename: 'generated/doc_1/aktenvermerk-2026-09-01.md',
    })
  })

  it('reads who wrote it from the producer, not the name, so a row not yet renamed is still indexed', () => {
    expect(collectionFileRef({ ...publishedAgent, filename: 'piloti/doc_1/aktenvermerk-2026-09-01.md' })).toMatchObject({
      filename: 'piloti/doc_1/aktenvermerk-2026-09-01.md',
    })
  })

  it('refuses an agent draft: nothing was ever published', () => {
    expect(collectionFileRef({ ...publishedAgent, publishedVersionId: null })).toBeNull()
  })

  it('refuses a published row of a producer that is never indexed, whatever its name says', () => {
    for (const authoredByProducer of ['deep_research', 'diagram_svg', 'diagram_pdf', null]) {
      expect(collectionFileRef({ ...publishedAgent, authoredByProducer }), String(authoredByProducer)).toBeNull()
    }
  })
})

describe('the URL builders', () => {
  const ref = collectionFileRef({ ...row, authoredBy: 'user' })
  if (!ref) throw new Error('unreachable: the fixture row is human-authored')

  it('tells two documents of one name in different folders apart, on every per-file endpoint', () => {
    const inDraft = collectionFileRef({ ...row, id: 'doc_entwurf', filename: 'Plan.pdf', authoredBy: 'user' })
    const inSubmission = collectionFileRef({ ...row, id: 'doc_einreichung', filename: 'Plan.pdf', authoredBy: 'user' })
    if (!inDraft || !inSubmission) throw new Error('unreachable: the fixture rows are human-authored')

    for (const suffix of ['/tags', '/display-title', '/folder-path', '/visual-details', '/file-name']) {
      expect(collectionFileUrl('http://backend:8000', inDraft, suffix)).toBe(
        `http://backend:8000/v1/collections/proj_abc/documents/by-id/doc_entwurf${suffix}`,
      )
      expect(collectionFileUrl('http://backend:8000', inSubmission, suffix)).toBe(
        `http://backend:8000/v1/collections/proj_abc/documents/by-id/doc_einreichung${suffix}`,
      )
    }
  })

  it('falls back to the name only for a ref that carries no document id', () => {
    expect(collectionFileUrl('http://backend:8000', { ...ref, documentId: null }, '/visual-details')).toBe(
      'http://backend:8000/v1/collections/proj_abc/documents/brandschutz-gutachten-2026-08-20.pdf/visual-details',
    )
  })

  it('percent-encodes every segment, so neither a name nor an id can leave its collection', () => {
    const awkward = collectionFileRef({
      id: 'doc/2',
      collectionName: 'proj_a b',
      filename: 'Schnitt A-A/EG.pdf',
      authoredBy: 'user',
      authoredByProducer: null,
      publishedVersionId: null,
    })
    if (!awkward) throw new Error('unreachable: the fixture row is human-authored')

    expect(collectionFileUrl('http://backend:8000', awkward, '/tags')).toBe(
      'http://backend:8000/v1/collections/proj_a%20b/documents/by-id/doc%2F2/tags',
    )
    expect(collectionFileUrl('http://backend:8000', { ...awkward, documentId: null }, '/tags')).toBe(
      'http://backend:8000/v1/collections/proj_a%20b/documents/Schnitt%20A-A%2FEG.pdf/tags',
    )
  })
})
