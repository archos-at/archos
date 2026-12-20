/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { DOCUMENT_VERSION_STANDINGS, DOCUMENT_VERSION_STATES } from './lifecycle-vocabulary'
import { findDocumentVersionTransition } from './lifecycle-transitions'
import {
  draftIsStale,
  refusalShown,
  standingAfter,
  standingPosition,
  transitionPosition,
  versionStanding,
  type StandingRound,
} from './version-standing'

const HASH = 'sha256:read'
const round = (outcome: StandingRound['outcome'], decidedContentHash: string | null = null): StandingRound => ({
  outcome,
  decidedContentHash,
})

describe('versionStanding reads the new encoding', () => {
  const draft = { state: 'draft' as const, contentHash: HASH }

  it('is draft for a draft with no round or a withdrawn one', () => {
    expect(versionStanding(draft, null)).toBe('draft')
    expect(versionStanding(draft, round('withdrawn', null))).toBe('draft')
  })

  it('is in review while the latest round is open', () => {
    expect(versionStanding(draft, round('requested'))).toBe('in_review')
  })

  it('is changes requested while the bytes are the ones the decision was about', () => {
    expect(versionStanding(draft, round('changes_requested', HASH))).toBe('changes_requested')
  })

  it('is a draft again once the bytes changed after the decision', () => {
    expect(versionStanding(draft, round('changes_requested', 'sha256:older'))).toBe('draft')
    expect(versionStanding(draft, round('changes_requested', null))).toBe('draft')
  })

  it('is rejected for a discarded version whose last round was a rejection, discarded otherwise', () => {
    expect(versionStanding({ state: 'discarded', contentHash: HASH }, round('rejected', HASH))).toBe('rejected')
    expect(versionStanding({ state: 'discarded', contentHash: HASH }, null)).toBe('discarded')
    expect(versionStanding({ state: 'discarded', contentHash: HASH }, round('withdrawn'))).toBe('discarded')
  })

  it('passes published and superseded through', () => {
    expect(versionStanding({ state: 'published', contentHash: HASH }, round('approved', HASH))).toBe('published')
    expect(versionStanding({ state: 'superseded', contentHash: HASH }, null)).toBe('superseded')
  })
})

describe('versionStanding reads the legacy encoding the expand step still stores', () => {
  for (const state of ['in_review', 'changes_requested', 'rejected'] as const) {
    it(`answers ${state} for a row stored as ${state}, whatever the round says`, () => {
      expect(versionStanding({ state, contentHash: HASH }, null)).toBe(state)
      expect(versionStanding({ state, contentHash: HASH }, round('requested'))).toBe(state)
    })
  }

  it('answers a standing for every stored state', () => {
    for (const state of DOCUMENT_VERSION_STATES) {
      expect(DOCUMENT_VERSION_STANDINGS).toContain(versionStanding({ state, contentHash: HASH }, null))
    }
  })
})

describe('the two encodings land on the same row of the table', () => {
  it('puts a legacy in_review row and a draft with an open round on the same approve', () => {
    expect(transitionPosition('in_review', false)).toEqual({ from: 'draft', round: 'open' })
    expect(transitionPosition('draft', true)).toEqual({ from: 'draft', round: 'open' })
    expect(standingPosition('in_review')).toEqual({ from: 'draft', round: 'open' })
  })

  it('puts a legacy changes_requested row where a draft is: it can be edited and resubmitted', () => {
    expect(transitionPosition('changes_requested', false)).toEqual({ from: 'draft', round: 'none' })
    expect(standingPosition('changes_requested')).toEqual({ from: 'draft', round: 'none' })
    const { from, round: position } = transitionPosition('changes_requested', false)
    expect(findDocumentVersionTransition(from, position, 'update')).not.toBeNull()
    expect(findDocumentVersionTransition(from, position, 'submit')).not.toBeNull()
  })

  it('closes a legacy rejected row like a discarded one: nothing moves it', () => {
    expect(transitionPosition('rejected', false)).toEqual({ from: 'discarded', round: 'none' })
  })
})

describe('what an event says the version became', () => {
  it('names the standing, not the stored state', () => {
    expect(standingAfter({ to: 'draft', roundWrite: 'open' })).toBe('in_review')
    expect(standingAfter({ to: 'draft', roundWrite: 'changes_requested' })).toBe('changes_requested')
    expect(standingAfter({ to: 'discarded', roundWrite: 'rejected' })).toBe('rejected')
    expect(standingAfter({ to: 'draft', roundWrite: 'withdrawn' })).toBe('draft')
    expect(standingAfter({ to: 'published', roundWrite: 'approved' })).toBe('published')
  })
})

describe('a stale draft', () => {
  it('is one whose base is no longer the current version', () => {
    expect(draftIsStale({ baseVersionId: 'v3' }, 'v4')).toBe(true)
    expect(draftIsStale({ baseVersionId: 'v4' }, 'v4')).toBe(false)
  })

  it('is stale with no base once anything is current, and never while nothing is', () => {
    expect(draftIsStale({ baseVersionId: null }, 'v1')).toBe(true)
    expect(draftIsStale({ baseVersionId: null }, null)).toBe(false)
  })
})

describe('refusalShown labels a refusal by the latest round', () => {
  const asked = new Date('2026-10-01T00:00:00Z')
  const changesRequested = {
    outcome: 'changes_requested' as const,
    decidedContentHash: HASH,
    comment: 'Maßkette fehlt',
    decidedBy: 'user_reviewer',
    decidedAt: asked,
  }
  const refusedStamp = { reviewComment: 'Maßkette fehlt', reviewedBy: 'user_reviewer', reviewedAt: asked }

  it('shows changes requested on a draft still holding the refused bytes', () => {
    expect(refusalShown({ state: 'draft', contentHash: HASH, ...refusedStamp }, changesRequested)).toEqual({
      state: 'changes_requested',
      comment: 'Maßkette fehlt',
      decidedBy: 'user_reviewer',
      decidedAt: asked,
    })
  })

  it('shows nothing once changes were requested and the draft was then discarded, never `rejected` with the old comment', () => {
    expect(refusalShown({ state: 'discarded', contentHash: HASH, ...refusedStamp }, changesRequested)).toBeNull()
  })

  it('shows nothing once changes were requested, the draft resubmitted unedited, then withdrawn', () => {
    const withdrawn = { outcome: 'withdrawn' as const, decidedContentHash: null, comment: null, decidedBy: 'user_author', decidedAt: asked }
    expect(refusalShown({ state: 'draft', contentHash: HASH, ...refusedStamp }, withdrawn)).toBeNull()
  })

  it('shows a rejection with the rejecting round’s comment', () => {
    const rejected = { ...changesRequested, outcome: 'rejected' as const, comment: 'Falscher Plan' }
    expect(refusalShown({ state: 'discarded', contentHash: HASH, ...refusedStamp }, rejected)?.comment).toBe('Falscher Plan')
    expect(refusalShown({ state: 'discarded', contentHash: HASH, ...refusedStamp }, rejected)?.state).toBe('rejected')
  })
})
