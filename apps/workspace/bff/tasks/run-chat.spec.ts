/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/conversations/repository', () => ({
  insertConversation: vi.fn(),
  insertMessages: vi.fn(),
  deleteConversationInOrg: vi.fn(),
}))
vi.mock('@/lib/conversations/run-chat-rows', () => ({ findRunChatMessages: vi.fn() }))
vi.mock('./repository', () => ({ findRunById: vi.fn() }))

import { deleteConversationInOrg } from '@/lib/conversations/repository'
import { findRunChatMessages } from '@/lib/conversations/run-chat-rows'
import { buildConversationRunBlock, discardRunChat } from './run-chat'
import { findRunById } from './repository'
import { RUN_REPORT_MAX_CHARS } from './task-wire'
import { runAssignmentMessageId, runChatId, runMessageId } from './task-thread'

const RUN = '0e1b2c3d-1111-4111-8111-111111111111'

function stored(contents: Record<string, string>) {
  vi.mocked(findRunChatMessages).mockResolvedValue(new Map(Object.entries(contents)))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findRunById).mockResolvedValue(null)
})

describe('buildConversationRunBlock', () => {
  it('states what the run was asked and what it answered', async () => {
    stored({ [runAssignmentMessageId(RUN)]: 'Was ist neu?', [runMessageId(RUN)]: 'Drei Pläne.' })
    expect(await buildConversationRunBlock(runChatId(RUN), 'org_1')).toBe(
      'CONVERSATION_RUN v1\nassignment:\nWas ist neu?\n\nresult:\nDrei Pläne.',
    )
  })

  it('says so while the run has no result, and bounds a long one', async () => {
    stored({ [runMessageId(RUN)]: '' })
    expect(await buildConversationRunBlock(runChatId(RUN), 'org_1')).toContain('result:\n(no result so far)')
    stored({ [runMessageId(RUN)]: 'x'.repeat(RUN_REPORT_MAX_CHARS * 2) })
    expect((await buildConversationRunBlock(runChatId(RUN), 'org_1'))?.match(/x+/)?.[0]).toHaveLength(RUN_REPORT_MAX_CHARS)
  })

  it('names the automation, so that a change can be kept for its later runs', async () => {
    stored({ [runMessageId(RUN)]: 'Drei Pläne.' })
    const run = { organizationId: 'org_1', definitionId: 'def-1', plan: { brief: null } }
    vi.mocked(findRunById).mockResolvedValue(run as never)
    const block = await buildConversationRunBlock(runChatId(RUN), 'org_1')
    expect(block).toContain('taskId: def-1')
    expect(block).toContain('Soll diese Änderung auch in künftigen Läufen gelten?')
    vi.mocked(findRunById).mockResolvedValue({ ...run, organizationId: 'org_2' } as never)
    expect(await buildConversationRunBlock(runChatId(RUN), 'org_1')).not.toContain('taskId')
  })

  it('is nothing in a chat no run opened', async () => {
    stored({})
    expect(await buildConversationRunBlock('s_text-conversation', 'org_1')).toBeNull()
    expect(findRunChatMessages).not.toHaveBeenCalled()
    expect(await buildConversationRunBlock(runChatId(RUN), 'org_1')).toBeNull()
  })
})

it('a chat that cannot be removed does not fail the record of the run', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.mocked(deleteConversationInOrg).mockRejectedValue(new Error('db gone'))
  await expect(discardRunChat(RUN, 'org_1')).resolves.toBeUndefined()
})
