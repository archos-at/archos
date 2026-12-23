// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_VERSION_STANDINGS,
  DOCUMENT_VERSION_TRANSITIONS,
  type DocumentVersionStanding,
} from '@/lib/documents/lifecycle-types'
import type { ModelCopy } from '@/lib/documents/model-copy'
import { standingPosition } from '@/lib/documents/version-standing'
import {
  DELEGATE_REVISION,
  availableLifecycleActions,
  availableLifecycleGestures,
  availableReviewOps,
  badgeStateAlways,
  LIFECYCLE_STAGES,
  canArchiveDocument,
  decidedOf,
  documentBadgeState,
  lifecycleNeedsReader,
  lifecycleProgress,
  lifecycleRequestFor,
  lifecycleMeaning,
  reviewOpRequiresComment,
  showsVersionStateBadge,
} from './document-lifecycle'

const editor = { permissions: ['project:view', 'project:edit'] as const, userId: 'user_me' }
const viewer = { permissions: ['project:view'] as const, userId: 'user_me' }
const writer = {
  permissions: ['project:view', 'project:documents:write'] as const,
  userId: 'user_me',
}

const version = (state: DocumentVersionStanding, submittedBy: string | null = null) => ({
  state,
  submittedBy,
})

describe('showsVersionStateBadge', () => {
  it('always speaks for an archived document, whatever its history', () => {
    expect(
      showsVersionStateBadge({
        versionState: 'published',
        versionCount: 1,
        authoredBy: 'user',
        lifecycle: 'archived',
      }),
    ).toBe(true)
    expect(
      documentBadgeState({ modelCopy: null, versionState: 'published', versionCount: 1, lifecycle: 'archived' }),
    ).toBe('archived')
  })

  it('says of a page only that it waits for a decision, for it saves and settles by itself', () => {
    const page = { versionCount: 9, authoredBy: 'user', isPage: true } as const
    const said = (['draft', 'published', 'in_review', 'changes_requested'] as const).filter((versionState) => showsVersionStateBadge({ ...page, versionState }))
    expect(said).toEqual(['in_review', 'changes_requested'])
  })
})

describe('a model\'s copy', () => {
  const copy: ModelCopy = {
    name: 'Haus',
    standing: { newest: { at: '2026-12-22T14:20:00.000Z', by: 'Anna' }, copying: { kind: 'on', since: '2026-12-01T08:00:00.000Z' }, answers: { kind: 'newest' } },
  }

  it('is never called published or a draft, while a decision somebody took on it is said', () => {
    const said = DOCUMENT_VERSION_STANDINGS.map((state) => documentBadgeState({ modelCopy: copy, decided: decidedOf(state) }))
    expect(said.filter((state) => state !== null)).toEqual(['in_review', 'changes_requested', 'rejected'])
    expect(badgeStateAlways({ modelCopy: copy, decided: decidedOf('published') })).toBeNull()
    expect(documentBadgeState({ modelCopy: copy, decided: null, lifecycle: 'archived' })).toBe('archived')
  })

  it('has no way to carry an approval state', () => {
    // @ts-expect-error a model's copy names no version state
    expect(documentBadgeState({ modelCopy: copy, decided: null, versionState: 'published' })).toBeNull()
  })
})

describe('availableReviewOps', () => {
  it('offers nothing to a reader who may only look', () => {
    expect(availableReviewOps(version('in_review'), viewer)).toEqual([])
  })

  it('offers the submit and the discard on a draft, and no decision', () => {
    expect(availableReviewOps(version('draft'), editor)).toEqual(['submit', 'discard'])
  })

  it('offers withdraw and the three decisions on a version in review', () => {
    expect(availableReviewOps(version('in_review'), editor)).toEqual([
      'withdraw',
      'approve',
      'request_changes',
      'reject',
    ])
  })

  it('withholds Freigeben from the person who submitted it', () => {
    expect(availableReviewOps(version('in_review', 'user_me'), editor)).toEqual([
      'withdraw',
      'request_changes',
      'reject',
    ])
  })

  it('offers Veröffentlichen on a draft only to whoever may also generate', () => {
    expect(availableReviewOps(version('draft'), writer)).not.toContain('file')
    const generator = { ...writer, permissions: [...writer.permissions, 'project:documents:generate'] as const }
    expect(availableReviewOps(version('draft'), generator)).toContain('file')
  })
})

describe('archive', () => {
  it('is offered to a writer on an active document', () => {
    expect(canArchiveDocument('active', writer)).toBe(true)
    expect(availableLifecycleActions(version('published'), 'active', writer)).toContain('archive')
  })

  it('is not offered twice', () => {
    expect(canArchiveDocument('archived', writer)).toBe(false)
  })

  it('is not offered to a reader who may only look', () => {
    expect(canArchiveDocument('active', viewer)).toBe(false)
  })
})

describe('reviewOpRequiresComment', () => {
  it('requires words for the two refusals and for nothing else', () => {
    expect(reviewOpRequiresComment('request_changes')).toBe(true)
    expect(reviewOpRequiresComment('reject')).toBe(true)
    expect(reviewOpRequiresComment('approve')).toBe(false)
    expect(reviewOpRequiresComment('submit')).toBe(false)
    expect(reviewOpRequiresComment('file')).toBe(false)
  })
})

