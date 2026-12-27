/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const SESSION = vi.hoisted(() => ({ userId: 'user_1', organizationId: 'org_1', email: 'anna@example.test' }))

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingTurn: vi.fn(), actingReaderIsAgent: vi.fn(() => true) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ findConversationInOrg: vi.fn() }))
vi.mock('@/lib/proposals/repository', () => ({
  insertProposedChange: vi.fn(),
  findProposedChange: vi.fn(),
  claimProposedChange: vi.fn(),
  settleProposedChange: vi.fn(),
  releaseProposedChange: vi.fn(),
  dismissProposedChange: vi.fn(),
}))
vi.mock('@/lib/proposals/executors', async (original) => ({
  ...(await original<typeof import('@/lib/proposals/executors')>()),
  applyFileOperations: vi.fn(),
}))
vi.mock('@/lib/proposals/attention', () => ({
  onProposalCreated: vi.fn(async () => undefined),
  onProposalDecided: vi.fn(async () => undefined),
}))
vi.mock('@/lib/assignments/service', () => ({}))
vi.mock('@/lib/office-shelf/folder-service', () => ({}))
vi.mock('@/lib/office-shelf/service', () => ({}))
vi.mock('@/lib/documents/move-to-folder', () => ({}))
vi.mock('@/lib/documents/document-edits', () => ({}))
vi.mock('@/lib/documents/document-listing', () => ({}))
vi.mock('@/lib/projects/folder-service', () => ({}))
vi.mock('@/lib/projects/service', () => ({ MEMORY_WRITE_PERMISSIONS: ['project:memory:write', 'project:edit'] }))
vi.mock('@/lib/project-profile/profile-service', () => ({}))
vi.mock('@/lib/conversations/cross-project-use', () => ({}))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))

import { NextRequest } from 'next/server'
import { NotFoundError } from '@/lib/api/errors'
import { actingTurn } from '@/lib/agent-api/acting-session'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findConversationInOrg } from '@/lib/conversations/repository'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { ProposedChangeRow } from '@/lib/db/schema/proposed-changes'
import { insertProposedChange, type NewProposedChange } from '@/lib/proposals/repository'
import { createProposalResponseSchema, type CreateProposalRequest } from '@/lib/proposals/types'
import { POST } from './route'

const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const ANSWER = '9a0b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'
const NEW_ID = '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'
const TURN = { conversationId: 'conv_1', answerMessageId: ANSWER, focus: null, kind: 'chat' } as const

const MOVE: CreateProposalRequest = {
  kind: 'file_operation',
  payload: {
    operation: 'move',
    operations: [{ document: 'Grundriss EG.pdf', source: 'project', current: '', target_folder: 'Einreichung' }],
    note: 'Für die Einreichung gesammelt',
  },
}

const post = (body: unknown) =>
  POST(
    new NextRequest('https://grid.test/api/proposals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(actingTurn).mockReturnValue(TURN)
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-viewer', closed: false, readsBecauseClosed: false })
  vi.mocked(findConversationInOrg).mockResolvedValue({ id: 'conv_1', projectId: PROJECT } as Partial<Conversation> as Conversation)
  vi.mocked(insertProposedChange).mockImplementation(async (input: NewProposedChange) => ({
    row: { ...input, id: NEW_ID, status: 'proposed', createdAt: new Date() } as Partial<ProposedChangeRow> as ProposedChangeRow,
    created: true,
  }))
})

describe('POST /api/proposals (proposal-create)', () => {
  it('files the proposal in the acting turn’s conversation and its project, as the agent for the asker', async () => {
    const response = await post(MOVE)

    expect(response.status).toBe(201)
    expect(createProposalResponseSchema.parse(await response.json())).toEqual({ id: NEW_ID, status: 'proposed' })
    expect(requireProjectAccess).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }), PROJECT, 'project:view')
    expect(insertProposedChange).toHaveBeenCalledWith({
      organizationId: 'org_1',
      projectId: PROJECT,
      scope: 'project',
      kind: 'file_operation',
      payload: MOVE.payload,
      proposedByKind: 'agent',
      onBehalfOf: 'user_1',
      originConversationId: 'conv_1',
      originMessageId: ANSWER,
      originCardIndex: null,
      originTraceId: null,
    })
  })

  it('refuses a body that names a project or an answer: both are the acting turn’s', async () => {
    expect((await post({ ...MOVE, projectId: '11111111-1111-4111-8111-111111111111' })).status).toBe(400)
    expect((await post({ ...MOVE, answerMessageId: ANSWER })).status).toBe(400)
    expect(insertProposedChange).not.toHaveBeenCalled()
  })

  it('is a typed 422 outside an agent’s turn, and for a conversation outside a project', async () => {
    vi.mocked(actingTurn).mockReturnValueOnce(undefined)
    const outsideTurn = await post(MOVE)
    expect(outsideTurn.status).toBe(422)
    await expect(outsideTurn.json()).resolves.toMatchObject({ details: { reason: 'no-turn' } })

    vi.mocked(findConversationInOrg).mockResolvedValue({ id: 'conv_1', projectId: null } as Partial<Conversation> as Conversation)
    const outsideProject = await post(MOVE)
    expect(outsideProject.status).toBe(422)
    await expect(outsideProject.json()).resolves.toMatchObject({ details: { reason: 'no-project' } })
    expect(insertProposedChange).not.toHaveBeenCalled()
  })

  it('refuses an asker who cannot read the project, and a conversation that is gone', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new NotFoundError())
    expect((await post(MOVE)).status).toBe(404)

    vi.mocked(findConversationInOrg).mockResolvedValueOnce(null)
    expect((await post(MOVE)).status).toBe(404)
    expect(insertProposedChange).not.toHaveBeenCalled()
  })

  it('refuses an item without the fields its verb needs', async () => {
    const response = await post({ ...MOVE, payload: { operation: 'rename', operations: [{ document: 'Grundriss EG.pdf' }] } })
    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toMatchObject({
      details: { reason: 'proposal-item-incomplete', index: 0, missing: ['new_display_name'] },
    })
  })

  it('refuses a payload that is not its kind’s, a profile value outside the vocabulary, and an unknown kind', async () => {
    expect((await post({ kind: 'memory', payload: MOVE.payload })).status).toBe(400)
    expect((await post({ kind: 'steckbrief', payload: {} })).status).toBe(400)
    const outside = await post({
      kind: 'project_profile',
      payload: { title: 'Bundesland', patch: [{ op: 'replace', path: '/facts/federal_state/value', value: 'atlantis' }] },
    })
    expect(outside.status).toBe(422)
    await expect(outside.json()).resolves.toMatchObject({ details: { reason: 'proposal-profile-vocabulary' } })
    expect(insertProposedChange).not.toHaveBeenCalled()
  })

  it('returns the first proposal for the same card of the same answer', async () => {
    vi.mocked(insertProposedChange).mockResolvedValueOnce({
      row: {
        id: NEW_ID,
        status: 'applied',
        projectId: PROJECT,
        originConversationId: 'conv_1',
        kind: 'file_operation',
      } as Partial<ProposedChangeRow> as ProposedChangeRow,
      created: false,
    })
    const response = await post({ ...MOVE, originCardIndex: 1 })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ id: NEW_ID, status: 'applied' })
    expect(insertProposedChange).toHaveBeenCalledWith(expect.objectContaining({ originMessageId: ANSWER, originCardIndex: 1 }))
  })
})
