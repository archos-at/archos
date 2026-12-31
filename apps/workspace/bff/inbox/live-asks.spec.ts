// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { InboxItemView } from './types'

const PLAN = 'afc1c35e-a862-4294-a5d7-f02b7e253ee0'
const row = (id: string, payload: unknown = { operation: 'move', operations: [{ document: 'Lageplan.pdf', document_id: PLAN, source: 'project', target_folder: '04 Pläne' }] }) => ({
  id,
  kind: 'file_operation',
  projectId: 'p1',
  payload,
})
const findOpenProposalsAskedOf = vi.fn(async (_organizationId: string, _userId: string, ids: readonly string[]) => ids.map((id) => row(id, id === 'broken' ? {} : undefined)))
vi.mock('@/lib/proposals/repository', () => ({ findOpenProposalsAskedOf }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/agent-api/catalog', () => ({ findOperation: vi.fn() }))
vi.mock('@/lib/agent-api/operation-targets', () => ({ describeTargets: vi.fn(async () => []) }))

const { withProposalAsks } = await import('./live-asks')

const session = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const view = (over: Partial<InboxItemView>): InboxItemView =>
  ({ id: 'r', type: 'agent.proposal_waiting', anchorId: 'p1', href: '/app/chat?session=c1', matterKey: 'conversation:c1', ...over }) as InboxItemView

beforeEach(() => {
  findOpenProposalsAskedOf.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('withProposalAsks', () => {
  it('says what each proposal asks, and makes the same change from two chats one matter', async () => {
    const [first, second] = await withProposalAsks(session, [view({ anchorId: 'a' }), view({ anchorId: 'b', matterKey: 'conversation:c2' })])
    expect(first.proposal).toMatchObject({ names: ['Lageplan.pdf'], to: '04 Pläne' })
    expect(second.matterKey).toBe(first.matterKey)
  })

  it('asks only for proposals made for this reader in this organization', async () => {
    await withProposalAsks(session, [view({ anchorId: 'a' })])
    expect(findOpenProposalsAskedOf).toHaveBeenCalledWith('org_1', 'user_1', ['a'])
  })

  it('leaves a proposal it cannot read as it was', async () => {
    expect(await withProposalAsks(session, [view({ anchorId: 'broken' })])).toEqual([view({ anchorId: 'broken' })])
  })

  it('reads nothing where no proposal waits or its place is hidden from the reader', async () => {
    await withProposalAsks(session, [view({ type: 'mention.requested' }), view({ href: null })])
    expect(findOpenProposalsAskedOf).not.toHaveBeenCalled()
  })
})
