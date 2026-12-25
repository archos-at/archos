import { describe, expect, it } from 'vitest'
import { renderHook, waitFor } from '@/test-utils'
import { HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { useProjectInventory } from './use-project-inventory'
import { shelfGet } from '@/test-utils/shelf-handlers'

const row = (id: string, filename: string) => ({
  id,
  filename,
  fileSize: 10,
  contentType: 'application/pdf',
  status: 'completed',
  createdAt: '2026-01-01T00:00:00Z',
})

describe('useProjectInventory', () => {
  it('offers every page of the project listing and the Archiv', async () => {
    server.use(
      shelfGet('project', '/api/documents', ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'p2'
          ? HttpResponse.json({ documents: [row('p-old', 'Bestand.pdf')], nextCursor: null })
          : HttpResponse.json({ documents: [row('p-new', 'Statik.pdf')], nextCursor: 'p2' })
      ),
      shelfGet('office_shelf', '/api/documents', () =>
        HttpResponse.json({ documents: [row('a1', 'Detail.pdf')], nextCursor: null })
      )
    )

    const { result } = renderHook(() => useProjectInventory('proj-1', true))

    await waitFor(() => expect(result.current.documents).not.toBeNull())
    expect(result.current.documents?.map((doc) => [doc.name, doc.source])).toEqual([
      ['Statik.pdf', 'project'],
      ['Bestand.pdf', 'project'],
      ['Detail.pdf', 'office'],
    ])
  })

  it('offers the office’s standards too, which the Bürobibliothek lists only when asked', async () => {
    server.use(
      shelfGet('project', '/api/documents', () => HttpResponse.json({ documents: [], nextCursor: null })),
      shelfGet('office_shelf', '/api/documents', ({ request }) =>
        HttpResponse.json({
          documents:
            new URL(request.url).searchParams.get('includeStandards') === 'true'
              ? [row('a1', 'Detail.pdf'), row('n1', 'Brandschutz-Richtlinie.pdf')]
              : [row('a1', 'Detail.pdf')],
          nextCursor: null,
        })
      )
    )

    const { result } = renderHook(() => useProjectInventory('proj-1', true))

    await waitFor(() => expect(result.current.documents).not.toBeNull())
    expect(result.current.documents?.map((doc) => doc.name)).toEqual(['Detail.pdf', 'Brandschutz-Richtlinie.pdf'])
  })

  it('lists no Archiv rows when the Archiv is gated off', async () => {
    server.use(
      shelfGet('project', '/api/documents', () => HttpResponse.json({ documents: [row('p1', 'Plan.pdf')] })),
      shelfGet('office_shelf', '/api/documents', () => HttpResponse.json({}, { status: 403 }))
    )

    const { result } = renderHook(() => useProjectInventory('proj-1', true))

    await waitFor(() => expect(result.current.documents?.map((doc) => doc.name)).toEqual(['Plan.pdf']))
  })
})
