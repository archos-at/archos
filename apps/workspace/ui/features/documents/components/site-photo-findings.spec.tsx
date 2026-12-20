import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import type { SitePhotoCheck, SitePhotoMark } from '@/lib/annotations/site-photo-wire'
import { SitePhotoFindings } from './site-photo-findings'

const client = vi.hoisted(() => ({ read: vi.fn(), check: vi.fn() }))

vi.mock('@/lib/annotations/client', () => ({
  readSitePhotoCheck: client.read,
  checkSitePhoto: client.check,
}))

const mark = (over: Partial<SitePhotoMark>): SitePhotoMark => ({
  annotationId: 'm1',
  documentId: 'plan',
  documentName: 'Grundriss EG.pdf',
  number: 4,
  kind: 'defect',
  body: 'Brandschutztür fehlt',
  page: 1,
  verdict: 'fixed',
  dismissed: false,
  open: true,
  proposal: 'resolve',
  canEdit: true,
  ...over,
})

const result = (over: Partial<SitePhotoCheck>): SitePhotoCheck => ({
  photoId: 'photo',
  outcome: 'checked',
  marks: [],
  asked: 0,
  more: false,
  leftOut: 0,
  checkedAt: '2026-12-02T10:00:00.000Z',
  ...over,
})

beforeEach(() => vi.clearAllMocks())

const renderSection = () => render(<SitePhotoFindings photoId="photo" projectId="p1" />)

describe('SitePhotoFindings', () => {
  it('offers no button: the photo is checked on its own when it is uploaded', async () => {
    client.read.mockResolvedValue(result({ marks: [mark({})] }))
    renderSection()

    await screen.findByTestId('site-photo-findings')
    expect(screen.queryByRole('button')).toBeNull()
    expect(client.check).not.toHaveBeenCalled()
  })

  it('says how many open marks the photo shows fixed, and names only those', async () => {
    client.read.mockResolvedValue(
      result({
        marks: [
          mark({}),
          mark({ annotationId: 'm2', number: 5, body: 'Geländer zu niedrig' }),
          mark({ annotationId: 'm3', number: 6, verdict: 'still', proposal: null, body: 'Fuge offen' }),
          mark({ annotationId: 'm4', number: 7, verdict: 'unclear', proposal: null, body: 'Fuge prüfen' }),
        ],
      })
    )
    renderSection()

    expect(await screen.findByTestId('site-photo-findings-line')).toHaveTextContent('Shows 2 open marks fixed')
    expect(screen.getAllByTestId('site-photo-finding').map((row) => row.textContent)).toEqual([
      'Brandschutztür fehltGrundriss EG.pdf, mark 4',
      'Geländer zu niedrigGrundriss EG.pdf, mark 5',
    ])
    expect(screen.getByRole('link', { name: 'Brandschutztür fehlt' })).toHaveAttribute('href', expect.stringContaining('m1'))
  })

  it('says a mark closed since is closed', async () => {
    client.read.mockResolvedValue(result({ marks: [mark({ open: false, proposal: null })] }))
    renderSection()

    expect(await screen.findByTestId('site-photo-findings-line')).toHaveTextContent('Showed 1 mark fixed')
    expect(screen.getByTestId('site-photo-finding')).toHaveTextContent('mark 4 · Closed')
  })

  it.each([
    ['never checked', result({ outcome: 'never', checkedAt: null })],
    ['shows nothing fixed', result({ marks: [mark({ verdict: 'still', proposal: null })] })],
  ])('shows nothing when the photo was %s', async (_, answer) => {
    client.read.mockResolvedValue(answer)
    renderSection()

    await waitFor(() => expect(client.read).toHaveBeenCalledWith('photo'))
    expect(screen.queryByTestId('site-photo-findings')).toBeNull()
  })
})
