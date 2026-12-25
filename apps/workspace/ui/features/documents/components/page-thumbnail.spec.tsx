import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { server } from '@/mocks/server'
import type { PageOpening } from '@/lib/pages/opening-wire'
import { openingChanged } from '../lib/page-openings'
import { ThumbnailWithFallback } from './file-card'
import type { FileItem } from '../file-types'

const page = (id: string): FileItem =>
  ({ id, filename: 'Notiz.md', displayName: null, contentType: 'text/markdown', authoredBy: 'user', status: 'completed', folderId: null, createdAt: '2026-12-01T00:00:00Z' }) as FileItem

const answers = (opening: PageOpening | null) => server.use(http.get('/api/documents/:id/thumbnail', () => HttpResponse.json({ url: null, ...(opening && { opening }) })))
const words = (text: string): PageOpening => [{ kind: 'text', runs: [{ text }] }]

describe('the picture of a page', () => {
  it('shows how the page starts, for the eye only', async () => {
    answers([
      { kind: 'heading', level: 2, runs: [{ text: 'Was ansteht' }] },
      { kind: 'item', mark: 'done', depth: 0, runs: [{ text: 'Bebauungsplan prüfen' }] },
      { kind: 'columns', columns: [words('Dafür'), words('Dagegen')] },
      { kind: 'table', rows: [['Bauteil', 'U-Wert'], ['Dach', '0,11']] },
    ])
    render(<ThumbnailWithFallback file={page('p1')} />)

    const picture = await screen.findByTestId('page-miniature')
    for (const text of ['Was ansteht', 'Bebauungsplan prüfen', 'Dafür', 'Dagegen']) expect(picture).toHaveTextContent(text)
    expect(picture).toHaveTextContent('0,11')
    expect(picture).toHaveAttribute('aria-hidden', 'true')
    expect(picture).toHaveAttribute('inert')
  })

  it('says that a page is empty', async () => {
    answers([])
    render(<ThumbnailWithFallback file={page('p2')} />)
    expect(await screen.findByText(/^(Leere Seite|Empty page)$/)).toBeInTheDocument()
  })

  it('is drawn again once the page was written in, with the old one standing until then', async () => {
    answers(words('Vorher'))
    render(<ThumbnailWithFallback file={page('p3')} />)
    expect(await screen.findByText('Vorher')).toBeInTheDocument()

    answers(words('Nachher'))
    act(() => openingChanged('p3'))
    expect(screen.getByText('Vorher')).toBeInTheDocument()
    expect(await screen.findByText('Nachher')).toBeInTheDocument()
  })

  it('shows a picture by its own thumbnail and leaves it out when that does not load', async () => {
    server.use(
      http.get('/api/documents/:id/thumbnail', ({ params }) =>
        HttpResponse.json(params.id === 'photo' ? { url: 'https://cdn.test/photo.jpg' } : { url: null, opening: [{ kind: 'picture', documentId: 'photo' }, ...words('Darunter')] })
      )
    )
    const { container } = render(<ThumbnailWithFallback file={page('p4')} />)
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/photo.jpg'))
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('Darunter')).toBeInTheDocument()
  })

  it('falls back to the sketch of a page when none is answered, and says so when it failed', async () => {
    answers(null)
    render(<ThumbnailWithFallback file={page('p5')} />)
    await waitFor(() => expect(screen.getByTestId('document-kind-thumbnail')).toHaveAttribute('data-state', 'placeholder'))

    server.use(http.get('/api/documents/:id/thumbnail', () => HttpResponse.json({}, { status: 500 })))
    render(<ThumbnailWithFallback file={page('p6')} />)
    await waitFor(() => expect(screen.getAllByTestId('document-kind-thumbnail').at(-1)).toHaveAttribute('data-state', 'failed'))
  })
})