describe('delegating a revision to the agent is a field, not a fourth op', () => {
  it('is absent wherever the row that carries it is', () => {
    expect(availableLifecycleGestures(version('in_review'), 'active', viewer)).toEqual([])
    expect(availableLifecycleGestures(version('published'), 'active', editor)).not.toContain(
      DELEGATE_REVISION,
    )
  })

  it('resolves to the request_changes op with the flag set', () => {
    expect(lifecycleRequestFor(DELEGATE_REVISION)).toEqual({
      action: 'request_changes',
      delegateRevision: true,
    })
    expect(lifecycleRequestFor('request_changes')).toEqual({
      action: 'request_changes',
      delegateRevision: false,
    })
  })

  it('adds no gesture beyond that one, for any state', () => {
    for (const state of DOCUMENT_VERSION_STANDINGS) {
      const actions = availableLifecycleActions(version(state), 'active', editor)
      const gestures = availableLifecycleGestures(version(state), 'active', editor)
      expect(gestures.filter((gesture) => gesture !== DELEGATE_REVISION)).toEqual(actions)
    }
  })
})

describe('the table is the only table', () => {
  it('offers exactly the rows the transition table allows, for every state', () => {
    const omnipotent = {
      permissions: [
        'project:view',
        'project:edit',
        'project:documents:write',
        'project:documents:generate',
      ] as const,
      userId: 'nobody',
    }

    for (const state of DOCUMENT_VERSION_STANDINGS) {
      const position = standingPosition(state)
      const fromTable = DOCUMENT_VERSION_TRANSITIONS.filter(
        (row) =>
          row.from === position.from &&
          row.round === position.round &&
          !['upload', 'create', 'update', 'restore', 'replace_file'].includes(row.op),
      ).map((row) => row.op)
      expect(availableReviewOps(version(state), omnipotent)).toEqual([...new Set(fromTable)])
    }
  })
})

describe('lifecycleProgress — the track', () => {
  it('walks one segment per stage, ending full on a published version', () => {
    expect(lifecycleProgress(version('draft'), 'active').reached).toBe(1)
    expect(lifecycleProgress(version('in_review'), 'active').reached).toBe(2)
    expect(lifecycleProgress(version('published'), 'active').reached).toBe(LIFECYCLE_STAGES.length)
  })

  it('puts a sent-back version where it actually is: at the draft, stopped', () => {
    expect(lifecycleProgress(version('changes_requested'), 'active')).toMatchObject({
      reached: 1,
      halted: true,
    })
  })

  it('stops a refused version after its review rather than before it', () => {
    expect(lifecycleProgress(version('rejected'), 'active')).toMatchObject({
      reached: 2,
      halted: true,
    })
  })

  it('counts a superseded version as having completed the walk', () => {
    expect(lifecycleProgress(version('superseded'), 'active')).toMatchObject({
      reached: LIFECYCLE_STAGES.length,
      halted: false,
    })
  })

  it('carries the item-level fact separately from the version-level one', () => {
    const progress = lifecycleProgress(version('published'), 'archived')
    expect(progress.archived).toBe(true)
    expect(progress.reached).toBe(LIFECYCLE_STAGES.length)
  })

  it('starts at nothing where there is no version yet', () => {
    expect(lifecycleProgress(null, 'active').reached).toBe(0)
  })
})

describe('lifecycleMeaning — one place decides what a state means for answers', () => {
  it('says a published version is the basis, whether or not another stands behind it', () => {
    expect(lifecycleMeaning(version('published'), 'active', { live: false })).toBe('published')
    expect(lifecycleMeaning(version('published'), 'active', { live: true })).toBe('published')
  })

  it('tells a pending version apart by whether a published one stands behind it', () => {
    expect(lifecycleMeaning(version('in_review', 'user_anna'), 'active', { live: true })).toBe('inReviewLive')
    expect(lifecycleMeaning(version('in_review'), 'active', { live: false })).toBe('inReviewAlone')
    expect(lifecycleMeaning(version('draft'), 'active', { live: true })).toBe('draftLive')
    expect(lifecycleMeaning(version('discarded'), 'active', { live: false })).toBe('discardedAlone')
  })

  it('lets the item win once it is archived, whatever the version says', () => {
    expect(lifecycleMeaning(version('published'), 'archived', { live: true })).toBe('archived')
  })
})

describe('lifecycleNeedsReader — what opens the panel by itself', () => {
  it('holds when a decision is this reader\u2019s to take', () => {
    expect(lifecycleNeedsReader(version('in_review', 'user_anna'), 'active', editor)).toBe(true)
    expect(lifecycleNeedsReader(version('draft'), 'active', editor)).toBe(true)
  })

  it('does not hold for a reader who can only look', () => {
    expect(lifecycleNeedsReader(version('in_review', 'user_anna'), 'active', viewer)).toBe(false)
  })

  it('still holds for the submitter, because the table still offers them a move', () => {
    expect(availableLifecycleGestures(version('in_review', 'user_me'), 'active', editor)).not.toContain(
      'approve',
    )
    expect(lifecycleNeedsReader(version('in_review', 'user_me'), 'active', editor)).toBe(true)
  })
})
