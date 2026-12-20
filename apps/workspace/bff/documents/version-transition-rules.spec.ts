/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('./reviewers', () => ({ listReviewCandidates: vi.fn(), resolveReviewers: vi.fn() }))
vi.mock('./version-repository', () => ({ promoteVersionToPublished: vi.fn() }))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { DocumentVersionReview } from '@/lib/db/schema/document-versions'
import { findDocumentVersionTransition } from './lifecycle-transitions'
import {
  agentApproveRequestSchema,
  agentDiscardRequestSchema,
  agentRefuseRequestSchema,
} from './lifecycle-types'
import { document, session, version } from './lifecycle.fixtures'
import { assertGuards, assertReviewGuards } from './version-transition-rules'

const WITHDRAW = findDocumentVersionTransition('draft', 'open', 'withdraw')!

function openRound(overrides: Partial<DocumentVersionReview> = {}): DocumentVersionReview {
  return {
    id: 'round_1',
    organizationId: 'org_1',
    documentId: 'doc_1',
    versionId: 'ver_1',
    requestedBy: 'user_author',
    requestedByActor: 'human',
    requestedAt: new Date('2026-09-01T00:00:00Z'),
    reviewerUserIds: ['user_reviewer'],
    outcome: 'requested',
    decidedBy: null,
    decidedAt: null,
    comment: null,
    decidedContentHash: null,
    requestedInConversationId: null,
    createdAt: new Date('2026-09-01T00:00:00Z'),
    ...overrides,
  }
}

const draft = version({ state: 'draft' })

function refusalOf(run: () => void): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return null
}

beforeEach(() => {
  vi.mocked(requireProjectAccess).mockReset()
})

describe('the set of people who can sign off is unchanged: withdraw', () => {
  it('lets the person who asked for the review withdraw it without project:edit', async () => {
    const asker = { ...session, userId: 'user_author' }
    await expect(assertReviewGuards(asker, document, draft, openRound(), WITHDRAW, {})).resolves.toBeDefined()
    expect(requireProjectAccess).not.toHaveBeenCalled()
  })

  it('refuses a person holding documents:write but not project:edit who withdraws someone else’s round', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(assertReviewGuards(session, document, draft, openRound(), WITHDRAW, {})).rejects.toBeInstanceOf(
      ForbiddenError,
    )
    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj_1', 'project:edit')
  })

  it('lets a reviewer with project:edit withdraw someone else’s round', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-editor', closed: false, readsBecauseClosed: false })
    await expect(assertReviewGuards(session, document, draft, openRound(), WITHDRAW, {})).resolves.toBeDefined()
  })

  it('refuses the agent a round a person opened, even on a draft the agent made in this chat', () => {
    const agentDraft = version({ state: 'draft', createdByActor: 'agent', createdInConversationId: 'conv_1' })
    expect(() =>
      assertGuards(agentDraft, openRound(), WITHDRAW, { actingHuman: false, conversationId: 'conv_1' }),
    ).toThrow(ForbiddenError)
  })

  it('lets the agent withdraw a round it opened in this chat, and no other chat’s', () => {
    const round = openRound({ requestedByActor: 'agent', requestedInConversationId: 'conv_1' })
    expect(() => assertGuards(draft, round, WITHDRAW, { actingHuman: false, conversationId: 'conv_1' })).not.toThrow()
    expect(() => assertGuards(draft, round, WITHDRAW, { actingHuman: false, conversationId: 'conv_2' })).toThrow(
      ForbiddenError,
    )
  })
})

describe('every agent write names the bytes it read', () => {
  const APPROVE = findDocumentVersionTransition('draft', 'open', 'approve')!
  const DISCARD = findDocumentVersionTransition('draft', 'none', 'discard')!
  const agentDraft = version({ state: 'draft', createdByActor: 'agent', createdInConversationId: 'conv_1' })
  const agentDiscard = { actingHuman: false, conversationId: 'conv_1' }

  it('answers 422 to an approve through the agent door without ifMatch, and 409 to a stale one', () => {
    expect(refusalOf(() => assertGuards(draft, openRound(), APPROVE, { throughAgentDoor: true }))).toMatchObject({ status: 422 })
    expect(refusalOf(() => assertGuards(draft, openRound(), APPROVE, { throughAgentDoor: true, ifMatch: 'sha256:old' }))).toMatchObject({ status: 409 })
    expect(() => assertGuards(draft, openRound(), APPROVE, { throughAgentDoor: true, ifMatch: 'sha256:abc' })).not.toThrow()
  })

  it('answers 422 to an agent discard without ifMatch, and 409 to a stale one', () => {
    expect(DISCARD.requires.ifMatch).toBe(true)
    expect(refusalOf(() => assertGuards(agentDraft, null, DISCARD, agentDiscard))).toMatchObject({ status: 422 })
    expect(refusalOf(() => assertGuards(agentDraft, null, DISCARD, { ...agentDiscard, ifMatch: 'sha256:old' }))).toMatchObject({ status: 409 })
    expect(() => assertGuards(agentDraft, null, DISCARD, { ...agentDiscard, ifMatch: 'sha256:abc' })).not.toThrow()
  })

  it('still lets a person in the app approve or discard without ifMatch', () => {
    expect(() => assertGuards(draft, openRound(), APPROVE, {})).not.toThrow()
    expect(() => assertGuards(draft, null, DISCARD, {})).not.toThrow()
  })

  it('makes ifMatch required in the bodies the agent sends for approve, reject, request changes and discard', () => {
    expect(agentApproveRequestSchema.safeParse({}).success).toBe(false)
    expect(agentRefuseRequestSchema.safeParse({ comment: 'Maßkette fehlt' }).success).toBe(false)
    expect(agentDiscardRequestSchema.safeParse({}).success).toBe(false)
    expect(agentApproveRequestSchema.safeParse({ ifMatch: 'sha256:abc' }).success).toBe(true)
  })
})
