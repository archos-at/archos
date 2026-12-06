import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import type { MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import { view } from '../review.fixtures'
import { SitePhotoLines } from './site-photo-lines'

const photo = (over: Partial<MarkSitePhotoView>): MarkSitePhotoView => ({
  documentId: 'photo-1',
  name: 'Site 2026-12-01 10-00-00.jpg',
  verdict: 'fixed',
  checkedAt: '2026-12-01T10:00:00.000Z',
  takenAt: '2026-12-01T10:00:00.000Z',
  dismissed: false,
  ...over,
})

describe('SitePhotoLines', () => {
  it('names each site photo with its verdict in plain words', () => {
    render(
      <SitePhotoLines
        annotation={view({ sitePhotos: [photo({}), photo({ documentId: 'photo-2', name: 'Nord.jpg', verdict: 'unclear' })] })}
        busy={false}
        onDecide={vi.fn()}
      />,
    )

    expect(screen.getAllByTestId('thread-site-photo').map((line) => line.textContent)).toEqual([
      'Site photo: Site 2026-12-01 10-00-00.jpg · Looks fixed',
      'Site photo: Nord.jpg · Unclear',
    ])
  })

  it('proposes to close an open mark a photo shows fixed, and only the person closes it', () => {
    const onDecide = vi.fn()
    render(<SitePhotoLines annotation={view({ status: 'open', canEdit: true, sitePhotos: [photo({})] })} busy={false} onDecide={onDecide} />)

    fireEvent.click(screen.getByRole('button', { name: 'Close it' }))

    expect(onDecide).toHaveBeenCalledExactlyOnceWith('close', 'photo-1')
  })

  it('keeps the mark open on "Not yet" and quiets that photo', () => {
    const onDecide = vi.fn()
    render(<SitePhotoLines annotation={view({ status: 'open', canEdit: true, sitePhotos: [photo({})] })} busy={false} onDecide={onDecide} />)

    fireEvent.click(screen.getByRole('button', { name: 'Not yet' }))

    expect(onDecide).toHaveBeenCalledExactlyOnceWith('not_yet', 'photo-1')
  })

  it.each([
    ['still there', view({ status: 'open', canEdit: true, sitePhotos: [photo({ verdict: 'still' })] })],
    ['already resolved', view({ status: 'resolved', canEdit: true, sitePhotos: [photo({})] })],
    ['read only', view({ status: 'open', canEdit: false, sitePhotos: [photo({})] })],
    ['the person said not yet', view({ status: 'open', canEdit: true, sitePhotos: [photo({ dismissed: true })] })],
    [
      'a newer photo shows it still there',
      view({
        status: 'open',
        canEdit: true,
        sitePhotos: [photo({}), photo({ documentId: 'photo-2', verdict: 'still', takenAt: '2026-12-02T10:00:00.000Z' })],
      }),
    ],
  ])('proposes nothing when %s', (_name, annotation) => {
    render(<SitePhotoLines annotation={annotation} busy={false} onDecide={vi.fn()} />)

    expect(screen.queryByRole('button', { name: 'Close it' })).not.toBeInTheDocument()
  })

  it('renders nothing for a mark without a site photo', () => {
    const { container } = render(<SitePhotoLines annotation={view({})} busy={false} onDecide={vi.fn()} />)

    expect(container).toBeEmptyDOMElement()
  })
})
