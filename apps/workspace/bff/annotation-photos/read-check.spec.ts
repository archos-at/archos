// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { SightFacts } from '@/lib/guest-review/visibility'
import { mayReadAnnotationPhoto, type PhotoReader } from './read-check'

const LENA_ID = 'guest_6f1c3a2e-0b4d-4f6a-9c1e-2d3b4a5c6d7e'
const JAKOB_ID = 'guest_0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ANNA: PhotoReader = { kind: 'office', userId: 'user_anna' }
const MIRIAM: PhotoReader = { kind: 'office', userId: 'user_miriam' }
const LENA: PhotoReader = { kind: 'guest', guestId: LENA_ID }
const JAKOB: PhotoReader = { kind: 'guest', guestId: JAKOB_ID }

const itemOf = (facts: Partial<SightFacts>): SightFacts => ({
  status: 'open',
  kind: 'defect',
  shape: 'point',
  sharedWith: [],
  authorKind: 'person',
  createdBy: 'user_anna',
  acceptedBy: null,
  assigneeUserId: null,
  sentAt: null,
  doneBy: null,
  change: null,
  ...facts,
})

describe('who reads a photo on an annotation', () => {
  it('refuses a guest the photo of an office-only annotation', () => {
    expect(mayReadAnnotationPhoto(LENA, { addedBy: 'user_anna', item: itemOf({ sharedWith: [] }) })).toBe(false)
  })

  it('gives a guest the photo of an annotation shared with them, and only them', () => {
    const shared = { addedBy: 'user_anna', item: itemOf({ sharedWith: [LENA_ID] }) }
    expect(mayReadAnnotationPhoto(LENA, shared)).toBe(true)
    expect(mayReadAnnotationPhoto(JAKOB, shared)).toBe(false)
  })

  it('gives every guest of the round the photo of an annotation shared with all of them', () => {
    expect(mayReadAnnotationPhoto(JAKOB, { addedBy: 'user_anna', item: itemOf({ sharedWith: ['*'] }) })).toBe(true)
  })

  it('gives a guest the photo of an annotation they raised, hold or did, shared with them or not', () => {
    for (const facts of [{ createdBy: LENA_ID }, { assigneeUserId: LENA_ID }, { doneBy: LENA_ID }]) {
      const item = itemOf(facts)
      expect(mayReadAnnotationPhoto(LENA, { addedBy: 'user_anna', item }), JSON.stringify(facts)).toBe(true)
      expect(mayReadAnnotationPhoto(JAKOB, { addedBy: 'user_anna', item }), JSON.stringify(facts)).toBe(false)
    }
  })

  it('refuses a guest the photo where they see only what the revision changed, and one nobody accepted yet', () => {
    expect(mayReadAnnotationPhoto(LENA, { addedBy: 'user_anna', item: itemOf({ kind: 'change' }) })).toBe(false)
    expect(mayReadAnnotationPhoto(LENA, { addedBy: 'user_anna', item: itemOf({ status: 'proposed', sharedWith: ['*'] }) })).toBe(false)
  })

  it('gives the office every sent photo, office-only or shared, a guest’s included', () => {
    expect(mayReadAnnotationPhoto(MIRIAM, { addedBy: 'user_anna', item: itemOf({ sharedWith: [] }) })).toBe(true)
    expect(mayReadAnnotationPhoto(MIRIAM, { addedBy: LENA_ID, item: itemOf({ sharedWith: ['*'] }) })).toBe(true)
  })

  it('shows an unsent photo to who added it and to nobody else', () => {
    const draft = { addedBy: 'user_anna', item: null }
    expect(mayReadAnnotationPhoto(ANNA, draft)).toBe(true)
    expect(mayReadAnnotationPhoto(MIRIAM, draft)).toBe(false)
    expect(mayReadAnnotationPhoto(LENA, draft)).toBe(false)
  })

  it('shows a guest their own unsent photo, and the office not', () => {
    expect(mayReadAnnotationPhoto(LENA, { addedBy: LENA_ID, item: null })).toBe(true)
    expect(mayReadAnnotationPhoto(ANNA, { addedBy: LENA_ID, item: null })).toBe(false)
  })
})
