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
  it('keeps a long title on its one line, so the row keeps its height', () => {
    render(<BallRowContent annotation={view({ body: 'Tür von Wohnen 2 in den Fluchtweg ohne Angabe der Feuerwiderstandsklasse. EI2 30-C eintragen.' })} viewerId={null} canDecide={false} />)

    expect(screen.getByTestId('mention-text')).toHaveClass('whitespace-nowrap')
  })

  it('says a site photo shows the item fixed and that its raiser confirms it', () => {
    render(<BallRowContent annotation={view({ status: 'open', assigneeUserId: 'user_anna', sitePhotos: [photo] })} viewerId="user_me" canDecide />)

    expect(screen.getByTestId('review-row-meta')).toHaveTextContent(/^Looks fixed on the site photo of .+ · confirm$/)
  })

  it('says nothing of the photo once the person said not yet', () => {
    render(<BallRowContent annotation={view({ status: 'open', assigneeUserId: 'user_anna', sitePhotos: [{ ...photo, dismissed: true }] })} viewerId="user_me" canDecide />)

    expect(screen.getByTestId('review-row-meta')).not.toHaveTextContent('site photo')
  })
})
