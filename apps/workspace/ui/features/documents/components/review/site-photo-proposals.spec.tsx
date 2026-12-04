import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import type { MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import type { AnnotationView } from '@/lib/annotations/types'
import { view } from './review.fixtures'
import { SitePhotoProposals, sitePhotoProposals } from './site-photo-proposals'

vi.mock('../file-card', () => ({ loadThumbnail: vi.fn().mockResolvedValue(null) }))

const photo = (over: Partial<MarkSitePhotoView> = {}): MarkSitePhotoView => ({
  documentId: 'photo-1',
  name: 'Baustelle 2026-11-30 07-15-00.jpg',
  verdict: 'fixed',
  checkedAt: '2026-12-02T10:00:00.000Z',
  takenAt: '2026-11-30T07:15:00.000Z',
  dismissed: false,
  ...over,
})

const mark = (over: Partial<AnnotationView> = {}): AnnotationView =>
  view({ id: 'm1', number: 4, body: 'Brandschutztür fehlt', status: 'open', canEdit: true, sitePhotos: [photo()], ...over })

const decideSitePhoto = vi.fn()

const renderList = (annotations: AnnotationView[], onOpen = vi.fn()) =>
  render(<SitePhotoProposals review={{ annotations, me: 'u-1', decideSitePhoto }} onOpen={onOpen} />)

beforeEach(() => {
  vi.clearAllMocks()
  decideSitePhoto.mockResolvedValue(mark({ status: 'resolved' }))
})

describe('sitePhotoProposals', () => {
  it('asks once per mark, about the newest photo, and only while it is open and the reader may close it', () => {
    const asked = sitePhotoProposals([
      mark(),
      mark({ id: 'closed', status: 'resolved' }),
      mark({ id: 'read-only', canEdit: false }),
      mark({ id: 'unclear', sitePhotos: [photo({ verdict: 'unclear' })] }),
      mark({ id: 'not-yet', sitePhotos: [photo({ dismissed: true })] }),
      mark({ id: 'newer-still', sitePhotos: [photo(), photo({ documentId: 'p2', verdict: 'still', takenAt: '2026-12-01T08:00:00.000Z' })] }),
      mark({ id: 'two', sitePhotos: [photo(), photo({ documentId: 'p2', takenAt: '2026-12-01T08:00:00.000Z' })] }),
    ])

    expect(asked.map(({ annotation, photo: shown }) => [annotation.id, shown.documentId])).toEqual([
      ['m1', 'photo-1'],
      ['two', 'p2'],
    ])
  })
})

describe('SitePhotoProposals', () => {
  it('shows nothing when no photo shows a mark fixed', () => {
    const { container } = renderList([mark({ sitePhotos: [photo({ verdict: 'unclear' })] })])

    expect(container).toBeEmptyDOMElement()
  })

  it('is one row under “Needs you”: the photo, the mark and the day the photo was taken', () => {
    renderList([mark()])

    const section = screen.getByRole('region', { name: /Needs you/ })
    const row = within(section).getByTestId('site-photo-proposal')
    expect(within(row).getByLabelText('Site photo of Nov 30, 2026')).toBeInTheDocument()
    expect(row).toHaveTextContent('Brandschutztür fehlt')
    expect(within(row).getByTestId('site-photo-proposal-line')).toHaveTextContent('Looks fixed on the site photo of Nov 30, 2026')
  })

  it('closes the mark in one tap', async () => {
    renderList([mark()])

    fireEvent.click(screen.getByRole('button', { name: 'Close it' }))

    await waitFor(() => expect(decideSitePhoto).toHaveBeenCalledWith('m1', 'photo-1', 'close'))
  })

  it('says not yet in one tap', async () => {
    renderList([mark()])

    fireEvent.click(screen.getByRole('button', { name: 'Not yet' }))

    await waitFor(() => expect(decideSitePhoto).toHaveBeenCalledWith('m1', 'photo-1', 'not_yet'))
  })

  it('says so when it did not work, and lets the person try again', async () => {
    decideSitePhoto.mockRejectedValueOnce(new Error('offline'))
    renderList([mark()])

    fireEvent.click(screen.getByRole('button', { name: 'Close it' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work. Please try again.')
    expect(screen.getByRole('button', { name: 'Close it' })).toBeEnabled()
  })

  it('opens the mark from its text', () => {
    const onOpen = vi.fn()
    renderList([mark()], onOpen)

    fireEvent.click(screen.getByRole('button', { name: 'Brandschutztür fehlt' }))

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), true)
  })
})
