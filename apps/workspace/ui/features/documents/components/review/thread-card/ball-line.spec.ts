// @vitest-environment node
// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { describe, expect, it } from 'vitest'
import type { MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'
import { PRODUCT_NAME } from '@/lib/brand'
import { view } from '../review.fixtures'
import { ballOfCard } from './ball-line'

const photo: MarkSitePhotoView = {
  documentId: 'photo-1',
  name: 'Site.jpg',
  verdict: 'fixed',
  checkedAt: '2026-12-01T10:00:00.000Z',
  takenAt: '2026-12-01T10:00:00.000Z',
  dismissed: false,
}

describe('the ball line of a card', () => {
  it('says the assignee fixes what the raiser handed them', () => {
    const ball = ballOfCard(view({ status: 'open', createdBy: 'user_me', assigneeUserId: 'user_anna', assigneeName: 'Anna Berger' }), 'user_me')
    expect(ball).toMatchObject({ from: { userId: 'user_me' }, to: { userId: 'user_anna' }, ask: 'fix' })
  })

  it('hands an item a site photo shows fixed back to its raiser to confirm, from the agent that read the photo', () => {
    const ball = ballOfCard(view({ status: 'open', createdBy: 'user_me', assigneeUserId: 'user_anna', sitePhotos: [photo] }), 'user_me')
    expect(ball).toMatchObject({ from: { userId: null, name: PRODUCT_NAME }, to: { userId: 'user_me' }, ask: 'confirm' })
  })
})
