// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import type { MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import { view } from './review.fixtures'
import { BallRowContent } from './ball-row'

const photo: MarkSitePhotoView = {
  documentId: 'photo-1',
  name: 'Site.jpg',
  verdict: 'fixed',
  checkedAt: '2026-12-01T10:00:00.000Z',
  takenAt: '2026-12-01T10:00:00.000Z',
  dismissed: false,
}

describe('BallRowContent', () => {
  it('says a site photo shows the item fixed and that its raiser confirms it', () => {
    render(<BallRowContent annotation={view({ status: 'open', assigneeUserId: 'user_anna', sitePhotos: [photo] })} viewerId="user_me" canDecide />)

    expect(screen.getByTestId('review-row-meta')).toHaveTextContent(/^Looks fixed on the site photo of .+ · confirm$/)
  })

  it('shows a change found by comparison by its sign and place, never by its internal number (#2477)', () => {
    const { container } = render(
      <BallRowContent
        annotation={view({ kind: 'change', number: 1_000_001, change: { area: 'Top 4', before: '3,20 m', after: '3,45 m' } as never })}
        viewerId={null}
        canDecide={false}
      />
    )

    expect(container).toHaveTextContent('△')
    expect(container.textContent).not.toMatch(/1[.,\s]?000[.,\s]?001/)
  })

  it('says nothing of the photo once the person said not yet', () => {
    render(<BallRowContent annotation={view({ status: 'open', assigneeUserId: 'user_anna', sitePhotos: [{ ...photo, dismissed: true }] })} viewerId="user_me" canDecide />)

    expect(screen.getByTestId('review-row-meta')).not.toHaveTextContent('site photo')
  })
})
