/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/conversations/restricted-use', () => ({ conversationRecord: vi.fn() }))
vi.mock('./operation-targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-targets')>()),
  requireTargetsReadable: vi.fn(),
}))
vi.mock('./own-shelf-write', () => ({ admitOwnShelfWrite: vi.fn(async () => null) }))
vi.mock('./conversation-audience', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./conversation-audience')>()),
  proposalReachRefusal: vi.fn(),
}))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
import { conversationRecord } from '@/lib/conversations/restricted-use'
import { READ_REFUSALS, proposalReachRefusal } from './conversation-audience'
import type { AgentOperation } from './operation'
import { MAX_FILE_TARGETS, requireTargetsReadable } from './operation-targets'
import { admitOwnShelfWrite } from './own-shelf-write'
import type { AgentPrincipal } from './principal'
import { SHARED_WRITES, SHARED_WRITE_REFUSAL, directWriteRefusal } from './write-gate'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}

const agent: AgentPrincipal = { actor: LEGACY_AGENT_KIND, credential: 'turn', session, clientId: null, scopes: [], conversationId: 'conv_1', projectId: 'proj_1' }

const write = (name: string): Pick<AgentOperation, 'name' | 'path'> => ({ name, path: '/api/documents/[id]/annotations' })
const onDocument = { params: { id: 'doc_1' }, body: { text: 'Fluchtweg zu schmal' } }
const nothingRecorded = { folders: [], otherProjects: [], personalShelf: false, connectors: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireTargetsReadable).mockResolvedValue(undefined)
  vi.mocked(proposalReachRefusal).mockResolvedValue(null)
  vi.mocked(conversationRecord).mockResolvedValue(nothingRecorded)
})

describe('a write the agent makes directly', () => {
  it('runs when the person may read every target and the conversation’s readers may see it', async () => {
    expect(await directWriteRefusal(agent, write('annotation-create'), onDocument)).toBeNull()
    expect(requireTargetsReadable).toHaveBeenCalledWith(session, [{ type: 'document', id: 'doc_1' }])
    expect(proposalReachRefusal).toHaveBeenCalledWith(agent, [{ type: 'document', id: 'doc_1' }])
  })

  it('reaches the person’s own shelf only where the turn may use it, which it asks before it reads a target there', async () => {
    const op = write('wiki-edit')
    vi.mocked(requireTargetsReadable).mockImplementation(async () => {
      expect(admitOwnShelfWrite).toHaveBeenCalledWith(agent, op, onDocument, [{ type: 'document', id: 'doc_1' }])
    })
    expect(await directWriteRefusal(agent, op, onDocument)).toBeNull()
    expect(requireTargetsReadable).toHaveBeenCalledTimes(1)

    vi.mocked(admitOwnShelfWrite).mockRejectedValueOnce(new ForbiddenError(READ_REFUSALS.personalShelf))
    await expect(directWriteRefusal(agent, op, onDocument)).rejects.toThrow(READ_REFUSALS.personalShelf)
    expect(requireTargetsReadable).toHaveBeenCalledTimes(1)
  })

  it('refuses a target the person may not read, as the route would (the confused deputy)', async () => {
    vi.mocked(requireTargetsReadable).mockRejectedValue(new NotFoundError('The document doc_1 was not found'))

    await expect(directWriteRefusal(agent, write('annotation-create'), onDocument)).rejects.toBeInstanceOf(NotFoundError)
    expect(proposalReachRefusal).not.toHaveBeenCalled()
  })

  it('refuses in a shared conversation what names a project outside its readers’ reach', async () => {
    vi.mocked(proposalReachRefusal).mockResolvedValue(READ_REFUSALS.proposalOutsideReach)

    expect(await directWriteRefusal(agent, write('annotation-create'), onDocument)).toBe(READ_REFUSALS.proposalOutsideReach)
  })

  it('refuses one it cannot check for naming too much', async () => {
    const ids = Array.from({ length: MAX_FILE_TARGETS + 1 }, (_, index) => `doc_${index}`)

    expect(await directWriteRefusal(agent, write('annotation-create'), { body: { documentIds: ids } })).toBe(READ_REFUSALS.tooMany)
    expect(requireTargetsReadable).not.toHaveBeenCalled()
  })

  describe('that everyone who opens the document sees', () => {
    it('is each canvas write', () => {
      expect([...SHARED_WRITES].sort()).toEqual(['annotation-batch-create', 'annotation-create', 'annotation-delete', 'annotation-reply-create', 'annotation-update'])
    })

    it.each([
      ['a restricted folder', { ...nothingRecorded, folders: ['folder_r'] }],
      ['another project', { ...nothingRecorded, otherProjects: ['proj_2'] }],
      ['the person’s own shelf', { ...nothingRecorded, personalShelf: true }],
      ['a connector', { ...nothingRecorded, connectors: true }],
    ])('is refused once the conversation drew on %s', async (_what, record) => {
      vi.mocked(conversationRecord).mockResolvedValue(record)

      expect(await directWriteRefusal(agent, write('annotation-reply-create'), onDocument)).toBe(SHARED_WRITE_REFUSAL)
      expect(conversationRecord).toHaveBeenCalledWith('org_1', 'conv_1', 'proj_1')
    })

    it.each([...SHARED_WRITES])('refuses %s once the conversation drew on a folder admitted this turn', async (name) => {
      vi.mocked(conversationRecord).mockResolvedValue({ ...nothingRecorded, folders: ['folder_admitted'] })

      expect(await directWriteRefusal(agent, write(name), onDocument)).toBe(SHARED_WRITE_REFUSAL)
    })

    it('is not judged by that record when the write stays with the person', async () => {
      vi.mocked(conversationRecord).mockResolvedValue({ ...nothingRecorded, folders: ['folder_r'] })

      expect(await directWriteRefusal(agent, write('personal-memory-forget'), { body: { content: 'kurz antworten' } })).toBeNull()
      expect(conversationRecord).not.toHaveBeenCalled()
    })

    it('runs outside a conversation, where nothing was drawn on', async () => {
      expect(await directWriteRefusal({ ...agent, conversationId: null }, write('annotation-create'), onDocument)).toBeNull()
      expect(conversationRecord).not.toHaveBeenCalled()
    })
  })
})
