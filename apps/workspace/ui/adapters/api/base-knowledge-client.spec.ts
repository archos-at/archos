import { describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { shelfGet } from '@/test-utils/shelf-handlers'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { listShelfCandidates, removeBaseKnowledge } from './base-knowledge-client'

const normsOnPages = (...pages: string[][]) =>
  http.get('*/api/base-knowledge', ({ request }) => {
    const page = Number(new URL(request.url).searchParams.get('cursor') ?? 0)
    return HttpResponse.json({
      entries: pages[page].map((documentId) => ({ documentId })),
      nextCursor: page + 1 < pages.length ? String(page + 1) : null,
    })
  })

describe('listShelfCandidates', () => {
  it('offers a file already filed under the standards folder, which the Bürobibliothek lists only when asked', async () => {
    server.use(
      normsOnPages([]),
      shelfGet('office_shelf', '/api/documents', ({ request }) =>
        HttpResponse.json({
          documents:
            new URL(request.url).searchParams.get('includeStandards') === 'true'
              ? [{ id: 'a1', filename: 'Detail.pdf' }, { id: 'n1', filename: 'Brandschutz-Richtlinie.pdf' }]
              : [{ id: 'a1', filename: 'Detail.pdf' }],
        })
      )
    )

    expect(await listShelfCandidates()).toEqual([
      { id: 'a1', name: 'Detail.pdf' },
      { id: 'n1', name: 'Brandschutz-Richtlinie.pdf' },
    ])
  })

  it('leaves out every file that already is a norm, whatever page of the norms it is on', async () => {
    server.use(
      normsOnPages(['n1'], ['n2']),
      shelfGet('office_shelf', '/api/documents', () =>
        HttpResponse.json({
          documents: [
            { id: 'n1', filename: 'OENORM_B_1600.pdf' },
            { id: 'a1', filename: 'Detail.pdf' },
            { id: 'n2', filename: 'OENORM_B_5371.pdf' },
          ],
        })
      )
    )

    expect(await listShelfCandidates()).toEqual([{ id: 'a1', name: 'Detail.pdf' }])
  })
})

describe('removeBaseKnowledge', () => {
  it('tells what remembers documents that one is gone', async () => {
    server.use(http.delete('*/api/base-knowledge/:id', () => HttpResponse.json({})))
    const changed = vi.fn()
    const stop = onDocumentsChanged(changed)

    await removeBaseKnowledge('entry-1')
    stop()

    expect(changed).toHaveBeenCalledOnce()
  })
})
