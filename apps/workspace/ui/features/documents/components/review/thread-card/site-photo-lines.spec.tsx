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
  ...over,
})

describe('SitePhotoLines', () => {
  it('names each site photo with its verdict in plain words', () => {
    render(
      <SitePhotoLines
        annotation={view({ sitePhotos: [photo({}), photo({ documentId: 'photo-2', name: 'Nord.jpg', verdict: 'unclear' })] })}
        busy={false}
        onResolve={vi.fn()}
      />,
    )

    expect(screen.getAllByTestId('thread-site-photo').map((line) => line.textContent)).toEqual([
      'Site photo: Site 2026-12-01 10-00-00.jpg · Looks fixed',
      'Site photo: Nord.jpg · Check it',
    ])
  })

  it('proposes to resolve an open mark a photo shows fixed, and only the person resolves it', () => {
    const onResolve = vi.fn()
    render(<SitePhotoLines annotation={view({ status: 'open', canEdit: true, sitePhotos: [photo({})] })} busy={false} onResolve={onResolve} />)

    fireEvent.click(screen.getByRole('button', { name: 'Mark as fixed' }))

    expect(onResolve).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['still there', view({ status: 'open', canEdit: true, sitePhotos: [photo({ verdict: 'still' })] })],
    ['already resolved', view({ status: 'resolved', canEdit: true, sitePhotos: [photo({})] })],
    ['read only', view({ status: 'open', canEdit: false, sitePhotos: [photo({})] })],
  ])('proposes nothing when %s', (_name, annotation) => {
    render(<SitePhotoLines annotation={annotation} busy={false} onResolve={vi.fn()} />)

    expect(screen.queryByRole('button', { name: 'Mark as fixed' })).not.toBeInTheDocument()
  })

  it('renders nothing for a mark without a site photo', () => {
    const { container } = render(<SitePhotoLines annotation={view({})} busy={false} onResolve={vi.fn()} />)

    expect(container).toBeEmptyDOMElement()
  })
})
