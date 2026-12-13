/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { GuestContext } from './access'
import { guestSession } from './guest-service'

const guestOn = (document: { contentType: string; filename: string }): GuestContext =>
  ({
    guestId: 'guest_lena',
    name: 'Lena Gruber',
    label: null,
    organizationId: 'org-1',
    document: { id: 'doc-1', displayName: null, ...document },
    review: { closedAt: null },
    link: { expiresAt: new Date('2026-12-31T00:00:00.000Z') },
  }) as unknown as GuestContext

describe('a guest’s session', () => {
  it('says the sheet is a picture, so the review draws it as its own page', () => {
    expect(guestSession(guestOn({ contentType: 'image/jpeg', filename: 'Baustelle.jpg' })).document.picture).toBe(true)
    expect(guestSession(guestOn({ contentType: 'application/pdf', filename: 'Plan.pdf' })).document.picture).toBe(false)
  })
})
